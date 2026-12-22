import type { BookingDbRow } from "@/lib/types";
import { isRevenueStatus } from "@/lib/finance/revenue-status";
import { withContractTotals } from "@/lib/utils/recurring-booking";
import { daysBetween } from "@/lib/utils/date-helpers";

export type CustomerBookingRow = BookingDbRow;

export type CustomerTicketRow = {
  id: string;
  ticketType: string;
  violationDate: string;
  municipality: string;
  state: string;
  prefix: string;
  ticketNumber: string;
  amountDue: number;
  status: string;
  vehicleName: string;
};

export type CustomerStats = {
  totalSpent: number;
  completedTrips: number;
  activeTrips: number;
  cancelledTrips: number;
  totalBookings: number;
  totalDays: number;
  avgBookingValue: number;
  hasSignedAgreement: boolean;
  lastBooking?: CustomerBookingRow;
  firstBooking?: CustomerBookingRow;
};

export function computeCustomerStats(bookings: CustomerBookingRow[]): CustomerStats {
  // Unapproved requests, cancellations and no-shows were never paid for.
  const paidTrips = bookings.filter((b) => isRevenueStatus(b.status)).map((b) => withContractTotals(b));
  const totalSpent = paidTrips.reduce((sum, b) => sum + (b.total_price ?? 0), 0);
  const completedTrips = bookings.filter((b) => b.status === "completed").length;
  const activeTrips = bookings.filter((b) => b.status === "active" || b.status === "confirmed").length;
  const cancelledTrips = bookings.filter((b) => b.status === "cancelled").length;
  const totalBookings = bookings.length;

  const totalDays = paidTrips.reduce((sum, b) => {
    if (!b.pickup_date || !b.return_date) return sum;
    return sum + Math.max(1, daysBetween(b.pickup_date, b.return_date));
  }, 0);

  const avgBookingValue = paidTrips.length > 0 ? totalSpent / paidTrips.length : 0;
  const hasSignedAgreement = bookings.some((b) => b.agreement_signed_at);
  const sortedBookings = [...bookings].sort(
    (a, b) => new Date(b.created_at || "").getTime() - new Date(a.created_at || "").getTime()
  );

  return {
    totalSpent,
    completedTrips,
    activeTrips,
    cancelledTrips,
    totalBookings,
    totalDays,
    avgBookingValue,
    hasSignedAgreement,
    lastBooking: sortedBookings[0],
    firstBooking: sortedBookings[sortedBookings.length - 1],
  };
}
