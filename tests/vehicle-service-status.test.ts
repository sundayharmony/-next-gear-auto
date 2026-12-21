import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import type { SupabaseClient } from "@supabase/supabase-js";
import {
  financingEndDate,
  readOutOfService,
  stripOutOfService,
  wasInServiceSince,
  withOutOfService,
} from "@/lib/vehicles/service-status";
import { blocksNewTrip, setVehicleOutOfService } from "@/lib/vehicles/service-status-db";
import { formatDailyRate, getDailyRateRange } from "@/lib/vehicles/public-price";
import { mapPublicVehicleRow } from "@/lib/vehicles/public-vehicle-fields";
import { listFinancingPayments } from "@/lib/utils/financing";
import { generateLocalBusinessSchema } from "@/lib/utils/schema-generators";

const specs = { passengers: 5, mpg: 30 };

/** Minimal Supabase stand-in: canned rows per table, and a log of every write. */
function fakeDb(rows: { vehicles?: unknown; vehicle_sales?: unknown; bookings?: unknown[] }) {
  const writes: { table: string; op: string; values?: unknown }[] = [];
  const client = {
    from(table: string) {
      const result = { data: (rows as Record<string, unknown>)[table] ?? null, error: null };
      const q: Record<string, unknown> = {
        select: () => q,
        eq: () => q,
        in: () => q,
        maybeSingle: () => Promise.resolve(result),
        update: (values: unknown) => (writes.push({ table, op: "update", values }), q),
        delete: () => (writes.push({ table, op: "delete" }), q),
        then: (resolve: (v: unknown) => unknown) => Promise.resolve(result).then(resolve),
      };
      return q;
    },
  } as unknown as SupabaseClient;
  return { client, writes };
}

test("out of service marker round-trips and never leaks into specs or the public API", () => {
  const marked = withOutOfService(specs, { status: "sold", date: "2026-12-01", salePrice: 9000 });
  assert.deepEqual(readOutOfService(marked), { status: "sold", date: "2026-12-01", salePrice: 9000 });
  assert.deepEqual(stripOutOfService(marked), specs);
  assert.deepEqual(withOutOfService(marked, null), specs);
  assert.deepEqual(mapPublicVehicleRow({ id: "v1", specs: marked }).specs, specs);
  assert.equal(readOutOfService(specs), null);
  assert.equal(readOutOfService(null), null);
});

test("archiving hides the vehicle and touches nothing but the vehicle row", async () => {
  const { client, writes } = fakeDb({ vehicles: { id: "v1", specs }, bookings: [] });
  const info = { status: "archived", date: "2026-12-21" } as const;
  assert.deepEqual(await setVehicleOutOfService(client, "v1", info), { ok: true });
  assert.deepEqual(writes, [
    {
      table: "vehicles",
      op: "update",
      values: { specs: { ...specs, outOfService: info }, is_available: false, is_published: false },
    },
  ]);
});

test("a vehicle with an open booking can't leave service", async () => {
  const { client, writes } = fakeDb({
    vehicles: { id: "v1", specs },
    bookings: [{ id: "b1", status: "active", return_date: "2999-01-01" }],
  });
  const result = await setVehicleOutOfService(client, "v1", { status: "sold", date: "2026-12-21" });
  assert.equal(result.ok, false);
  assert.equal(writes.length, 0);
});

test("restore clears the marker but keeps the car hidden; bill-of-sale cars can't be restored", async () => {
  const marked = withOutOfService(specs, { status: "archived", date: "2026-12-01" });
  const ok = fakeDb({ vehicles: { id: "v1", specs: marked } });
  assert.deepEqual(await setVehicleOutOfService(ok.client, "v1", null), { ok: true });
  assert.deepEqual(ok.writes[0].values, { specs, is_available: false, is_published: false });

  const sold = fakeDb({ vehicles: { id: "v1", specs: marked }, vehicle_sales: { id: "s1" } });
  assert.equal((await setVehicleOutOfService(sold.client, "v1", null)).ok, false);
  assert.equal(sold.writes.length, 0);
});

test("out of service vehicles block new trips but allow past ones to be recorded", async () => {
  const { client } = fakeDb({ vehicles: { specs: withOutOfService(specs, { status: "archived", date: "2026-01-01" }) } });
  assert.equal(await blocksNewTrip(client, "v1", "2999-01-01"), true);
  assert.equal(await blocksNewTrip(client, "v1", "2020-01-01"), false);
  assert.equal(await blocksNewTrip(fakeDb({ vehicles: { specs } }).client, "v1", "2999-01-01"), false);
});

test("deleting a vehicle archives it", () => {
  const route = fs.readFileSync("src/app/api/admin/vehicles/route.ts", "utf8");
  assert.ok(!route.includes(".delete("), "vehicles route must never delete rows");
  assert.match(route, /export async function DELETE[\s\S]*setVehicleOutOfService/);
});

test("loan payments stop at the sale date, continue for archived cars, and past ones never change", () => {
  const loan = {
    isFinanced: true,
    monthlyPayment: 300,
    paymentDayOfMonth: 15,
    financingStartDate: "2026-01-01T12:00:00",
    purchasePrice: 20000,
  };
  const asOf = new Date(2026, 5, 20);
  const all = listFinancingPayments(loan, asOf);
  assert.equal(all.length, 6);
  const sold = financingEndDate({ status: "sold", date: "2026-03-15" });
  assert.deepEqual(listFinancingPayments({ ...loan, financingEndDate: sold }, asOf), all.slice(0, 3));
  const archived = financingEndDate({ status: "archived", date: "2026-03-15" });
  assert.deepEqual(listFinancingPayments({ ...loan, financingEndDate: archived }, asOf), all);
});

test("occupancy counts a car only for ranges it was in service", () => {
  const sold = { outOfService: { status: "sold", date: "2026-03-15" } as const };
  assert.equal(wasInServiceSince(sold, "2026-03-01"), true);
  assert.equal(wasInServiceSince(sold, "2026-04-01"), false);
  assert.equal(wasInServiceSince({}, "2026-04-01"), true);
});

test("starting price is the lowest rate customers can book now", () => {
  const cars = [
    { dailyRate: 40, isAvailable: false },
    { dailyRate: 55, isAvailable: true },
    { dailyRate: 120, isAvailable: true },
    { dailyRate: 0, isAvailable: true },
  ];
  assert.deepEqual(getDailyRateRange(cars), { min: 55, max: 120 });
  assert.deepEqual(getDailyRateRange(cars.slice(0, 1)), { min: 40, max: 40 });
  assert.equal(getDailyRateRange([]), null);
  assert.equal(formatDailyRate(49.99), "49.99");
  assert.equal(generateLocalBusinessSchema({ dailyRates: { min: 55, max: 120 } }).priceRange, "$55 - $120 per day");
  assert.equal(generateLocalBusinessSchema().priceRange, undefined);
});

test("home page has no hardcoded price", () => {
  assert.doesNotMatch(fs.readFileSync("src/app/page.tsx", "utf8"), /\$\d/);
});
