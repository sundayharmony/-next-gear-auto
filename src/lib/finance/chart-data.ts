/**
 * Pure helpers behind the Finances charts. Kept free of React so they can be tested.
 */

export interface MonthlyMoneyPoint {
  /** YYYY-MM */
  key: string;
  /** Short month label, e.g. "Dec" */
  month: string;
  income: number;
  expenses: number;
  net: number;
  /** True when the selected range ends before this month does (month to date). */
  partial: boolean;
}

/** "$2.5k", "-$1.2k", "$800", "$0" — short enough for a phone axis. */
export function formatAxisCurrency(value: number): string {
  if (!Number.isFinite(value) || value === 0) return "$0";
  const sign = value < 0 ? "-" : "";
  const abs = Math.abs(value);
  if (abs >= 1_000_000) return `${sign}$${trimZero((abs / 1_000_000).toFixed(1))}M`;
  if (abs >= 1_000) return `${sign}$${trimZero((abs / 1_000).toFixed(1))}k`;
  return `${sign}$${Math.round(abs)}`;
}

function trimZero(s: string): string {
  return s.endsWith(".0") ? s.slice(0, -2) : s;
}

/** Whole-dollar currency for tooltips and totals: "$1,234" / "-$56". */
export function formatWholeCurrency(value: number): string {
  const rounded = Math.round(value);
  const sign = rounded < 0 ? "-" : "";
  return `${sign}$${Math.abs(rounded).toLocaleString("en-US")}`;
}

/**
 * Drops months at the start of the range that have no income and no expenses, so a
 * "this year" range doesn't open with empty Jan/Feb columns that read as $0 months.
 * Months with no activity in the middle of the range are kept (they are real zeros).
 */
export function trimLeadingEmptyMonths<T extends { income: number; expenses: number }>(points: T[]): T[] {
  const first = points.findIndex((p) => p.income !== 0 || p.expenses !== 0);
  return first === -1 ? [] : points.slice(first);
}

/** True when `rangeTo` (YYYY-MM-DD) falls before the last day of month `monthKey` (YYYY-MM). */
export function isPartialMonth(monthKey: string, rangeTo: string): boolean {
  if (rangeTo.slice(0, 7) !== monthKey) return false;
  const [y, m] = monthKey.split("-").map(Number);
  const lastDay = new Date(y, m, 0).getDate();
  return Number(rangeTo.slice(8, 10)) < lastDay;
}

export function summarizeMoney(points: { income: number; expenses: number }[]) {
  const income = points.reduce((s, p) => s + p.income, 0);
  const expenses = points.reduce((s, p) => s + p.expenses, 0);
  return { income, expenses, net: income - expenses };
}

export interface DailyRevenueSummary {
  total: number;
  avgPerDay: number;
  daysWithRevenue: number;
  best: { date: string; revenue: number } | null;
}

/** Totals for a run of days. Average is over every day shown, not only days that earned. */
export function summarizeDailyRevenue(days: { date: string; revenue: number }[]): DailyRevenueSummary {
  let total = 0;
  let daysWithRevenue = 0;
  let best: { date: string; revenue: number } | null = null;
  for (const d of days) {
    total += d.revenue;
    if (d.revenue > 0) daysWithRevenue += 1;
    if (d.revenue > 0 && (!best || d.revenue > best.revenue)) best = { date: d.date, revenue: d.revenue };
  }
  return { total, avgPerDay: days.length > 0 ? total / days.length : 0, daysWithRevenue, best };
}

/** "2026-12-05" -> "Dec 5" without timezone drift. */
export function shortDayLabel(ymd: string): string {
  const [y, m, d] = ymd.split("-").map(Number);
  if (!y || !m || !d) return ymd;
  return new Date(y, m - 1, d).toLocaleDateString("en-US", { month: "short", day: "numeric" });
}

/** "2026-12-05" -> "Sat, Dec 5, 2026" without timezone drift. */
export function longDayLabel(ymd: string): string {
  const [y, m, d] = ymd.split("-").map(Number);
  if (!y || !m || !d) return ymd;
  return new Date(y, m - 1, d).toLocaleDateString("en-US", {
    weekday: "short",
    month: "short",
    day: "numeric",
    year: "numeric",
  });
}

/** "2026-12" -> "December 2026" */
export function longMonthLabel(monthKey: string): string {
  const [y, m] = monthKey.split("-").map(Number);
  if (!y || !m) return monthKey;
  return new Date(y, m - 1, 1).toLocaleDateString("en-US", { month: "long", year: "numeric" });
}

/**
 * Round-number axis ticks (steps of 1, 2, 2.5 or 5 × 10^n) that cover [min, max] and
 * always include 0, so axes read "$0 · $100 · $200" instead of "$0 · $85 · $170".
 */
export function niceTicks(min: number, max: number, target = 4): number[] {
  const lo = Math.min(0, min);
  const hi = Math.max(0, max);
  if (hi === lo) return [0];
  const raw = (hi - lo) / Math.max(1, target);
  const mag = Math.pow(10, Math.floor(Math.log10(raw)));
  const step = [1, 2, 2.5, 5, 10].map((m) => m * mag).find((s) => s >= raw) ?? 10 * mag;
  const start = Math.floor(lo / step) * step;
  const end = Math.ceil(hi / step) * step;
  const ticks: number[] = [];
  for (let v = start; v <= end + step / 2; v += step) ticks.push(Math.round(v * 100) / 100);
  return ticks;
}
