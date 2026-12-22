/**
 * Booking statuses that count as earned money. Requests that were never approved or paid
 * ("pending", "pending_approval"), cancellations and no-shows never do. Every total on the
 * site (dashboard, Finances, owner payouts, Life Board, customers) uses this one list.
 */
export const REVENUE_BOOKING_STATUSES = ["confirmed", "active", "completed"];

export function isRevenueStatus(status: string | null | undefined): boolean {
  return REVENUE_BOOKING_STATUSES.includes((status || "").toLowerCase());
}
