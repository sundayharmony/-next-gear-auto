import { NextRequest, NextResponse } from "next/server";
import { getServiceSupabase } from "@/lib/db/supabase";
import { verifyAdmin } from "@/lib/auth/admin-check";
import { parsePaymentAmount, sumBookingPaymentAmounts } from "@/lib/bookings/payments";
import { syncRecurringPaymentsToDate } from "@/lib/bookings/recurring-payments";
import { logger } from "@/lib/utils/logger";
import { readJsonObject, invalidJsonResponse } from "@/lib/utils/read-json-body";

// GET: Fetch booking payments
export async function GET(request: NextRequest) {
  const auth = await verifyAdmin(request);
  if (!auth.authorized) return auth.response;

  try {
    const { searchParams } = new URL(request.url);
    const bookingId = searchParams.get("booking_id");

    if (!bookingId) {
      return NextResponse.json(
        { success: false, message: "booking_id query parameter is required" },
        { status: 400 }
      );
    }

    const limit = Math.min(parseInt(searchParams.get("limit") || "50", 10), 500);
    const offset = Math.max(0, parseInt(searchParams.get("offset") || "0", 10));

    const supabase = getServiceSupabase();

    const { data, error } = await supabase
      .from("booking_payments")
      .select("id, booking_id, amount, method, note, received_at")
      .eq("booking_id", bookingId)
      .order("received_at", { ascending: false })
      .range(offset, offset + limit - 1);

    if (error) {
      logger.error("Error fetching booking payments:", error);
      return NextResponse.json(
        { success: false, message: error.message },
        { status: 500 }
      );
    }

    return NextResponse.json({
      success: true,
      data: data || [],
    }, {
      headers: {
        "Cache-Control": "no-store, no-cache",
      },
    });
  } catch (error) {
    logger.error("Unexpected error in GET /api/admin/booking-payments:", error);
    return NextResponse.json(
      { success: false, message: "Internal server error" },
      { status: 500 }
    );
  }
}

// POST: Create a new booking payment and update booking deposit
export async function POST(request: NextRequest) {
  const auth = await verifyAdmin(request);
  if (!auth.authorized) return auth.response;

  try {
    const body = await readJsonObject(request);
    if (!body) return invalidJsonResponse();
    const { booking_id, amount, method, note, sync_recurring_weeks } = body;

    if (sync_recurring_weeks === true) {
      if (!booking_id) {
        return NextResponse.json(
          { success: false, message: "booking_id is required" },
          { status: 400 }
        );
      }
      const supabase = getServiceSupabase();
      try {
        const result = await syncRecurringPaymentsToDate(supabase, booking_id);
        return NextResponse.json({ success: true, data: result });
      } catch (err) {
        const message = err instanceof Error ? err.message : "Sync failed";
        return NextResponse.json({ success: false, message }, { status: 400 });
      }
    }

    // Validation
    if (!booking_id) {
      return NextResponse.json(
        { success: false, message: "booking_id is required" },
        { status: 400 }
      );
    }

    const parsedAmount = parsePaymentAmount(amount);
    if (parsedAmount === null) {
      return NextResponse.json(
        { success: false, message: "amount must be a positive number up to 100,000" },
        { status: 400 }
      );
    }

    if (!method || typeof method !== "string" || method.length > 40) {
      return NextResponse.json(
        { success: false, message: "method is required" },
        { status: 400 }
      );
    }

    const supabase = getServiceSupabase();

    // Verify booking_id exists in the bookings table
    const { data: bookingExists, error: bookingError } = await supabase
      .from("bookings")
      .select("id")
      .eq("id", booking_id)
      .maybeSingle();

    if (bookingError) {
      logger.error("Booking payment lookup error:", bookingError);
      return NextResponse.json(
        { success: false, message: "Unable to verify booking" },
        { status: 500 }
      );
    }

    if (!bookingExists) {
      return NextResponse.json(
        { success: false, message: "Booking not found" },
        { status: 404 }
      );
    }

    // Let the DB generate the UUID id and received_at timestamp via defaults
    const insertPayload: Record<string, unknown> = {
      booking_id,
      amount: parsedAmount,
      method,
      note: typeof note === "string" && note.trim() ? note.trim().slice(0, 1000) : null,
    };

    const { data: paymentData, error: paymentError } = await supabase
      .from("booking_payments")
      .insert([insertPayload])
      .select("id")
      .maybeSingle();

    if (paymentError) {
      logger.error("Error creating booking payment: " + paymentError.message + " | code: " + paymentError.code + " | details: " + paymentError.details);
      return NextResponse.json(
        { success: false, message: paymentError.message },
        { status: 500 }
      );
    }

    // Calculate total payments — re-fetch after insert to include the new payment
    const { data: allPayments, error: sumError } = await supabase
      .from("booking_payments")
      .select("amount")
      .eq("booking_id", booking_id);

    if (sumError) {
      logger.error("Error calculating total payments:", sumError);
      return NextResponse.json(
        { success: false, message: sumError.message },
        { status: 500 }
      );
    }

    const newDeposit = sumBookingPaymentAmounts(allPayments || []);

    // Update booking deposit
    const { error: updateError } = await supabase
      .from("bookings")
      .update({ deposit: newDeposit })
      .eq("id", booking_id);

    if (updateError) {
      logger.error("Error updating booking deposit:", updateError);
      return NextResponse.json(
        { success: false, message: updateError.message },
        { status: 500 }
      );
    }

    return NextResponse.json(
      {
        success: true,
        data: {
          id: paymentData?.id,
          new_deposit: newDeposit,
        },
      },
      { status: 201 }
    );
  } catch (error) {
    logger.error("Unexpected error in POST /api/admin/booking-payments:", error);
    return NextResponse.json(
      { success: false, message: "Internal server error" },
      { status: 500 }
    );
  }
}

