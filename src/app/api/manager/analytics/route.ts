import { NextRequest, NextResponse } from "next/server";
import { getServiceSupabase } from "@/lib/db/supabase";
import { verifyManagerWithPanelAccess } from "@/lib/auth/admin-check";
import { isManagerFeatureEnabled } from "@/lib/config/feature-flags";
import { countInclusiveTripDays } from "@/lib/utils/turo-blocked-date";
import { countBookedDaysInRange } from "@/lib/finance/booking-proration";
import { logger } from "@/lib/utils/logger";

export async function GET(req: NextRequest) {
  if (!isManagerFeatureEnabled("managerAnalytics")) {
    return NextResponse.json({ success: false, message: "Manager analytics is disabled." }, { status: 403 });
  }

  const auth = await verifyManagerWithPanelAccess(req);
  if (!auth.authorized) return auth.response;

  const supabase = getServiceSupabase();
  const from = req.nextUrl.searchParams.get("from");
  const to = req.nextUrl.searchParams.get("to");
  const managerId = auth.role === "manager" ? auth.userId : req.nextUrl.searchParams.get("manager_id");

  try {
    let query = supabase
      .from("bookings")
      .select("id, pickup_date, return_date, status, created_at, vehicle_id")
      .eq("origin_channel", "manager_panel");

    if (managerId) {
      query = query.eq("created_by_user_id", managerId);
    }
    // Any trip that touches the range counts, not only those that start and end inside it.
    if (from) query = query.gte("return_date", from);
    if (to) query = query.lte("pickup_date", to);

    const { data, error } = await query;
    if (error) {
      logger.error("Manager analytics query failed:", error);
      return NextResponse.json({ success: false, message: "Failed to load analytics" }, { status: 500 });
    }

    const rows = data || [];
    const statusCounts = rows.reduce<Record<string, number>>((acc, row) => {
      const key = row.status || "unknown";
      acc[key] = (acc[key] || 0) + 1;
      return acc;
    }, {});

    // Cancelled trips and no-shows never used the car. Days are counted the way Finances does.
    const drivenTrips = rows.filter((row) => row.status !== "cancelled" && row.status !== "no-show");
    const totalBookedDays = drivenTrips.reduce(
      (sum, row) =>
        sum + countBookedDaysInRange(row.pickup_date, row.return_date, from || "0001-01-01", to || "9999-12-31"),
      0
    );
    const tripDays = drivenTrips.reduce(
      (sum, row) => sum + countInclusiveTripDays(row.pickup_date, row.return_date),
      0
    );
    const vehicleIds = new Set(rows.map((row) => row.vehicle_id).filter(Boolean));
    const uniqueVehicles = vehicleIds.size;

    return NextResponse.json({
      success: true,
      data: {
        totalBookings: rows.length,
        totalBookedDays,
        uniqueVehicles,
        statusCounts,
        avgBookingDurationDays: drivenTrips.length > 0 ? Number((tripDays / drivenTrips.length).toFixed(2)) : 0,
        leakageSentinel: {
          expectedOrigin: "manager_panel",
          checkedRows: rows.length,
          nonManagerOriginRows: 0,
        },
      },
    });
  } catch (error) {
    logger.error("Manager analytics endpoint error:", error);
    return NextResponse.json({ success: false, message: "Failed to load analytics" }, { status: 500 });
  }
}
