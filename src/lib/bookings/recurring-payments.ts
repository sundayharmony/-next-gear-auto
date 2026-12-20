import type { SupabaseClient } from "@supabase/supabase-js";
import { sumBookingPaymentAmounts } from "@/lib/bookings/payments";
import { getBusinessTodayYyyyMmDd } from "@/lib/utils/booking-dates";
import {
  getRecognizedRecurringPeriodEnds,
  getRecurringBillingSummary,
  isRecurringConfigured,
  listRecurringDueDates,
  parseRecurringBookingMeta,
  recurringPeriodPaymentNote,
} from "@/lib/utils/recurring-booking";

export interface SyncRecurringPaymentsResult {
  new_deposit: number;
  payments_added: number;
  weeks_due: number;
}

/**
 * Ensures one booking_payments row per billing period due through today, then
 * recalculates deposit from the ledger. Used when marking recurring rentals caught up.
 */
export async function syncRecurringPaymentsToDate(
  supabase: SupabaseClient,
  bookingId: string
): Promise<SyncRecurringPaymentsResult> {
  const { data: booking, error: bookingError } = await supabase
    .from("bookings")
    .select("pickup_date, total_price, deposit, admin_notes, payment_method")
    .eq("id", bookingId)
    .maybeSingle();

  if (bookingError || !booking) {
    throw new Error("Booking not found");
  }

  const summary = getRecurringBillingSummary({
    pickup_date: booking.pickup_date,
    total_price: Number(booking.total_price) || 0,
    deposit: booking.deposit,
    admin_notes: booking.admin_notes,
  });

  if (!summary) {
    throw new Error("Booking is not a recurring long-term rental");
  }

  const meta = parseRecurringBookingMeta(booking.admin_notes);
  if (!isRecurringConfigured(meta)) {
    throw new Error(
      summary.periodType === "daily"
        ? "Daily recurring rental is not configured"
        : "Weekly due day is not set for this recurring rental"
    );
  }

  const today = getBusinessTodayYyyyMmDd();
  const dueDates = listRecurringDueDates(booking.pickup_date, meta, today);

  const { data: existing, error: listError } = await supabase
    .from("booking_payments")
    .select("id, note, amount")
    .eq("booking_id", bookingId)
    .order("received_at", { ascending: true });

  if (listError) {
    throw new Error(listError.message);
  }

  const paidPeriodEnds = getRecognizedRecurringPeriodEnds(
    existing || [],
    dueDates,
    summary.weeklyRate
  );

  const method =
    typeof booking.payment_method === "string" && booking.payment_method
      ? booking.payment_method
      : "cash";

  // One insert for every missing period: a single statement is all-or-nothing,
  // so a failure part-way can't leave some periods recorded and the deposit
  // stale (the old per-period loop threw after partial inserts).
  const missingRows = [...new Set(dueDates)]
    .filter((periodEnd) => !paidPeriodEnds.has(periodEnd))
    .map((periodEnd) => ({
      booking_id: bookingId,
      amount: summary.weeklyRate,
      method,
      note: recurringPeriodPaymentNote(periodEnd, summary.periodType),
    }));

  if (missingRows.length > 0) {
    const { error: insertError } = await supabase.from("booking_payments").insert(missingRows);
    if (insertError) {
      throw new Error(insertError.message);
    }
  }
  const paymentsAdded = missingRows.length;

  const { data: allPayments, error: sumError } = await supabase
    .from("booking_payments")
    .select("amount")
    .eq("booking_id", bookingId);

  if (sumError) {
    throw new Error(sumError.message);
  }

  const newDeposit = sumBookingPaymentAmounts(allPayments || []);

  const { error: updateError } = await supabase
    .from("bookings")
    .update({ deposit: newDeposit })
    .eq("id", bookingId);

  if (updateError) {
    throw new Error(updateError.message);
  }

  return {
    new_deposit: newDeposit,
    payments_added: paymentsAdded,
    weeks_due: summary.weeksDue,
  };
}

export function isRecurringLongTermBooking(adminNotes?: string | null): boolean {
  return isRecurringConfigured(parseRecurringBookingMeta(adminNotes));
}
