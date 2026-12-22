export interface FinanceDateRange {
  from: string;
  to: string;
  /** Set by the "All time" button, never by picking dates. */
  allTime?: boolean;
}

/**
 * Price of a vehicle bought outright. It has no date, so it only counts in the all-time view,
 * as on the vehicle page. Financed vehicles count their loan payments instead.
 */
export function purchaseCostInRange(
  vehicle: { isFinanced?: boolean | null; purchasePrice?: number | null },
  range: FinanceDateRange
): number {
  if (!range.allTime || vehicle.isFinanced) return 0;
  return vehicle.purchasePrice ?? 0;
}

/** Range from the earliest record to today. Dates before 2000 are typos and would flood the charts. */
export function allTimeRange(dates: Array<string | null | undefined>, today: string): FinanceDateRange {
  let from = today;
  for (const date of dates) {
    const day = (date ?? "").slice(0, 10);
    if (/^\d{4}-\d{2}-\d{2}$/.test(day) && day >= "2000-01-01" && day < from) from = day;
  }
  return { from, to: today, allTime: true };
}
