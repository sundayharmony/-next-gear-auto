"use client";

import React, { useMemo } from "react";
import {
  Bar,
  CartesianGrid,
  Cell,
  ComposedChart,
  Line,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { BarChart3 } from "lucide-react";
import {
  formatAxisCurrency,
  formatWholeCurrency,
  longMonthLabel,
  niceTicks,
  summarizeMoney,
  trimLeadingEmptyMonths,
  type MonthlyMoneyPoint,
} from "@/lib/finance/chart-data";
import {
  CHART_COLORS,
  ChartLegendStat,
  ChartTooltipCard,
  QUIET_AXIS,
  hoveredRow,
} from "./finances-chart-kit";

/**
 * Monthly income vs. expenses with the net result as a line, on one dollar axis.
 * Months before the first activity are trimmed; a month-to-date month is drawn lighter.
 */
export function CashFlowChart({ data }: { data: MonthlyMoneyPoint[] }) {
  const points = useMemo(() => trimLeadingEmptyMonths(data), [data]);
  const totals = useMemo(() => summarizeMoney(points), [points]);
  const partial = points.find((p) => p.partial);
  const ticks = useMemo(
    () =>
      niceTicks(
        Math.min(0, ...points.map((p) => p.net)),
        Math.max(0, ...points.map((p) => Math.max(p.income, p.expenses, p.net)))
      ),
    [points]
  );

  if (points.length === 0) {
    return (
      <div className="flex flex-col items-center justify-center py-12 text-ink-dim">
        <BarChart3 className="mb-2 h-8 w-8" />
        <p className="text-sm">No income or expenses in the selected date range</p>
      </div>
    );
  }

  return (
    <div>
      <div className="grid grid-cols-3 gap-3">
        <ChartLegendStat color={CHART_COLORS.income} label="Income" value={formatWholeCurrency(totals.income)} />
        <ChartLegendStat color={CHART_COLORS.expense} label="Expenses" value={formatWholeCurrency(totals.expenses)} />
        <ChartLegendStat color={CHART_COLORS.net} label="Net" shape="line" value={formatWholeCurrency(totals.net)} />
      </div>

      <div className="mt-4 h-56 sm:h-64 lg:h-72">
        <ResponsiveContainer width="100%" height="100%" minWidth={0} minHeight={0}>
          <ComposedChart
            data={points}
            margin={{ top: 8, right: 4, bottom: 0, left: 0 }}
            barGap={2}
            barCategoryGap="22%"
          >
            <CartesianGrid vertical={false} stroke={CHART_COLORS.grid} />
            <XAxis dataKey="month" {...QUIET_AXIS} interval="preserveStartEnd" minTickGap={4} tickMargin={8} />
            <YAxis
              {...QUIET_AXIS}
              width={44}
              ticks={ticks}
              domain={[ticks[0], ticks[ticks.length - 1]]}
              tickFormatter={(v: number) => formatAxisCurrency(v)}
            />
            <ReferenceLine y={0} stroke={CHART_COLORS.zero} />
            <Tooltip
              cursor={{ fill: CHART_COLORS.cursor }}
              content={({ active, payload }) => {
                const row = hoveredRow<MonthlyMoneyPoint>(active, payload);
                if (!row) return null;
                return (
                  <ChartTooltipCard
                    title={longMonthLabel(row.key)}
                    note={row.partial ? "Month to date" : undefined}
                    rows={[
                      { color: CHART_COLORS.income, label: "Income", value: formatWholeCurrency(row.income) },
                      { color: CHART_COLORS.expense, label: "Expenses", value: formatWholeCurrency(row.expenses) },
                      { color: CHART_COLORS.net, label: "Net", value: formatWholeCurrency(row.net), strong: true },
                    ]}
                  />
                );
              }}
            />
            <Bar dataKey="income" name="Income" fill={CHART_COLORS.income} radius={[4, 4, 0, 0]} maxBarSize={16}>
              {points.map((p) => (
                <Cell key={p.key} fillOpacity={p.partial ? 0.45 : 1} />
              ))}
            </Bar>
            <Bar dataKey="expenses" name="Expenses" fill={CHART_COLORS.expense} radius={[4, 4, 0, 0]} maxBarSize={16}>
              {points.map((p) => (
                <Cell key={p.key} fillOpacity={p.partial ? 0.45 : 1} />
              ))}
            </Bar>
            <Line
              type="linear"
              dataKey="net"
              name="Net"
              stroke={CHART_COLORS.net}
              strokeWidth={2}
              dot={{ r: 3.5, strokeWidth: 1.5, stroke: CHART_COLORS.surface, fill: CHART_COLORS.net }}
              activeDot={{ r: 5, strokeWidth: 2, stroke: CHART_COLORS.surface, fill: CHART_COLORS.net }}
              isAnimationActive={false}
            />
          </ComposedChart>
        </ResponsiveContainer>
      </div>

      {partial ? (
        <p className="mt-2 text-xs text-ink-dim">{longMonthLabel(partial.key)} is month to date, so it is drawn lighter.</p>
      ) : null}
    </div>
  );
}

export default CashFlowChart;
