import { fetchActiveTuroBlockedRows } from "@/lib/admin/turo-blocked-fetch";
import { fetchVehicleById } from "@/lib/admin/vehicle-details-queries";
import type { LedgerCost, LedgerTrip, VehicleFinanceRecords } from "@/lib/finance/vehicle-ledger";
import { formatTuroOccupancyCustomerName, resolveTuroTripRevenue } from "@/lib/utils/turo-blocked-date";
import { REVENUE_BOOKING_STATUSES } from "@/lib/finance/revenue-status";
import { withContractTotals } from "@/lib/utils/recurring-booking";
import { financingEndDate } from "@/lib/vehicles/service-status";

type Row = Record<string, unknown>;
type BookingMoneyRow = Row & {
  pickup_date: string;
  return_date: string;
  status: string;
  total_price: number | null;
  admin_notes: string | null;
};
/** Service-role Supabase client, typed loosely like the other vehicle queries. */
type ServiceSupabase = any;

const text = (value: unknown) => (typeof value === "string" ? value.trim() : "");
const money = (value: unknown) => Number(value) || 0;
const day = (...values: unknown[]) => (values.map(text).find(Boolean) ?? "").slice(0, 10);

/** Money records for one vehicle, or null if it doesn't exist. Throws if any source can't be read, so a total is never silently short. */
export async function fetchVehicleFinanceRecords(
  supabase: ServiceSupabase,
  vehicleId: string
): Promise<VehicleFinanceRecords | null> {
  const [vehicle, bookings, turoRows, expenses, maintenance, tickets] = await Promise.all([
    fetchVehicleById(supabase, vehicleId, "admin"),
    supabase
      .from("bookings")
      .select("id, customer_name, pickup_date, return_date, total_price, status, admin_notes")
      .eq("vehicle_id", vehicleId)
      .in("status", REVENUE_BOOKING_STATUSES),
    fetchActiveTuroBlockedRows(supabase, { vehicleId }),
    supabase
      .from("expenses")
      .select("id, category, amount, date, description")
      .eq("vehicle_id", vehicleId),
    supabase
      .from("maintenance_records")
      .select("id, title, cost, completed_date, scheduled_date, created_at")
      .eq("vehicle_id", vehicleId)
      .eq("status", "completed"),
    supabase
      .from("tickets")
      .select("id, prefix, ticket_number, municipality, amount_due, status, violation_date, created_at")
      .eq("vehicle_id", vehicleId),
  ]);
  if (!vehicle) return null;
  for (const result of [bookings, expenses, maintenance, tickets]) {
    if (result.error) throw new Error(result.error.message);
  }

  const trips: LedgerTrip[] = [
    ...((bookings.data ?? []) as BookingMoneyRow[]).map((row) => withContractTotals(row)).map((b) => ({
      id: String(b.id),
      kind: "booking" as const,
      customerName: text(b.customer_name) || "Guest",
      startDate: day(b.pickup_date),
      endDate: day(b.return_date),
      total: money(b.total_price),
    })),
    ...turoRows.map((t) => {
      const reason = (t.reason as string | null) ?? null;
      return {
        id: String(t.id),
        kind: "turo" as const,
        customerName: formatTuroOccupancyCustomerName(reason, vehicle.displayName),
        startDate: day(t.start_date),
        endDate: day(t.end_date),
        total: resolveTuroTripRevenue({ earnings: t.earnings as number | string | null, reason }),
      };
    }),
  ];

  const ticketRows = (tickets.data ?? []) as Row[];
  const openTickets = ticketRows.filter((t) => t.status !== "paid" && t.status !== "dismissed");

  const costs: LedgerCost[] = [
    ...((expenses.data ?? []) as Row[]).map((e) => ({
      id: `expense:${e.id}`,
      category: text(e.category) || "other",
      description: text(e.description),
      date: day(e.date),
      amount: money(e.amount),
    })),
    ...((maintenance.data ?? []) as Row[]).map((m) => ({
      id: `maintenance:${m.id}`,
      category: "maintenance",
      description: text(m.title),
      date: day(m.completed_date, m.scheduled_date, m.created_at),
      amount: money(m.cost),
    })),
    ...ticketRows
      .filter((t) => t.status === "paid")
      .map((t) => ({
        id: `ticket:${t.id}`,
        category: "tickets",
        description: [[t.prefix, t.ticket_number].map(text).filter(Boolean).join("-"), text(t.municipality)]
          .filter(Boolean)
          .join(", "),
        date: day(t.violation_date, t.created_at),
        amount: money(t.amount_due),
      })),
  ];

  return {
    trips,
    costs,
    openTickets: {
      count: openTickets.length,
      amount: openTickets.reduce((total, t) => total + money(t.amount_due), 0),
    },
    vehicle: {
      isFinanced: vehicle.isFinanced,
      monthlyPayment: vehicle.monthlyPayment,
      paymentDayOfMonth: vehicle.paymentDayOfMonth,
      financingStartDate: vehicle.financingStartDate,
      financingEndDate: financingEndDate(vehicle.outOfService),
      purchasePrice: vehicle.purchasePrice,
    },
  };
}
