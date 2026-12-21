import type { SupabaseClient } from "@supabase/supabase-js";
import { logger } from "@/lib/utils/logger";
import { getBusinessTodayYyyyMmDd } from "@/lib/utils/booking-dates";
import { hasBlockingBookingsForSale, SALE_BLOCKING_STATUSES } from "@/lib/vehicle-sale/guards";
import { readOutOfService, withOutOfService, type OutOfServiceInfo } from "@/lib/vehicles/service-status";

export type ServiceStatusResult = { ok: true } | { ok: false; status: number; message: string };

/**
 * Take a vehicle out of service, or return it when `info` is null.
 * Only the vehicle row changes: bookings, expenses, tickets and maintenance are untouched.
 */
export async function setVehicleOutOfService(
  supabase: SupabaseClient,
  vehicleId: string,
  info: OutOfServiceInfo | null
): Promise<ServiceStatusResult> {
  const { data: vehicle, error } = await supabase
    .from("vehicles")
    .select("id, specs")
    .eq("id", vehicleId)
    .maybeSingle();
  if (error) {
    logger.error("Service status vehicle lookup failed:", error);
    return { ok: false, status: 500, message: "Failed to load vehicle" };
  }
  if (!vehicle) return { ok: false, status: 404, message: "Vehicle not found" };

  if (info) {
    const { data: openBookings, error: bookingsError } = await supabase
      .from("bookings")
      .select("id, status, return_date")
      .eq("vehicle_id", vehicleId)
      .in("status", [...SALE_BLOCKING_STATUSES]);
    if (bookingsError) {
      logger.error("Service status bookings check failed:", bookingsError);
      return { ok: false, status: 500, message: "Failed to verify bookings" };
    }
    if (hasBlockingBookingsForSale(openBookings || [], getBusinessTodayYyyyMmDd())) {
      return {
        ok: false,
        status: 409,
        message:
          "This vehicle has open bookings (awaiting approval, pending, confirmed, or active). Complete or cancel them first.",
      };
    }
  } else {
    // A bill of sale is a legal record; don't quietly put that car back on the fleet.
    const { data: sale } = await supabase
      .from("vehicle_sales")
      .select("id")
      .eq("vehicle_id", vehicleId)
      .maybeSingle();
    if (sale) {
      return { ok: false, status: 409, message: "This vehicle has a bill of sale and can't be restored." };
    }
  }

  const specs = withOutOfService(vehicle.specs, info);
  // Restored vehicles stay hidden until the admin reviews and publishes them.
  const { error: updateError } = await supabase
    .from("vehicles")
    .update({ specs, is_available: false, is_published: false })
    .eq("id", vehicleId);
  if (updateError) {
    logger.error("Service status update failed:", updateError);
    return { ok: false, status: 500, message: "Failed to update vehicle" };
  }
  return { ok: true };
}

/** True when the vehicle is archived or sold and so can't take a trip ending today or later. */
export async function blocksNewTrip(
  supabase: SupabaseClient,
  vehicleId: string,
  returnDate: string
): Promise<boolean> {
  if (returnDate < getBusinessTodayYyyyMmDd()) return false;
  const { data } = await supabase.from("vehicles").select("specs").eq("id", vehicleId).maybeSingle();
  return readOutOfService(data?.specs) !== null;
}

export const NOT_IN_SERVICE_MESSAGE = "This vehicle is not in service and can't be booked.";
