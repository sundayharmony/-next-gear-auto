import test from "node:test";
import assert from "node:assert/strict";
import { isRevenueStatus } from "@/lib/finance/revenue-status";
import { fetchAllPages } from "@/lib/utils/fetch-all-pages";
import {
  enrichBookingOverdueFields,
  getBookingOccupancyEndDate,
  getRecurringBillingSummary,
  upsertRecurringBookingMeta,
  withContractTotals,
} from "@/lib/utils/recurring-booking";
import { deriveOwnerStatus, isRevenueBooking } from "@/lib/owner/finance";
import { computeOwnerDashboardMetrics, computeOwnerFinanceSummary } from "@/lib/owner/owner-metrics";
import { fetchActiveTuroBlockedRows } from "@/lib/admin/turo-blocked-fetch";
import { computeCustomerStats, type CustomerBookingRow } from "@/app/admin/customers/customer-detail-types";
import { buildFleetStatus } from "@/app/admin/_dashboard/dashboard-widgets";
import type { OwnerBooking } from "@/lib/types";

const TODAY = "2026-12-21"; // a Monday
const WEEKLY = upsertRecurringBookingMeta("", { isRecurringLongTerm: true, weeklyDueDay: "Monday" });
const DAILY = upsertRecurringBookingMeta("", { isRecurringLongTerm: true, periodType: "daily" });

const weekly = (over: Record<string, unknown> = {}) => ({
  id: "b1",
  pickup_date: "2026-11-30",
  return_date: "2026-12-21",
  status: "active",
  total_price: 350,
  deposit: 0,
  admin_notes: WEEKLY,
  ...over,
});

test("only approved bookings count as revenue", () => {
  for (const s of ["confirmed", "active", "completed"]) assert.equal(isRevenueStatus(s), true, s);
  for (const s of ["pending", "pending_approval", "cancelled", "no-show", "", null]) {
    assert.equal(isRevenueStatus(s), false, String(s));
  }
  assert.equal(isRevenueBooking("turo"), true);
  assert.equal(isRevenueBooking("pending_approval"), false);
});

test("a weekly rental counts every week, not one", () => {
  const b = withContractTotals(weekly(), TODAY);
  assert.equal(b.total_price, 1050); // three weeks at $350
  assert.equal(b.return_date, "2026-12-21");
  assert.equal(withContractTotals(b, TODAY).total_price, 1050, "safe to run twice");
});

test("a stored return date that is behind rolls forward for open rentals only", () => {
  const stale = { return_date: "2026-12-07" };
  assert.equal(withContractTotals(weekly(stale), TODAY).total_price, 1050);
  const done = withContractTotals(weekly({ ...stale, status: "completed" }), TODAY);
  assert.equal(done.total_price, 350);
  assert.equal(done.return_date, "2026-12-07");
});

test("daily rentals count each day and normal bookings stay as they are", () => {
  const daily = withContractTotals(
    weekly({ admin_notes: DAILY, total_price: 50, pickup_date: "2026-12-10", return_date: "2026-12-14", status: "completed" }),
    TODAY
  );
  assert.equal(daily.total_price, 200);
  const plain = weekly({ admin_notes: "call first" });
  assert.equal(withContractTotals(plain, TODAY), plain);
});

test("a finished recurring rental stops billing and stops holding the car", () => {
  const ended = weekly({ status: "completed", pickup_date: "2026-10-05", return_date: "2026-10-19", deposit: 700 });
  assert.equal(getRecurringBillingSummary(ended, TODAY)?.contractTotalToDate, 700);
  assert.equal(enrichBookingOverdueFields(ended, TODAY).effective_return_date, "2026-10-19");
  assert.equal(enrichBookingOverdueFields(ended, TODAY).recurring_balance_due, 0);
  assert.equal(getBookingOccupancyEndDate(ended, TODAY), "2026-10-19");
  assert.equal(getBookingOccupancyEndDate(weekly({ return_date: "2026-12-14" }), TODAY), "2026-12-21");
});

const ownerBooking = (rawStatus: string, over: Partial<OwnerBooking> = {}) =>
  ({
    id: rawStatus,
    kind: "booking",
    vehicleId: "v1",
    pickupDate: "2026-12-20",
    returnDate: "2026-12-24",
    status: deriveOwnerStatus(rawStatus, "2026-12-20", "2026-12-24", TODAY),
    rawStatus,
    grossRevenue: 100,
    ownerPayout: 70,
    ...over,
  }) as OwnerBooking;

test("owner payouts leave out requests nobody approved", () => {
  const now = new Date(`${TODAY}T12:00:00`);
  const rows = [ownerBooking("confirmed"), ownerBooking("pending"), ownerBooking("pending_approval")];
  const summary = computeOwnerFinanceSummary(rows, [], now);
  assert.equal(summary.lifetimeRevenue, 100);
  assert.equal(summary.currentMonthPayout, 70);
  const metrics = computeOwnerDashboardMetrics([], rows, now);
  assert.equal(metrics.totalRevenue, 100);
  assert.equal(metrics.estimatedPayout, 70);
  assert.equal(metrics.monthlyRevenue.at(-1)?.revenue, 100);
  assert.equal(metrics.upcomingBookings, 2);
  assert.equal(metrics.activeRentals, 1);
});

test("an unapproved request is never shown to owners as a finished trip", () => {
  assert.equal(deriveOwnerStatus("pending_approval", "2026-12-20", "2026-12-24", TODAY), "upcoming");
  assert.equal(deriveOwnerStatus("pending", "2026-12-01", "2026-12-04", TODAY), "cancelled");
  assert.equal(deriveOwnerStatus("confirmed", "2026-12-01", "2026-12-04", TODAY), "completed");
});

test("customer totals count paid trips only", () => {
  const row = (status: string, over = {}) =>
    ({ id: status, status, pickup_date: "2026-06-01", return_date: "2026-06-04", total_price: 200, created_at: "2026-05-01", ...over }) as CustomerBookingRow;
  const stats = computeCustomerStats([row("completed"), row("pending_approval"), row("no-show"), row("cancelled")]);
  assert.equal(stats.totalSpent, 200);
  assert.equal(stats.totalDays, 3);
  assert.equal(stats.avgBookingValue, 200);
  assert.equal(stats.totalBookings, 4);
});

test("a car out on a Turo trip isn't shown as available", () => {
  const trip = { vehicle_id: "v1", start_date: "2026-12-20", end_date: "2026-12-22", source: "turo-email" };
  const fleet = buildFleetStatus(TODAY, [{ id: "v1" }, { id: "v2" }], [], [trip]);
  assert.deepEqual(fleet, { total: 2, onRent: 1, available: 1, service: 0 });
});

test("fetchAllPages reads past the first page and stops at a short one", async () => {
  const rows = Array.from({ length: 5 }, (_, i) => i);
  const asked: number[] = [];
  const got = await fetchAllPages(async (page) => {
    asked.push(page);
    return rows.slice((page - 1) * 2, page * 2);
  }, 2);
  assert.deepEqual(got, rows);
  assert.deepEqual(asked, [1, 2, 3]);
});

test("a failed Turo lookup is an error, not an empty list", async () => {
  const query: Record<string, unknown> = {};
  for (const m of ["select", "eq", "is", "order", "gte", "lte"]) query[m] = () => query;
  query.then = (resolve: (v: unknown) => void) => resolve({ data: null, error: { message: "timeout" } });
  await assert.rejects(() => fetchActiveTuroBlockedRows({ from: () => query }), /timeout/);
});
