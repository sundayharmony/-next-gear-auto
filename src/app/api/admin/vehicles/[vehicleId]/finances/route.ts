import { NextRequest, NextResponse } from "next/server";
import { verifyAdmin } from "@/lib/auth/admin-check";
import { getServiceSupabase } from "@/lib/db/supabase";
import { fetchVehicleFinanceRecords } from "@/lib/admin/vehicle-finance-records";
import { logger } from "@/lib/utils/logger";

/** Admin only: the trips and costs behind a vehicle's revenue, expenses and profit. */
export async function GET(
  req: NextRequest,
  { params }: { params: Promise<{ vehicleId: string }> }
) {
  const auth = await verifyAdmin(req);
  if (!auth.authorized) return auth.response;

  const { vehicleId } = await params;
  try {
    const records = await fetchVehicleFinanceRecords(getServiceSupabase(), vehicleId);
    if (!records) {
      return NextResponse.json({ success: false, message: "Vehicle not found" }, { status: 404 });
    }
    return NextResponse.json({ success: true, data: records }, {
      headers: { "Cache-Control": "no-store, no-cache" },
    });
  } catch (error) {
    logger.error("Vehicle finances GET error:", error);
    return NextResponse.json({ success: false, message: "Failed to load financials" }, { status: 500 });
  }
}
