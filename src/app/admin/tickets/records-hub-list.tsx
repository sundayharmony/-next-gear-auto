"use client";

import type { ReactNode } from "react";
import { Card, CardContent } from "@/components/ui/card";
import { cn } from "@/lib/utils/cn";

export function RecordsHubHeroStats({
  stats,
}: {
  stats: { value: ReactNode; label: string; valueClassName?: string }[];
}) {
  return (
    <div className="mt-3 grid grid-cols-2 gap-2 sm:mt-4 sm:gap-3 md:grid-cols-4">
      {stats.map((stat) => (
        <div key={stat.label} className="rounded-lg bg-white/10 p-2.5 sm:p-3">
          <p className={cn("text-lg font-bold tabular-nums sm:text-2xl", stat.valueClassName)}>{stat.value}</p>
          <p className="text-xs page-hero-subtitle">{stat.label}</p>
        </div>
      ))}
    </div>
  );
}

export function RecordsHubChip({
  active,
  onClick,
  children,
}: {
  active: boolean;
  onClick: () => void;
  children: ReactNode;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={cn(
        "px-3 py-1.5 text-xs rounded-md transition-colors capitalize",
        active ? "bg-white text-ink font-medium shadow-sm" : "text-ink-dim hover:text-ink-muted",
      )}
    >
      {children}
    </button>
  );
}

export function RecordsHubChipGroup({ children }: { children: ReactNode }) {
  return <div className="flex flex-wrap gap-1 bg-fill rounded-lg p-1">{children}</div>;
}

/** Same tappable row used on Tickets, Invoices, and Incident reports. */
export function RecordsHubRecordRow({
  onClick,
  icon,
  iconClassName,
  title,
  badges,
  meta,
  trailing,
}: {
  onClick: () => void;
  icon: ReactNode;
  iconClassName: string;
  title: ReactNode;
  badges?: ReactNode;
  meta?: ReactNode;
  trailing?: ReactNode;
}) {
  return (
    <Card
      className="cursor-pointer hover:shadow-md hover:border-violet-200 transition-all focus-visible:ring-2 focus-visible:ring-violet-500 focus-visible:ring-offset-2 outline-none"
      onClick={onClick}
      tabIndex={0}
      onKeyDown={(e) => {
        if (e.key === "Enter" || e.key === " ") {
          e.preventDefault();
          onClick();
        }
      }}
    >
      <CardContent className="px-4 py-4 sm:px-6">
        <div className="flex items-center gap-4">
          <div className={cn("w-10 h-10 rounded-lg flex items-center justify-center shrink-0", iconClassName)}>
            {icon}
          </div>
          <div className="flex-1 min-w-0">
            <div className="flex items-center gap-2 flex-wrap">
              <span className="font-semibold text-ink">{title}</span>
              {badges}
            </div>
            {meta ? <div className="flex items-center gap-3 mt-1 text-xs text-ink-dim flex-wrap">{meta}</div> : null}
          </div>
          {trailing ? <div className="text-right shrink-0">{trailing}</div> : null}
        </div>
      </CardContent>
    </Card>
  );
}
