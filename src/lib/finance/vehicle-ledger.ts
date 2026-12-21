import { countBookedDaysInRange, prorateTripRevenueInRange } from "@/lib/finance/booking-proration";
import { countInclusiveTripDays } from "@/lib/utils/turo-blocked-date";
import { listFinancingPayments, type FinancedVehicle } from "@/lib/utils/financing";

/** One trip that earned money: a website booking or a Turo trip. */
export interface LedgerTrip {
  id: string;
  kind: "booking" | "turo";
  customerName: string;
  startDate: string;
  endDate: string;
  total: number;
}

export interface LedgerCost {
  id: string;
  category: string;
  description: string;
  date: string;
  amount: number;
}

/** Everything the vehicle page needs to work out revenue, expenses and profit for any period. */
export interface VehicleFinanceRecords {
  trips: LedgerTrip[];
  /** Recorded expenses, completed maintenance and paid tickets. */
  costs: LedgerCost[];
  /** Tickets still open (unpaid or disputed): shown as a note, never counted. */
  openTickets: { count: number; amount: number };
  vehicle: FinancedVehicle;
}

export type LedgerPeriod = "all" | "year" | "month";

export interface LedgerLine {
  id: string;
  type: "revenue" | "expense";
  category: string;
  title: string;
  /** Null for the vehicle purchase, which has no recorded date. */
  date: string | null;
  endDate?: string;
  /** Set when only part of a trip falls inside the period. */
  partial?: { days: number; totalDays: number; total: number };
  amount: number;
}

export interface VehicleLedger {
  revenue: number;
  expenses: number;
  profit: number;
  revenueLines: LedgerLine[];
  expenseLines: LedgerLine[];
  /** Expense totals per category, largest first. */
  expenseCategories: Array<{ category: string; amount: number }>;
}

const cents = (n: number) => Math.round(n * 100) / 100;
const sum = (lines: Array<{ amount: number }>) => cents(lines.reduce((s, l) => s + l.amount, 0));

/** Newest first; undated lines go last. */
const newestFirst = (a: LedgerLine, b: LedgerLine) => (b.date ?? "").localeCompare(a.date ?? "");

export function ledgerPeriodStart(period: LedgerPeriod, today: string): string {
  if (period === "month") return `${today.slice(0, 7)}-01`;
  if (period === "year") return `${today.slice(0, 4)}-01-01`;
  return "0001-01-01";
}

/**
 * Same rules as Finances: trips earn evenly per day and only up to today, loan payments
 * count once due, and a vehicle bought outright counts its purchase price. That price has
 * no date, so it only appears in the all-time view.
 */
export function buildVehicleLedger(
  records: VehicleFinanceRecords,
  period: LedgerPeriod,
  today: string
): VehicleLedger {
  const from = ledgerPeriodStart(period, today);

  const revenueLines: LedgerLine[] = [];
  for (const trip of records.trips) {
    const amount = cents(prorateTripRevenueInRange(trip.startDate, trip.endDate, trip.total, from, today));
    if (amount <= 0) continue;
    const totalDays = countInclusiveTripDays(trip.startDate, trip.endDate);
    const days = countBookedDaysInRange(trip.startDate, trip.endDate, from, today);
    revenueLines.push({
      id: `${trip.kind}:${trip.id}`,
      type: "revenue",
      category: trip.kind,
      title: trip.customerName,
      date: trip.startDate,
      endDate: trip.endDate,
      ...(days < totalDays ? { partial: { days, totalDays, total: trip.total } } : {}),
      amount,
    });
  }

  const expenseLines: LedgerLine[] = records.costs
    .filter((cost) => cost.amount > 0 && cost.date >= from && cost.date <= today)
    .map((cost) => ({
      id: cost.id,
      type: "expense",
      category: cost.category,
      title: cost.description,
      date: cost.date,
      amount: cents(cost.amount),
    }));

  listFinancingPayments(records.vehicle, new Date(`${today}T12:00:00`)).forEach((payment, index) => {
    if (payment.date < from) return;
    expenseLines.push({
      id: `financing:${index}`,
      type: "expense",
      category: "financing",
      title: "Monthly loan payment",
      date: payment.date,
      amount: cents(payment.amount),
    });
  });

  const purchasePrice = records.vehicle.purchasePrice ?? 0;
  if (period === "all" && !records.vehicle.isFinanced && purchasePrice > 0) {
    expenseLines.push({
      id: "purchase",
      type: "expense",
      category: "purchase",
      title: "Vehicle purchase price",
      date: null,
      amount: cents(purchasePrice),
    });
  }

  revenueLines.sort(newestFirst);
  expenseLines.sort(newestFirst);

  const byCategory = new Map<string, number>();
  for (const line of expenseLines) {
    byCategory.set(line.category, (byCategory.get(line.category) ?? 0) + line.amount);
  }

  const revenue = sum(revenueLines);
  const expenses = sum(expenseLines);
  return {
    revenue,
    expenses,
    profit: cents(revenue - expenses),
    revenueLines,
    expenseLines,
    expenseCategories: [...byCategory]
      .map(([category, amount]) => ({ category, amount: cents(amount) }))
      .sort((a, b) => b.amount - a.amount),
  };
}
