import test from "node:test";
import assert from "node:assert/strict";
import { allTimeRange, purchaseCostInRange } from "@/lib/finance/all-time";
import { getVehicleDetail } from "@/app/admin/finances/use-finances-mutations";
import type { Vehicle } from "@/lib/types";

const month = { from: "2026-12-01", to: "2026-12-21" };
const all = { from: "2025-03-01", to: "2026-12-21", allTime: true };

test("a car bought outright counts its price in the all-time view only", () => {
  const owned = { isFinanced: false, purchasePrice: 20000 };
  assert.equal(purchaseCostInRange(owned, month), 0);
  assert.equal(purchaseCostInRange(owned, { from: all.from, to: all.to }), 0, "same dates picked by hand");
  assert.equal(purchaseCostInRange(owned, all), 20000);
  assert.equal(purchaseCostInRange({ isFinanced: true, purchasePrice: 20000 }, all), 0);
  assert.equal(purchaseCostInRange({ isFinanced: false, purchasePrice: null }, all), 0);
});

test("the vehicle breakdown profit leaves the price out of a single month", () => {
  const vehicle = { id: "v1", year: 2022, make: "Nissan", model: "Sentra", isFinanced: false, purchasePrice: 1000 } as Vehicle;
  const booking = {
    id: "b1", vehicle_id: "v1", status: "completed", total_price: 300,
    pickup_date: "2026-12-05", return_date: "2026-12-07", created_at: "2026-12-05",
  };
  const detail = (range: typeof month) => getVehicleDetail("v1", [vehicle], [booking], [], [], range)!;
  assert.equal(detail(month).profit, 300);
  assert.equal(detail(month).effectiveCost, 0);
  assert.equal(detail(month).roi, "30.0", "still measured against the price");
  assert.equal(detail(all).profit, -700);
});

test("all time runs from the earliest real record to today", () => {
  const range = allTimeRange(["2026-02-01", "2025-03-09T14:00:00Z", null, undefined, "", "0202-01-01", "2027-01-01"], "2026-12-21");
  assert.deepEqual(range, { from: "2025-03-09", to: "2026-12-21", allTime: true });
  assert.deepEqual(allTimeRange([], "2026-12-21"), { from: "2026-12-21", to: "2026-12-21", allTime: true });
});
