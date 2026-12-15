import { findIdPhotosForCustomers, pickIdPhotos, type IdPhotos } from "@/lib/customers/id-on-file";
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

    // ID photos are stored once per customer (profile, then their newest booking that has one);
    // a photo on this booking only fills a side the customer has nothing for.
    const customerIds = (bookings || []).map((b) => b.customer_id).filter((id): id is string => Boolean(id));
    const idPhotos = customerIds.length > 0 ? await findIdPhotosForCustomers(supabase, customerIds) : new Map();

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
          ...idPhotoFields(b, b.customer_id ? idPhotos.get(b.customer_id) : null),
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

function idPhotoFields(
  b: { id_document_url?: string | null; id_document_back_url?: string | null },
  onFile: IdPhotos | null | undefined,
) {
  const picked = pickIdPhotos(b, onFile);
  return {
    customer_id_on_file: Boolean(picked.front),
    customer_id_front_url: picked.front,
    customer_id_back_url: picked.back,
  };
}
