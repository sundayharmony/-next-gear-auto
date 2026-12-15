import { NextRequest, NextResponse } from "next/server";
import { getServiceSupabase } from "@/lib/db/supabase";
import { verifyAdmin, verifyAdminOrManager, verifyManagerWithPanelAccess } from "@/lib/auth/admin-check";
import { logger } from "@/lib/utils/logger";
import { sanitizePostgrestSearch } from "@/lib/utils/safe-url";
import { isValidEmailFormat } from "@/lib/utils/validation";
import { readLicenseSummary } from "@/lib/customers/license-summary";

/** The Customers page loads the whole list at once so search, sort and filters work across it. */
const MAX_LIMIT = 1000;

/** Case-insensitive exact match: escape LIKE wildcards ("_" is common in emails). */
function escapeLike(v: string): string {
  return v.replace(/[\\%_]/g, (ch) => `\\${ch}`);
}

const IN_CHUNK = 150;

function chunk<T>(items: T[], size: number): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < items.length; i += size) out.push(items.slice(i, i + size));
  return out;
}

type BookingSummary = { idDocumentUrl: string | null; idDocumentBackUrl: string | null; trips: number; lastTrip: string | null };

/** Newest ID photo and trip count per customer, read in chunks so long id lists stay under URL limits. */
async function loadBookingSummaries(
  supabase: ReturnType<typeof getServiceSupabase>,
  customerIds: string[],
): Promise<Map<string, BookingSummary>> {
  const out = new Map<string, BookingSummary>();
  for (const ids of chunk(customerIds, IN_CHUNK)) {
    const { data, error } = await supabase
      .from("bookings")
      .select("customer_id, id_document_url, id_document_back_url, pickup_date, status, created_at")
      .in("customer_id", ids)
      .order("created_at", { ascending: false });
    if (error) {
      logger.error("Customer booking summary error:", error);
      continue;
    }
    for (const r of data || []) {
      const id = r.customer_id as string | null;
      if (!id) continue;
      const cur = out.get(id) ?? { idDocumentUrl: null, idDocumentBackUrl: null, trips: 0, lastTrip: null };
      if (!cur.idDocumentUrl && r.id_document_url) cur.idDocumentUrl = r.id_document_url as string;
      if (!cur.idDocumentBackUrl && r.id_document_back_url) cur.idDocumentBackUrl = r.id_document_back_url as string;
      if (r.status !== "cancelled") {
        cur.trips += 1;
        const pickup = typeof r.pickup_date === "string" ? r.pickup_date : null;
        if (pickup && (!cur.lastTrip || pickup > cur.lastTrip)) cur.lastTrip = pickup;
      }
      out.set(id, cur);
    }
  }
  return out;
}

// GET: Return customers with optional search.
// `include=license` adds the saved driver's license details, for admins only (managers never get them).
export async function GET(req: NextRequest) {
  const auth = await verifyManagerWithPanelAccess(req);
  if (!auth.authorized) return auth.response;
  const supabase = getServiceSupabase();
  const { searchParams } = new URL(req.url);

  // Validate and sanitize search parameter
  let search = searchParams.get("search")?.toLowerCase() || "";
  if (search.length > 100) {
    search = search.slice(0, 100);
  }
  const withLicense = searchParams.get("include") === "license" && auth.role === "admin";

  try {
    const limitParam = searchParams.get("limit");
    const offsetParam = searchParams.get("offset");

    const limit = limitParam ? Math.min(Math.max(1, parseInt(limitParam, 10) || 50), MAX_LIMIT) : 50;
    const offset = offsetParam ? Math.max(0, parseInt(offsetParam, 10) || 0) : 0;

    const columns = withLicense
      ? "id, name, email, phone, role, profile_picture_url, id_document_url, id_document_back_url, created_at, dob, driver_license"
      : "id, name, email, phone, role, profile_picture_url, id_document_url, id_document_back_url, created_at";
    let query = supabase
      .from("customers")
      .select(columns, { count: "exact" })
      .order("created_at", { ascending: false });

    if (search) {
      const sanitized = sanitizePostgrestSearch(search);
      if (sanitized) {
        query = query.or(`name.ilike.%${sanitized}%,email.ilike.%${sanitized}%,phone.ilike.%${sanitized}%`);
      }
    }

    query = query.range(offset, offset + limit - 1);

    const { data, error, count } = await query;

    if (error) {
      logger.error("Customers fetch error:", error);
      return NextResponse.json({ success: false, message: "Failed to fetch customers" }, { status: 500 });
    }

    const rows = (data || []) as unknown as Record<string, unknown>[];
    // Fall back to the newest ID photo on one of the customer's bookings (same as the profile page).
    const listedIds = rows.map((c) => c.id as string).filter(Boolean);
    const summaries = listedIds.length > 0 ? await loadBookingSummaries(supabase, listedIds) : new Map<string, BookingSummary>();

    const customers = rows.map((c) => {
      const s = summaries.get(c.id as string);
      return {
        id: c.id,
        name: c.name,
        email: c.email,
        phone: c.phone || "",
        role: c.role || "customer",
        profilePictureUrl: c.profile_picture_url || null,
        idDocumentUrl: c.id_document_url || s?.idDocumentUrl || null,
        idDocumentBackUrl: c.id_document_back_url || s?.idDocumentBackUrl || null,
        createdAt: c.created_at,
        trips: s?.trips ?? 0,
        lastTripDate: s?.lastTrip ?? null,
        ...(withLicense ? { license: readLicenseSummary(c.dob, c.driver_license) } : {}),
      };
    });

    return NextResponse.json({ success: true, data: customers, total: count || 0, limit, offset }, {
      headers: {
        "Cache-Control": "no-store, no-cache",
      },
    });
  } catch (err) {
    logger.error("Customers GET error:", err);
    return NextResponse.json({ success: false, message: "Failed to fetch customers" }, { status: 500 });
  }
}

