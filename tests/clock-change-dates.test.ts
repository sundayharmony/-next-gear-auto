// New York clocks change on 2026-03-08 (23-hour day) and 2026-11-01 (25-hour day).
process.env.TZ = "America/New_York";

import test from "node:test";
import assert from "node:assert/strict";
import { countInclusiveTripDays, forEachProratedTuroDay } from "@/lib/utils/turo-blocked-date";
import { daysBetween } from "@/lib/utils/date-helpers";
import { wholeCalendarDaysBetween } from "@/lib/utils/booking-dates";
import { calculateRentalDays, calculateRentalHours } from "@/lib/utils/price-calculator";

test("the test runs in New York time", () => {
  assert.equal(new Date(2026, 0, 1).getTimezoneOffset(), 300);
  assert.equal(new Date(2026, 6, 1).getTimezoneOffset(), 240);
});

test("a trip over the spring clock change keeps every day", () => {
  assert.equal(countInclusiveTripDays("2026-03-07", "2026-03-09"), 3);
  let total = 0;
  forEachProratedTuroDay({ start_date: "2026-03-07", end_date: "2026-03-09" }, 300, (_d, _m, amount) => {
    total += amount;
  });
  assert.equal(Math.round(total), 300);
});

test("a trip over the autumn clock change gains no extra day", () => {
  assert.equal(daysBetween("2026-10-31", "2026-11-02"), 2);
  assert.equal(wholeCalendarDaysBetween("2026-10-31", "2026-11-02"), 2);
  assert.equal(calculateRentalDays("2026-10-31", "2026-11-02"), 2);
});

test("rental hours follow the clock, so the browser quote matches the server charge", () => {
  assert.equal(calculateRentalHours("2026-10-31", "2026-11-01", "10:00", "10:00"), 24);
  assert.equal(calculateRentalHours("2026-03-07", "2026-03-08", "10:00", "10:00"), 24);
  assert.equal(calculateRentalHours("2026-07-01", "2026-07-02", "10:00", "10:30"), 25);
});
