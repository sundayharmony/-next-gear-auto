import test from "node:test";
import assert from "node:assert/strict";
import {
  formatAxisCurrency,
  formatWholeCurrency,
  trimLeadingEmptyMonths,
  isPartialMonth,
  summarizeMoney,
  summarizeDailyRevenue,
  shortDayLabel,
  niceTicks,
} from "../src/lib/finance/chart-data";

test("axis currency is short and puts the minus before the dollar sign", () => {
  assert.equal(formatAxisCurrency(0), "$0");
  assert.equal(formatAxisCurrency(800), "$800");
  assert.equal(formatAxisCurrency(2500), "$2.5k");
  assert.equal(formatAxisCurrency(5000), "$5k");
  assert.equal(formatAxisCurrency(-2500), "-$2.5k");
  assert.equal(formatAxisCurrency(1_250_000), "$1.3M");
});

test("whole currency rounds and signs correctly", () => {
  assert.equal(formatWholeCurrency(1234.4), "$1,234");
  assert.equal(formatWholeCurrency(-56.6), "-$57");
});

test("leading empty months are dropped, gaps in the middle are kept", () => {
  const pts = [
    { income: 0, expenses: 0 },
    { income: 0, expenses: 0 },
    { income: 100, expenses: 0 },
    { income: 0, expenses: 0 },
    { income: 50, expenses: 20 },
  ];
  assert.equal(trimLeadingEmptyMonths(pts).length, 3);
  assert.deepEqual(trimLeadingEmptyMonths([{ income: 0, expenses: 0 }]), []);
  assert.equal(trimLeadingEmptyMonths([{ income: 0, expenses: 30 }]).length, 1);
});

test("partial month detection", () => {
  assert.equal(isPartialMonth("2026-12", "2026-12-20"), true);
  assert.equal(isPartialMonth("2026-12", "2026-12-31"), false);
  assert.equal(isPartialMonth("2026-11", "2026-12-20"), false);
  assert.equal(isPartialMonth("2026-02", "2026-02-28"), false);
});

test("money summary", () => {
  assert.deepEqual(summarizeMoney([{ income: 500, expenses: 200 }, { income: 100, expenses: 600 }]), {
    income: 600,
    expenses: 800,
    net: -200,
  });
});

test("daily revenue summary averages over every day shown", () => {
  const s = summarizeDailyRevenue([
    { date: "2026-12-01", revenue: 0 },
    { date: "2026-12-02", revenue: 300 },
    { date: "2026-12-03", revenue: 100 },
    { date: "2026-12-04", revenue: 0 },
  ]);
  assert.equal(s.total, 400);
  assert.equal(s.avgPerDay, 100);
  assert.equal(s.daysWithRevenue, 2);
  assert.deepEqual(s.best, { date: "2026-12-02", revenue: 300 });
  assert.equal(summarizeDailyRevenue([]).best, null);
});

test("day labels do not drift a day back in US time zones", () => {
  assert.equal(shortDayLabel("2026-12-01"), "Dec 1");
});

test("nice ticks use round steps and include zero", () => {
  assert.deepEqual(niceTicks(0, 250), [0, 100, 200, 300]);
  assert.deepEqual(niceTicks(-1300, 6700), [-2000, 0, 2000, 4000, 6000, 8000]);
  assert.deepEqual(niceTicks(0, 0), [0]);
});
