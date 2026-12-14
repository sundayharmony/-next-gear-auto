import { NextRequest, NextResponse } from "next/server";
import { getServiceSupabase } from "@/lib/db/supabase";
import { verifyAdminOrManager } from "@/lib/auth/admin-check";
import { findFrontIdOnFile } from "@/lib/customers/id-on-file";
import { regenerateSignedAgreementForBooking } from "@/lib/agreement/signed-agreement";
import { readLicenseSummary } from "@/lib/customers/license-summary";
import { logger } from "@/lib/utils/logger";

/**
 * Customers that have a front-of-license photo but no saved license details.
 * GET  -> list (id, name, frontUrl, existing dob)
 * POST -> staff-confirmed details saved to customers.dob / customers.driver_license
 * Nothing read by the scanner is saved until staff confirm it here.
 */
const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;
const IMAGE = /\.(jpe?g|png|webp)(\?|$)/i;

function text(v: unknown, max: number): string | null {
  if (typeof v !== "string") return null;
  const t = v.replace(/\s+/g, " ").trim();
  return t ? t.slice(0, max) : null;
}

export const maxDuration = 60;

export async function GET(request: NextRequest) {
  const auth = await verifyAdminOrManager(request);
  if (!auth.authorized) return auth.response;
  const one = new URL(request.url).searchParams.get("customerId");
  if (one) {
    // One customer's saved license details (shown on their profile in the Admin Panel only).
    if (auth.role !== "admin") {
      return NextResponse.json({ success: false, error: "Admins only" }, { status: 403 });
    }
    try {
      const supabase = getServiceSupabase();
      const { data: c } = await supabase.from("customers").select("dob, driver_license").eq("id", one).maybeSingle();
      if (!c) return NextResponse.json({ success: false, error: "Customer not found" }, { status: 404 });
      return NextResponse.json(
        { success: true, license: readLicenseSummary(c.dob, c.driver_license) },
        { headers: { "Cache-Control": "no-store" } },
      );
    } catch (error) {
      logger.error("ID scan identity error:", error);
      return NextResponse.json({ success: false, error: "Could not load license details" }, { status: 500 });
    }
  }
  try {
    const supabase = getServiceSupabase();
    const { data: customers, error } = await supabase
      .from("customers")
      .select("id, name, email, dob, driver_license, id_document_url")
      .order("name", { ascending: true })
      .limit(2000);
    if (error) throw error;

    const { data: bookingDocs } = await supabase
      .from("bookings")
      .select("customer_id, id_document_url, created_at")
      .not("id_document_url", "is", null)
      .order("created_at", { ascending: false })
      .limit(5000);
    const latest = new Map<string, string>();
    for (const b of bookingDocs || []) {
      if (b.customer_id && b.id_document_url && !latest.has(b.customer_id)) latest.set(b.customer_id, b.id_document_url);
    }

    const rows = [];
    for (const c of customers || []) {
      const dl = c.driver_license && typeof c.driver_license === "object" ? (c.driver_license as Record<string, unknown>) : {};
      if (typeof dl.number === "string" && dl.number.trim()) continue; // already has details
      const front = (c.id_document_url && String(c.id_document_url).trim()) || latest.get(c.id) || null;
      if (!front || !IMAGE.test(front)) continue;
      rows.push({ id: c.id, name: c.name, email: c.email, dob: c.dob ?? null, frontUrl: front, profileHasFront: Boolean(c.id_document_url) });
    }
    return NextResponse.json({ success: true, customers: rows }, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    logger.error("ID scan list error:", error);
    return NextResponse.json({ success: false, error: "Could not load customers" }, { status: 500 });
  }
}

export async function POST(request: NextRequest) {
  const auth = await verifyAdminOrManager(request);
  if (!auth.authorized) return auth.response;
  try {
    const body = (await request.json()) as Record<string, unknown>;
    const customerId = typeof body.customerId === "string" ? body.customerId : "";
    if (!customerId) return NextResponse.json({ success: false, error: "customerId is required" }, { status: 400 });

    const dob = text(body.dob, 10);
    const expires = text(body.expires, 10);
    if ((dob && !ISO_DATE.test(dob)) || (expires && !ISO_DATE.test(expires))) {
      return NextResponse.json({ success: false, error: "Dates must be YYYY-MM-DD" }, { status: 400 });
    }
    const licenseState = text(body.licenseState, 2);
    const state = text(body.state, 2);
    if ((licenseState && !/^[A-Za-z]{2}$/.test(licenseState)) || (state && !/^[A-Za-z]{2}$/.test(state))) {
      return NextResponse.json({ success: false, error: "State must be a two-letter code" }, { status: 400 });
    }
    const zip = text(body.zip, 10);
    if (zip && !/^[A-Za-z0-9 -]{3,10}$/.test(zip)) {
      return NextResponse.json({ success: false, error: "ZIP code looks invalid" }, { status: 400 });
    }
    const licenseNumber = text(body.licenseNumber, 30);
    if (!licenseNumber && !dob) {
      return NextResponse.json({ success: false, error: "Enter at least a license number or date of birth" }, { status: 400 });
    }

    const supabase = getServiceSupabase();
    const { data: existing } = await supabase.from("customers").select("driver_license, id_document_url").eq("id", customerId).maybeSingle();
    if (!existing) return NextResponse.json({ success: false, error: "Customer not found" }, { status: 404 });
    const previous = existing.driver_license && typeof existing.driver_license === "object" ? (existing.driver_license as Record<string, unknown>) : {};

    const nameOnLicense = text(body.nameOnLicense, 100);
    const update: Record<string, unknown> = {
      driver_license: {
        ...previous,
        ...(nameOnLicense ? { name: nameOnLicense } : {}),
        number: licenseNumber,
        state: licenseState?.toUpperCase() ?? null,
        expires,
        address: { line1: text(body.addressLine, 120), city: text(body.city, 60), state: state?.toUpperCase() ?? null, zip },
        confirmed_at: new Date().toISOString(),
        confirmed_by: auth.userId,
        source: body.source === "manual" ? "manual" : "front_scan",
      },
    };
    if (dob) update.dob = dob;
    // Pin the photo to the profile so it is reused on future bookings.
    if (!existing.id_document_url) {
      const onFile = await findFrontIdOnFile(supabase, customerId);
      if (onFile) update.id_document_url = onFile; // derived on the server, never taken from the request
    }
    const { error } = await supabase.from("customers").update(update).eq("id", customerId);
    if (error) {
      logger.error("ID scan save error:", error);
      return NextResponse.json({ success: false, error: "Could not save to the customer profile" }, { status: 500 });
    }

    // Signed agreements print the renter's license details, so refresh the customer's existing ones.
    let agreementsUpdated = 0;
    let agreementsFailed = 0;
    try {
      const { data: signed } = await supabase
        .from("bookings")
        .select("*")
        .eq("customer_id", customerId)
        .not("rental_agreement_url", "is", null)
        .order("created_at", { ascending: false })
        .limit(25);
      for (const booking of signed || []) {
        try {
          if (await regenerateSignedAgreementForBooking(supabase, booking)) agreementsUpdated++;
        } catch (err) {
          agreementsFailed++;
          logger.error("Agreement refresh after license save failed:", err);
        }
      }
    } catch (err) {
      logger.error("Agreement lookup after license save failed:", err);
    }
    return NextResponse.json({ success: true, agreementsUpdated, agreementsFailed });
  } catch (error) {
    logger.error("ID scan POST error:", error);
    return NextResponse.json({ success: false, error: "Could not save license details" }, { status: 500 });
  }
}
