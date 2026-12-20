"use client";

import React, { useMemo } from "react";
import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { DollarSign } from "lucide-react";
import {
  formatAxisCurrency,
  formatWholeCurrency,
  longDayLabel,
  niceTicks,
  shortDayLabel,
  summarizeDailyRevenue,
} from "@/lib/finance/chart-data";
import {
  CHART_COLORS,
  ChartLegendStat,
  ChartTooltipCard,
  QUIET_AXIS,
  hoveredRow,
  type ChartTooltipRow,
} from "./finances-chart-kit";

export interface DailyRevenuePoint {
  date: string;
  revenue: number;
  /** Optional: expenses dated that day, shown in the tooltip only. */
  expenses?: number;
  bookingCount?: number;
  turoTripCount?: number;
}

/**
 * One bar per day of rental income (bookings + Turo, prorated across each trip's days).
 * Expenses are left out of the plot: they land on single days (loan payments, tickets)
 * and drowned out the income this chart is meant to show. Cash Flow covers them.
 */
export function DailyRevenueChart({
  days,
  heightClass = "h-44 sm:h-52 lg:h-60",
  showStats = true,
}: {
  days: DailyRevenuePoint[];
  heightClass?: string;
  showStats?: boolean;
}) {
  const summary = useMemo(() => summarizeDailyRevenue(days), [days]);
  const ticks = useMemo(() => niceTicks(0, Math.max(0, ...days.map((d) => d.revenue))), [days]);

  if (days.length === 0 || summary.total === 0) {
    return (
      <div className="flex flex-col items-center justify-center py-12 text-ink-dim">
        <DollarSign className="mb-2 h-8 w-8" />
        <p className="text-sm">No rental income in these days</p>
      </div>
    );
  }

  return (
    <div>
      {showStats ? (
        <div className="grid grid-cols-3 gap-3">
          <ChartLegendStat color={CHART_COLORS.income} label="Earned" value={formatWholeCurrency(summary.total)} />
          <ChartLegendStat color={CHART_COLORS.income} label="Avg / day" value={formatWholeCurrency(summary.avgPerDay)} />
          <ChartLegendStat
            color={CHART_COLORS.income}
            label={summary.best ? `Best · ${shortDayLabel(summary.best.date)}` : "Best day"}
            value={summary.best ? formatWholeCurrency(summary.best.revenue) : "$0"}
          />
        </div>
      ) : null}

      <div className={`${showStats ? "mt-4" : ""} ${heightClass}`}>
        <ResponsiveContainer width="100%" height="100%" minWidth={0} minHeight={0}>
          <BarChart data={days} margin={{ top: 8, right: 4, bottom: 0, left: 0 }} barCategoryGap="18%">
            <CartesianGrid vertical={false} stroke={CHART_COLORS.grid} />
            <XAxis
              dataKey="date"
              {...QUIET_AXIS}
              tickFormatter={(d: string) => shortDayLabel(d)}
              interval="preserveStartEnd"
              minTickGap={28}
              tickMargin={8}
            />
            <YAxis {...QUIET_AXIS} width={44} ticks={ticks} domain={[0, ticks[ticks.length - 1]]} tickFormatter={(v: number) => formatAxisCurrency(v)} />
            <Tooltip
              cursor={{ fill: CHART_COLORS.cursor }}
              content={({ active, payload }) => {
                const row = hoveredRow<DailyRevenuePoint>(active, payload);
                if (!row) return null;
                const rows: ChartTooltipRow[] = [
                  { color: CHART_COLORS.income, label: "Income", value: formatWholeCurrency(row.revenue), strong: true },
                ];
                const trips = (row.bookingCount ?? 0) + (row.turoTripCount ?? 0);
                if (row.bookingCount !== undefined || row.turoTripCount !== undefined) {
                  rows.push({ label: "Trips earning", value: String(trips) });
                }
                if (row.expenses) {
                  rows.push({ label: "Expenses dated", value: formatWholeCurrency(row.expenses) });
                }
                return <ChartTooltipCard title={longDayLabel(row.date)} rows={rows} />;
              }}
            />
            <Bar dataKey="revenue" name="Income" fill={CHART_COLORS.income} radius={[3, 3, 0, 0]} maxBarSize={18} />
          </BarChart>
        </ResponsiveContainer>
      </div>
    </div>
  );
}

export default DailyRevenueChart;