// POST: Create a new customer
export async function POST(req: NextRequest) {
  const auth = await verifyManagerWithPanelAccess(req);
  if (!auth.authorized) return auth.response;
  const supabase = getServiceSupabase();

  try {
    const body = await req.json();
    let { name, email, phone } = body;

    // Validate required fields
    if (!name || !email) {
      return NextResponse.json(
        { success: false, message: "Name and email are required" },
        { status: 400 }
      );
    }

    // Validate and sanitize input lengths
    if (typeof name !== "string" || name.length > 100) {
      return NextResponse.json(
        { success: false, message: "Name must be a string with max 100 characters" },
        { status: 400 }
      );
    }

    if (typeof email !== "string" || email.length > 255) {
      return NextResponse.json(
        { success: false, message: "Email must be a string with max 255 characters" },
        { status: 400 }
      );
    }

    if (!isValidEmailFormat(email)) {
      return NextResponse.json(
        { success: false, message: "Invalid email format" },
        { status: 400 }
      );
    }

    if (phone && (typeof phone !== "string" || phone.length > 20)) {
      return NextResponse.json(
        { success: false, message: "Phone must be a string with max 20 characters" },
        { status: 400 }
      );
    }

    // Trim inputs
    name = name.trim();
    email = email.trim().toLowerCase();
    phone = phone?.trim() || null;

    const { data: existing } = await supabase.from("customers").select("id").ilike("email", escapeLike(email)).limit(1);
    if (existing && existing.length > 0) {
      return NextResponse.json(
        { success: false, message: "A customer with this email already exists" },
        { status: 409 }
      );
    }

    const customerId = "c_" + crypto.randomUUID();

    const { data, error } = await supabase
      .from("customers")
      .insert([
        {
          id: customerId,
          name,
          email,
          phone: phone || null,
          role: "customer",
          created_at: new Date().toISOString(),
        },
      ])
      .select("id, name, email, phone, role, created_at");

    if (error) {
      logger.error("Customer creation error:", error);
      return NextResponse.json({ success: false, message: "Failed to create customer" }, { status: 500 });
    }

    const customer = (data && data.length > 0) ? {
      id: data[0].id,
      name: data[0].name,
      email: data[0].email,
      phone: data[0].phone || "",
      role: data[0].role || "customer",
      createdAt: data[0].created_at,
    } : null;

    return NextResponse.json({ success: true, data: customer }, { status: 201 });
  } catch (err) {
    logger.error("Customers POST error:", err);
    return NextResponse.json({ success: false, message: "Failed to create customer" }, { status: 500 });
  }
}

