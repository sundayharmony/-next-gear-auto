import { NextRequest, NextResponse } from "next/server";
import { getServiceSupabase } from "@/lib/db/supabase";
import { verifyAdminOrManager } from "@/lib/auth/admin-check";
import { logger } from "@/lib/utils/logger";
import { getVehicleDisplayName } from "@/lib/types";
import {
  canViewBookingFinancials,
  redactBookingFinancials,
} from "@/lib/bookings/financial-access";

// GET: List all bookings for admin (with vehicle names)
export async function GET(req: NextRequest) {
  const auth = await verifyAdminOrManager(req);
  if (!auth.authorized) return auth.response;

  const supabase = getServiceSupabase();

  try {
    const { searchParams } = new URL(req.url);
    const status = searchParams.get("status");
    const vehicleId = searchParams.get("vehicle_id");

    // Single query with vehicle JOIN — eliminates the second DB round-trip
    let query = supabase
      .from("bookings")
      .select("*, vehicles(year, make, model), pickup_location_id, pickup_location_name, return_location_id, return_location_name, location_surcharge")
      .order("created_at", { ascending: false });

    if (status && status !== "all") {
      query = query.eq("status", status);
    }
    if (vehicleId) {
      query = query.eq("vehicle_id", vehicleId);
    }

    const page = parseInt(searchParams.get("page") || "1", 10);
    const limit = Math.min(parseInt(searchParams.get("limit") || "200", 10), 500);
    const offset = (Math.max(1, page) - 1) * limit;

    const { data: bookings, error } = await query.range(offset, offset + limit - 1);

    if (error) {
      logger.error("Admin bookings fetch error:", error);
      return NextResponse.json(
        { success: false, message: "Failed to fetch bookings" },
        { status: 500 }
      );
    }

    // A customer's ID counts as "on file" when it is on this booking, on their profile,
    // or on any of their other bookings (same fallback the customer profile page uses).
    const customerIds = Array.from(
      new Set((bookings || []).map((b) => b.customer_id).filter((id): id is string => Boolean(id))),
    );
    const customersWithId = new Set<string>();
    if (customerIds.length > 0) {
      const [{ data: profiles }, { data: idBookings }] = await Promise.all([
        supabase.from("customers").select("id, id_document_url").in("id", customerIds).not("id_document_url", "is", null),
        supabase.from("bookings").select("customer_id").in("customer_id", customerIds).not("id_document_url", "is", null),
      ]);
      for (const p of profiles || []) if (p.id) customersWithId.add(p.id as string);
      for (const r of idBookings || []) if (r.customer_id) customersWithId.add(r.customer_id as string);
    }

    const enriched = (bookings || []).map((b) => {
      const v = b.vehicles as unknown as { year: number; make: string; model: string } | null;
      const { vehicles: _v, ...rest } = b;
      // Centralized authorization: managers only see financials on bookings an
      // admin has explicitly granted. Admins always see full data.
      return redactBookingFinancials(
        {
          ...rest,
          vehicleName: v ? getVehicleDisplayName(v) : "Unknown Vehicle",
          customerName: b.customer_name || "Guest",
          customer_id_on_file: Boolean(b.id_document_url) || (b.customer_id ? customersWithId.has(b.customer_id) : false),
        },
        canViewBookingFinancials(auth.role, b)
      );
    });

    return NextResponse.json({ data: enriched, success: true }, {
      headers: {
        "Cache-Control": "no-store, no-cache",
      },
    });
  } catch {
    return NextResponse.json(
      { success: false, message: "Invalid request" },
      { status: 400 }
    );
  }
}
