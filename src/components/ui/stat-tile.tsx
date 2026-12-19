import * as React from "react";
import type { LucideIcon } from "lucide-react";
import { cn } from "@/lib/utils/cn";
import { IconWell } from "./icon-well";

interface StatTileProps {
  label: React.ReactNode;
  value: React.ReactNode;
  icon?: LucideIcon;
  /** Small line under the value: a trend, a date range, a count. */
  hint?: React.ReactNode;
  className?: string;
}

/** One number with its label, on an inset glass well. Use in dashboard rows. */
export function StatTile({ label, value, icon, hint, className }: StatTileProps) {
  return (
    <div className={cn("surface rounded-card p-4 sm:p-5", className)}>
      <div className="flex items-start justify-between gap-3">
        <p className="text-[13px] font-medium text-ink-dim">{label}</p>
        {icon ? <IconWell icon={icon} size="sm" /> : null}
      </div>
      <p className="mt-2 text-2xl font-semibold tracking-[-0.03em] text-ink tabular-nums sm:text-[1.75rem]">{value}</p>
      {hint ? <p className="mt-1 text-xs text-ink-dim">{hint}</p> : null}
    </div>
  );
}
