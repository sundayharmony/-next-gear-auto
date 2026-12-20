import { NextRequest, NextResponse } from "next/server";
import { getServiceSupabase } from "@/lib/db/supabase";
import { verifyAdminOrManager } from "@/lib/auth/admin-check";
import { canManageBooking } from "@/lib/bookings/financial-access";
import { sendBookingSignAgreement } from "@/lib/email/mailer";
import { logger } from "@/lib/utils/logger";
import { getVehicleDisplayName } from "@/lib/types";
import { isManagerRole } from "@/lib/auth/roles";
import { preserveSignedAgreementBeforeReset } from "@/lib/agreement/signed-agreement";
import { readJsonObject, invalidJsonResponse } from "@/lib/utils/read-json-body";

export async function POST(req: NextRequest) {
  const auth = await verifyAdminOrManager(req);
  if (!auth.authorized) return auth.response;

  try {
    const body = await readJsonObject(req);
    if (!body) return invalidJsonResponse();
    const { bookingId, resetAgreement } = body;

    if (!bookingId) {
      return NextResponse.json(
        { success: false, message: "bookingId is required" },
        { status: 400 }
      );
    }

    const supabase = getServiceSupabase();

    if (isManagerRole(auth.role)) {
      const { data: bookingCheck } = await supabase
        .from("bookings")
        .select("created_by_user_id, manager_financial_access")
        .eq("id", bookingId)
        .maybeSingle();

      if (!bookingCheck || !canManageBooking(auth.role, bookingCheck, auth.userId)) {
        return NextResponse.json(
          { success: false, message: "You do not have permission to send emails for this booking" },
          { status: 403 }
        );
      }
    }

    // If resetAgreement is true, clear the existing agreement so the customer
    // can sign a fresh one from the link we're about to send. The signed PDF is
    // copied to "<booking>/original/" first, so re-signing never overwrites it.
    if (resetAgreement) {
      const preserved = await preserveSignedAgreementBeforeReset(supabase, bookingId);
      if (preserved === "failed") {
        return NextResponse.json(
          { success: false, message: "Could not save a copy of the signed agreement, so it was not reset" },
          { status: 500 }
        );
      }
      const { error: resetError } = await supabase
        .from("bookings")
        .update({
          agreement_signed_at: null,
          rental_agreement_url: null,
          signed_name: null,
        })
        .eq("id", bookingId);

      if (resetError) {
        logger.error("Failed to reset agreement:", resetError);
        return NextResponse.json(
          { success: false, message: "Failed to reset existing agreement" },
          { status: 500 }
        );
      }
      await supabase.from("booking_activity").insert({
        booking_id: bookingId,
        action: "agreement_reset_for_resigning",
        details: { previous_signed_copy: preserved },
      });
    }

    // Fetch the booking with vehicle info
    const { data: booking, error: bookingError } = await supabase
      .from("bookings")
      .select("*")
      .eq("id", bookingId)
      .maybeSingle();

    if (bookingError || !booking) {
      return NextResponse.json(
        { success: false, message: "Booking not found" },
        { status: 404 }
      );
    }

    if (!booking.customer_email) {
      return NextResponse.json(
        { success: false, message: "Booking has no customer email" },
        { status: 400 }
      );
    }

    // Fetch vehicle name
    let vehicleName = "Vehicle";
    if (booking.vehicle_id) {
      const { data: vehicle, error: vehicleError } = await supabase
        .from("vehicles")
        .select("year, make, model")
        .eq("id", booking.vehicle_id)
        .maybeSingle();

      if (vehicleError) {
        logger.error("Failed to fetch vehicle:", vehicleError);
      } else if (vehicle) {
        vehicleName = getVehicleDisplayName(vehicle);
      }
    }

    // Send the email
    await sendBookingSignAgreement({
      bookingId: booking.id,
      customerName: booking.customer_name || "Valued Customer",
      customerEmail: booking.customer_email,
      vehicleName,
      pickupDate: booking.pickup_date,
      returnDate: booking.return_date,
      pickupTime: booking.pickup_time || undefined,
      returnTime: booking.return_time || undefined,
      totalPrice: booking.total_price || 0,
      deposit: booking.deposit || 0,
    });

    return NextResponse.json({
      success: true,
      message: `${resetAgreement ? "Agreement reset and email" : "Email"} sent to ${booking.customer_email}`,
    });
  } catch (error) {
    logger.error("Send booking email error:", error);
    return NextResponse.json(
      { success: false, message: "Failed to send booking email" },
      { status: 500 }
    );
  }
}
