/**
 * Pure helpers for booking deposit ↔ payment rows (used by admin booking-payments API).
 */

export function sumBookingPaymentAmounts(rows: { amount: number | null | undefined }[]): number {
  return rows.reduce((sum, p) => sum + (Number(p.amount) || 0), 0);
}

/** Largest single payment staff can record (guards typos like an extra zero row of digits). */
export const MAX_RECORDED_PAYMENT = 100_000;

/**
 * Parse a staff-entered payment amount. Rejects partial numbers ("12abc"), Infinity,
 * zero/negative and absurd values; rounds to cents.
 */
export function parsePaymentAmount(value: unknown): number | null {
  const n = typeof value === "number" ? value : typeof value === "string" && value.trim() !== "" ? Number(value) : NaN;
  if (!Number.isFinite(n) || n <= 0 || n > MAX_RECORDED_PAYMENT) return null;
  const cents = Math.round(n * 100) / 100;
  return cents > 0 ? cents : null;
}

/**
 * A completed Checkout session only means money arrived when Stripe says it is paid.
 * (Delayed methods such as bank debits complete as "unpaid" and settle later.)
 */
export function isCheckoutSessionPaid(session: { payment_status?: string | null }): boolean {
  return session.payment_status === "paid" || session.payment_status === "no_payment_required";
}
