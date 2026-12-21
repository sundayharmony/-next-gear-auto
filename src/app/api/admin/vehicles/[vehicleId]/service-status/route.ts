import { NextRequest, NextResponse } from "next/server";
import { verifyAdmin } from "@/lib/auth/admin-check";
import { getServiceSupabase } from "@/lib/db/supabase";
import { getBusinessTodayYyyyMmDd, isYyyyMmDd } from "@/lib/utils/booking-dates";
import { invalidJsonResponse, readJsonObject } from "@/lib/utils/read-json-body";
import type { OutOfServiceInfo } from "@/lib/vehicles/service-status";
import { setVehicleOutOfService } from "@/lib/vehicles/service-status-db";

function badRequest(message: string) {
  return NextResponse.json({ success: false, message }, { status: 400 });
}

/** POST { status: "archived" | "sold" | "in_service", date?, salePrice? } */
export async function POST(
  req: NextRequest,
  { params }: { params: Promise<{ vehicleId: string }> }
) {
  const auth = await verifyAdmin(req);
  if (!auth.authorized) return auth.response;

  const { vehicleId } = await params;
  const body = await readJsonObject(req);
  if (!body) return invalidJsonResponse();

  const { status, salePrice } = body;
  if (status !== "archived" && status !== "sold" && status !== "in_service") {
    return badRequest("status must be archived, sold or in_service");
  }

  let info: OutOfServiceInfo | null = null;
  if (status !== "in_service") {
    const today = getBusinessTodayYyyyMmDd();
    const date = body.date ?? today;
    if (!isYyyyMmDd(date)) return badRequest("Date must be YYYY-MM-DD");
    if (date > today) return badRequest("Date can't be in the future");
    info = { status, date };
    if (status === "sold" && salePrice !== undefined && salePrice !== null) {
      if (typeof salePrice !== "number" || !Number.isFinite(salePrice) || salePrice <= 0) {
        return badRequest("Sale price must be a positive number");
      }
      info.salePrice = salePrice;
    }
  }

  const result = await setVehicleOutOfService(getServiceSupabase(), vehicleId, info);
  if (!result.ok) {
    return NextResponse.json({ success: false, message: result.message }, { status: result.status });
  }
  return NextResponse.json({ success: true, data: { outOfService: info } });
}
