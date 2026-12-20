"use client";

import React from "react";
import { cn } from "@/lib/utils/cn";

/**
 * Shared look for every Finances chart. Colours come from design tokens (tokens.css),
 * so light and dark staff themes each get their own validated steps.
 */
export const CHART_COLORS = {
  income: "var(--ng-chart-income)",
  expense: "var(--ng-chart-expense)",
  net: "var(--ng-chart-net)",
  grid: "var(--ng-chart-grid)",
  cursor: "var(--ng-chart-cursor)",
  axisText: "var(--ng-ink-dim)",
  zero: "var(--ng-hairline-strong)",
  surface: "var(--ng-glass-thick)",
} as const;

export const AXIS_TICK = { fontSize: 11, fill: CHART_COLORS.axisText } as const;

/** Props spread onto XAxis / YAxis: no axis lines or tick marks, quiet labels. */
export const QUIET_AXIS = {
  axisLine: false,
  tickLine: false,
  tick: AXIS_TICK,
} as const;

/** Swatch + label + value. Doubles as the legend so identity never relies on colour alone. */
export function ChartLegendStat({
  color,
  label,
  value,
  shape = "square",
  emphasis = false,
}: {
  color: string;
  label: string;
  value: string;
  shape?: "square" | "line";
  emphasis?: boolean;
}) {
  return (
    <div className="min-w-0">
      <div className="flex items-center gap-1.5 text-xs text-ink-dim">
        {shape === "line" ? (
          <span aria-hidden className="h-0.5 w-3 rounded-full" style={{ backgroundColor: color }} />
        ) : (
          <span aria-hidden className="h-2.5 w-2.5 rounded-[3px]" style={{ backgroundColor: color }} />
        )}
        <span className="truncate">{label}</span>
      </div>
      <p className={cn("mt-0.5 tabular-nums text-ink", emphasis ? "text-lg font-semibold" : "text-base font-semibold")}>
        {value}
      </p>
    </div>
  );
}

export interface ChartTooltipRow {
  color?: string;
  label: string;
  value: string;
  strong?: boolean;
}

/** Frosted glass tooltip body. Pass rows already formatted. */
export function ChartTooltipCard({
  title,
  note,
  rows,
}: {
  title: string;
  note?: string;
  rows: ChartTooltipRow[];
}) {
  return (
    <div className="glass-thick min-w-[11rem] rounded-control px-3 py-2.5 text-xs shadow-lg">
      <p className="font-semibold text-ink">{title}</p>
      {note ? <p className="mt-0.5 text-[11px] text-ink-dim">{note}</p> : null}
      <div className="mt-2 space-y-1">
        {rows.map((r) => (
          <div key={r.label} className="flex items-center justify-between gap-4">
            <span className="flex items-center gap-1.5 text-ink-muted">
              {r.color ? (
                <span aria-hidden className="h-2 w-2 rounded-[2px]" style={{ backgroundColor: r.color }} />
              ) : null}
              {r.label}
            </span>
            <span className={cn("tabular-nums text-ink", r.strong ? "font-semibold" : "font-medium")}>{r.value}</span>
          </div>
        ))}
      </div>
    </div>
  );
}

/** Reads the hovered data row out of a recharts tooltip payload. */
export function hoveredRow<T>(active: boolean | undefined, payload: unknown): T | null {
  if (!active || !Array.isArray(payload) || payload.length === 0) return null;
  const first = payload[0] as { payload?: T } | undefined;
  return first?.payload ?? null;
}