// PATCH: Update a customer by ID (admin only)
export async function PATCH(req: NextRequest) {
  const auth = await verifyAdmin(req);
  if (!auth.authorized) return auth.response;
  const supabase = getServiceSupabase();

  try {
    const { searchParams } = new URL(req.url);
    const id = searchParams.get("id");

    if (!id) {
      return NextResponse.json(
        { success: false, message: "Customer ID is required" },
        { status: 400 }
      );
    }

    const body = await req.json();
    let { name, email, phone } = body;

    // Validate field lengths if provided
    if (name !== undefined) {
      if (typeof name !== "string" || name.length > 100) {
        return NextResponse.json(
          { success: false, message: "Name must be a string with max 100 characters" },
          { status: 400 }
        );
      }
      name = name.trim();
    }

    if (email !== undefined) {
      if (typeof email !== "string" || email.length > 255) {
        return NextResponse.json(
          { success: false, message: "Email must be a string with max 255 characters" },
          { status: 400 }
        );
      }
      if (!isValidEmailFormat(email)) {
        return NextResponse.json(
          { success: false, message: "Invalid email format" },
          { status: 400 }
        );
      }
      email = email.trim().toLowerCase();
    }

    if (phone !== undefined && phone !== null) {
      if (typeof phone !== "string" || phone.length > 20) {
        return NextResponse.json(
          { success: false, message: "Phone must be a string with max 20 characters" },
          { status: 400 }
        );
      }
      phone = phone.trim();
    }

    const updateData: Record<string, unknown> = {};
    if (name !== undefined) updateData.name = name;
    if (email !== undefined) updateData.email = email;
    if (phone !== undefined) updateData.phone = phone;

    if (typeof email === "string") {
      const { data: clash } = await supabase.from("customers").select("id").ilike("email", escapeLike(email)).neq("id", id).limit(1);
      if (clash && clash.length > 0) {
        return NextResponse.json(
          { success: false, message: "Another customer already uses this email" },
          { status: 409 }
        );
      }
    }

    if (Object.keys(updateData).length === 0) {
      return NextResponse.json(
        { success: false, message: "No fields to update" },
        { status: 400 }
      );
    }

    const { data, error } = await supabase
      .from("customers")
      .update(updateData)
      .eq("id", id)
      .select("id, name, email, phone, role, profile_picture_url, id_document_url, id_document_back_url, created_at");

    if (error) {
      logger.error("Customer update error:", error);
      return NextResponse.json({ success: false, message: "Failed to update customer" }, { status: 500 });
    }

    const row = data?.[0] as Record<string, unknown> | undefined;
    const customer = row ? {
      id: row.id,
      name: row.name,
      email: row.email,
      phone: row.phone || "",
      role: row.role || "customer",
      profilePictureUrl: row.profile_picture_url || null,
      idDocumentUrl: row.id_document_url || null,
      idDocumentBackUrl: row.id_document_back_url || null,
      createdAt: row.created_at,
    } : null;

    return NextResponse.json({ success: true, data: customer });
  } catch (err) {
    logger.error("Customers PATCH error:", err);
    return NextResponse.json({ success: false, message: "Failed to update customer" }, { status: 500 });
  }
}

// DELETE: Remove a customer by ID (admin only)
export async function DELETE(req: NextRequest) {
  const auth = await verifyAdmin(req);
  if (!auth.authorized) return auth.response;
  const supabase = getServiceSupabase();

  try {
    const { searchParams } = new URL(req.url);
    const id = searchParams.get("id");

    if (!id) {
      return NextResponse.json(
        { success: false, message: "Customer ID is required" },
        { status: 400 }
      );
    }

    // First nullify customer_id on related bookings to avoid FK constraint
    const { error: updateError } = await supabase
      .from("bookings")
      .update({ customer_id: null })
      .eq("customer_id", id);

    if (updateError) {
      logger.error("Error updating bookings during customer deletion:", updateError);
      return NextResponse.json({ success: false, message: "Failed to update bookings" }, { status: 500 });
    }

    const { error } = await supabase
      .from("customers")
      .delete()
      .eq("id", id);

    if (error) {
      logger.error("Customer deletion error:", error);
      return NextResponse.json({ success: false, message: "Failed to delete customer" }, { status: 500 });
    }

    return NextResponse.json({ success: true, message: "Customer deleted successfully" });
  } catch (err) {
    logger.error("Customers DELETE error:", err);
    return NextResponse.json({ success: false, message: "Failed to delete customer" }, { status: 500 });
  }
}
