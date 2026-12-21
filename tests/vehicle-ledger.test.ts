import test from "node:test";
import assert from "node:assert/strict";
import { buildVehicleLedger, type VehicleFinanceRecords } from "../src/lib/finance/vehicle-ledger";
import { paidTicketCosts } from "../src/lib/finance/ticket-costs";
import { fetchVehicleFinanceRecords } from "../src/lib/admin/vehicle-finance-records";

const TODAY = "2026-12-21";

function records(overrides: Partial<VehicleFinanceRecords> = {}): VehicleFinanceRecords {
  return {
    trips: [
      { id: "1", kind: "booking", customerName: "Finished", startDate: "2026-12-01", endDate: "2026-12-08", total: 672 },
      { id: "2", kind: "turo", customerName: "Last year", startDate: "2025-12-30", endDate: "2026-01-02", total: 400 },
      { id: "3", kind: "booking", customerName: "On the road", startDate: "2026-12-20", endDate: "2026-12-23", total: 200 },
      { id: "4", kind: "booking", customerName: "Upcoming", startDate: "2026-12-28", endDate: "2026-12-30", total: 300 },
    ],
    costs: [
      { id: "a", category: "maintenance", description: "Brakes", date: "2026-12-10", amount: 250.5 },
      { id: "b", category: "cleaning", description: "", date: "2025-06-01", amount: 40 },
    ],
    openTickets: { count: 0, amount: 0 },
    vehicle: { isFinanced: false, purchasePrice: 0 },
    ...overrides,
  };
}

test("all time counts trips up to today and the lines add up to the totals", () => {
  const ledger = buildVehicleLedger(records(), "all", TODAY);
  assert.equal(ledger.revenue, 672 + 400 + 100);
  assert.equal(ledger.expenses, 290.5);
  assert.equal(ledger.profit, 881.5);
  assert.deepEqual(ledger.revenueLines.map((l) => l.title), ["On the road", "Finished", "Last year"]);
  assert.deepEqual(ledger.revenueLines[0].partial, { days: 2, totalDays: 4, total: 200 });
  assert.equal(ledger.revenueLines[1].partial, undefined);
});

test("shorter periods only count their own days", () => {
  const year = buildVehicleLedger(records(), "year", TODAY);
  assert.equal(year.revenue, 672 + 200 + 100);
  assert.equal(year.expenses, 250.5);
  assert.equal(buildVehicleLedger(records(), "month", TODAY).revenue, 772);
});

test("loan payments count when due; a purchase price only counts all time", () => {
  const financed = records({
    costs: [],
    vehicle: { isFinanced: true, monthlyPayment: 500, paymentDayOfMonth: 15, financingStartDate: "2025-11-01T12:00:00", purchasePrice: 20000 },
  });
  assert.equal(buildVehicleLedger(financed, "all", TODAY).expenses, 14 * 500);
  assert.equal(buildVehicleLedger(financed, "year", TODAY).expenses, 12 * 500);

  const owned = records({ costs: [], vehicle: { isFinanced: false, purchasePrice: 9000 } });
  assert.equal(buildVehicleLedger(owned, "all", TODAY).expenses, 9000);
  assert.equal(buildVehicleLedger(owned, "year", TODAY).expenses, 0);
});

/** Applies eq/in/is filters to in-memory rows, like the real query builder. */
function fakeSupabase(tables: Record<string, Array<Record<string, unknown>>>, failing?: string) {
  return {
    from(table: string) {
      let rows = tables[table] ?? [];
      const result = () =>
        table === failing ? { data: null, error: { message: "boom" } } : { data: rows, error: null };
      const query = {
        select: () => query,
        order: () => query,
        eq: (col: string, value: unknown) => ((rows = rows.filter((r) => r[col] === value)), query),
        in: (col: string, values: unknown[]) => ((rows = rows.filter((r) => values.includes(r[col]))), query),
        is: (col: string, value: unknown) => ((rows = rows.filter((r) => (r[col] ?? null) === value)), query),
        maybeSingle: async () => ({ data: rows[0] ?? null, error: null }),
        then: (resolve: (value: unknown) => unknown) => Promise.resolve(result()).then(resolve),
      };
      return query;
    },
  };
}

