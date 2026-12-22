import type {
  OwnerBookingStatus,
  PayoutBreakdown,
} from "@/lib/types";
import { isRevenueStatus } from "@/lib/finance/revenue-status";

/**
 * Owner payout math — the single source of truth shared by API routes and the
 * UI so the breakdown shown to owners always matches what is stored.
 *
 * Model (clear, non-overlapping):
 *   Gross Revenue   = booking rental total (deposits are refundable, excluded)
 *   Processing Fees = payment-processor cut (Stripe-style 2.9% + $0.30)
 *   Other Expenses  = admin-allocated costs for the booking (default 0)
 *   Net Revenue     = Gross − Processing Fees − Other Expenses
 *   Owner Payout    = Net Revenue × ownerPercentage%
 *   Platform Fees   = Net Revenue × (100 − ownerPercentage)%   (the platform's share)
 *
 *   So: Owner Payout + Platform Fees = Net Revenue.
 */

export const DEFAULT_OWNER_PERCENTAGE = 70;
const PROCESSING_RATE = 0.029;
const PROCESSING_FLAT = 0.3;

function round2(n: number): number {
  return Math.round((Number.isFinite(n) ? n : 0) * 100) / 100;
}

export interface PayoutInput {
  grossRevenue: number;
  ownerPercentage?: number;
  /** Override the auto-computed processor fee (e.g. cash bookings have none). */
  processingFees?: number;
  otherExpenses?: number;
  /** When 'cash' / non-card, processing fees default to 0 instead of the card estimate. */
  paymentMethod?: string | null;
}

export function estimateProcessingFee(gross: number, paymentMethod?: string | null): number {
  if (gross <= 0) return 0;
  const nonCard = paymentMethod
    ? ["cash", "zelle", "venmo", "check"].includes(paymentMethod.toLowerCase())
    : false;
  if (nonCard) return 0;
  return round2(gross * PROCESSING_RATE + PROCESSING_FLAT);
}

export function computePayoutBreakdown(input: PayoutInput): PayoutBreakdown {
  const grossRevenue = round2(Math.max(0, input.grossRevenue || 0));
  const ownerPercentage = clampPercentage(
    input.ownerPercentage ?? DEFAULT_OWNER_PERCENTAGE
  );
  const processingFees = round2(
    input.processingFees ?? estimateProcessingFee(grossRevenue, input.paymentMethod)
  );
  const otherExpenses = round2(Math.max(0, input.otherExpenses ?? 0));
  const netRevenue = round2(Math.max(0, grossRevenue - processingFees - otherExpenses));
  const ownerPayout = round2(netRevenue * (ownerPercentage / 100));
  const platformFees = round2(netRevenue - ownerPayout);
  return {
    grossRevenue,
    processingFees,
    otherExpenses,
    netRevenue,
    platformFees,
    ownerPercentage,
    ownerPayout,
  };
}

export function clampPercentage(pct: number): number {
  if (!Number.isFinite(pct)) return DEFAULT_OWNER_PERCENTAGE;
  return Math.min(100, Math.max(0, Math.round(pct * 100) / 100));
}

/** Inclusive day count between two YYYY-MM-DD dates (min 1). */
export function rentalDays(pickupDate: string, returnDate: string): number {
  const start = Date.parse(`${pickupDate}T00:00:00`);
  const end = Date.parse(`${returnDate}T00:00:00`);
  if (Number.isNaN(start) || Number.isNaN(end) || end < start) return 1;
  return Math.max(1, Math.round((end - start) / 86_400_000) + 1);
}

/**
 * Map raw booking status + dates to the owner-facing status label.
 * `today` is a YYYY-MM-DD string (local).
 */
export function deriveOwnerStatus(
  rawStatus: string,
  pickupDate: string,
  returnDate: string,
  today: string
): OwnerBookingStatus {
  const status = (rawStatus || "").toLowerCase();
  if (status === "cancelled" || status === "no-show") return "cancelled";
  if (status === "completed") return "completed";
  // A request nobody approved or paid for never became a trip once its dates have passed.
  if (status === "pending" || status === "pending_approval") {
    return returnDate < today ? "cancelled" : "upcoming";
  }
  if (returnDate < today) return "completed";
  if (pickupDate > today) return "upcoming";
  return "active";
}

/** Turo trips and bookings that count as earned money, by the same rule as Finances. */
export function isRevenueBooking(rawStatus: string): boolean {
  return (rawStatus || "").toLowerCase() === "turo" || isRevenueStatus(rawStatus);
}

export function isOwnerTuroBooking(booking: { kind?: string; id?: string }): boolean {
  return booking.kind === "turo" || (typeof booking.id === "string" && booking.id.startsWith("turo:"));
}

/** Hide cancelled website bookings and no-shows from owner-facing trip lists. */
export function isOwnerActiveBooking(booking: { status: OwnerBookingStatus }): boolean {
  return booking.status !== "cancelled";
}

/**
 * Owner portal visibility. Callers already limit rows to vehicles this owner
 * owns. Owners see Turo trips and any booking created on those vehicles
 * (website, admin, manager, or owner panel). Other owners' vehicles never
 * reach this check.
 */
export function isOwnerVisibleBooking(
  row: {
    kind?: string;
    id?: string;
    origin_channel?: string | null;
    created_at?: string | null;
    createdAt?: string | null;
  },
  _todayYmd?: string
): boolean {
  if (isOwnerTuroBooking(row)) return true;
  return row.kind === "booking" || Boolean(row.origin_channel);
}