// DELETE: Remove a booking payment and recalculate deposit
export async function DELETE(request: NextRequest) {
  const auth = await verifyAdmin(request);
  if (!auth.authorized) return auth.response;

  try {
    const { searchParams } = new URL(request.url);
    const paymentId = searchParams.get("id");

    if (!paymentId) {
      return NextResponse.json(
        { success: false, message: "id query parameter is required" },
        { status: 400 }
      );
    }

    const supabase = getServiceSupabase();

    // Get the payment first to know the booking_id
    const { data: payment, error: fetchError } = await supabase
      .from("booking_payments")
      .select("id, booking_id")
      .eq("id", paymentId)
      .maybeSingle();

    if (fetchError || !payment) {
      return NextResponse.json(
        { success: false, message: "Payment not found" },
        { status: 404 }
      );
    }

    const bookingId = payment.booking_id;

    // Delete the payment
    const { error: deleteError } = await supabase
      .from("booking_payments")
      .delete()
      .eq("id", paymentId);

    if (deleteError) {
      logger.error("Error deleting booking payment: " + deleteError.message);
      return NextResponse.json(
        { success: false, message: deleteError.message },
        { status: 500 }
      );
    }

    // Recalculate total payments for the booking
    const { data: remainingPayments, error: sumError } = await supabase
      .from("booking_payments")
      .select("amount")
      .eq("booking_id", bookingId);

    if (sumError) {
      logger.error("Error recalculating payments after delete:", sumError);
      return NextResponse.json(
        { success: false, message: sumError.message },
        { status: 500 }
      );
    }

    const newDeposit = sumBookingPaymentAmounts(remainingPayments || []);

    // Update booking deposit
    const { error: updateError } = await supabase
      .from("bookings")
      .update({ deposit: newDeposit })
      .eq("id", bookingId);

    if (updateError) {
      logger.error("Error updating booking deposit after payment delete:", updateError);
      return NextResponse.json(
        { success: false, message: updateError.message },
        { status: 500 }
      );
    }

    return NextResponse.json({
      success: true,
      data: { new_deposit: newDeposit },
    });
  } catch (error) {
    logger.error("Unexpected error in DELETE /api/admin/booking-payments:", error);
    return NextResponse.json(
      { success: false, message: "Internal server error" },
      { status: 500 }
    );
  }
}