const tables = {
  vehicles: [{ id: "v1", year: 2019, make: "Toyota", model: "Highlander", purchase_price: 0 }],
  bookings: [
    { id: "b1", vehicle_id: "v1", status: "completed", customer_name: "Ann", pickup_date: "2026-12-01", return_date: "2026-12-02", total_price: "100" },
    { id: "b2", vehicle_id: "v1", status: "cancelled", customer_name: "Bob", pickup_date: "2026-12-03", return_date: "2026-12-04", total_price: 999 },
    { id: "b3", vehicle_id: "v2", status: "completed", customer_name: "Other car", pickup_date: "2026-12-03", return_date: "2026-12-04", total_price: 999 },
  ],
  blocked_dates: [
    { id: "t1", vehicle_id: "v1", source: "turo-email", start_date: "2026-11-01", end_date: "2026-11-03", earnings: 150, reason: "Turo: Cal" },
    { id: "m1", vehicle_id: "v1", source: "manual", start_date: "2026-11-05", end_date: "2026-11-06", earnings: null },
  ],
  expenses: [{ id: "e1", vehicle_id: "v1", category: "fuel", amount: 30, date: "2026-12-02", description: null }],
  maintenance_records: [
    { id: "r1", vehicle_id: "v1", status: "completed", title: "Oil", cost: 80, completed_date: "2026-12-05T15:00:00Z" },
    { id: "r2", vehicle_id: "v1", status: "pending", title: "Tires", cost: 600 },
  ],
  tickets: [
    { id: "k1", vehicle_id: "v1", status: "paid", amount_due: 55, prefix: "P01", ticket_number: "261892", municipality: "East Orange", violation_date: "2026-10-01" },
    { id: "k2", vehicle_id: "v1", status: "unpaid", amount_due: 60 },
    { id: "k3", vehicle_id: "v1", status: "disputed", amount_due: 70 },
    { id: "k4", vehicle_id: "v1", status: "dismissed", amount_due: 80 },
  ],
};

test("records leave out cancelled trips, unfinished maintenance and tickets that aren't paid", async () => {
  const data = await fetchVehicleFinanceRecords(fakeSupabase(tables), "v1");
  assert.ok(data);
  assert.deepEqual(data.trips.map((t) => [t.kind, t.total]), [["booking", 100], ["turo", 150]]);
  assert.deepEqual(data.costs.map((c) => c.id), ["expense:e1", "maintenance:r1", "ticket:k1"]);
  assert.equal(data.costs[1].date, "2026-12-05");
  assert.equal(data.costs[2].description, "P01-261892, East Orange");
  assert.deepEqual(data.openTickets, { count: 2, amount: 130 });
});

test("a source that can't be read is an error, not a smaller total", async () => {
  await assert.rejects(fetchVehicleFinanceRecords(fakeSupabase(tables, "expenses"), "v1"), /boom/);
  assert.equal(await fetchVehicleFinanceRecords(fakeSupabase(tables), "nope"), null);
});

test("Finances reads the ticket API's field names and counts only paid tickets", () => {
  const row = { vehicleId: "v1", ticketType: "parking", municipality: "East Orange", state: "NJ", violationDate: "2026-10-01", createdAt: "2026-10-05T12:00:00Z" };
  const costs = paidTicketCosts([
    { ...row, id: "k1", status: "paid", amountDue: 55 },
    { ...row, id: "k2", status: "unpaid", amountDue: 60 },
    { ...row, id: "k3", status: "disputed", amountDue: 70 },
    { ...row, id: "k4", status: "dismissed", amountDue: 80 },
  ]);
  assert.deepEqual(costs.map((c) => [c.id, c.vehicle_id, c.amount, c.date, c.description]), [
    ["k1", "v1", 55, "2026-10-01", "Parking — East Orange, NJ"],
  ]);
});
