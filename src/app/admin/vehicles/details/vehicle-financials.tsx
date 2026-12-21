"use client";

import { useEffect, useMemo, useState } from "react";
import { ChevronRight, DollarSign, Receipt, TrendingUp, type LucideIcon } from "lucide-react";
import { AdminCard, AdminSection, adminListItemClass } from "@/components/admin/admin-shell";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Sheet, SheetBody, SheetContent, SheetDescription, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import {
  buildVehicleLedger,
  type LedgerLine,
  type LedgerPeriod,
  type VehicleFinanceRecords,
} from "@/lib/finance/vehicle-ledger";
import { adminFetch } from "@/lib/utils/admin-fetch";
import { cn } from "@/lib/utils/cn";
import { formatDate, getLocalYmd } from "@/lib/utils/date-helpers";

type Metric = "revenue" | "expenses" | "profit";

const PERIODS: Array<{ id: LedgerPeriod; label: string }> = [
  { id: "all", label: "All time" },
  { id: "year", label: "This year" },
  { id: "month", label: "This month" },
];

const METRICS: Array<{ id: Metric; label: string; icon: LucideIcon }> = [
  { id: "revenue", label: "Revenue", icon: DollarSign },
  { id: "expenses", label: "Expenses", icon: Receipt },
  { id: "profit", label: "Profit", icon: TrendingUp },
];

const INCOME = "text-[var(--ng-chart-income)]";
const EXPENSE = "text-[var(--ng-chart-expense)]";

const CATEGORY_LABELS: Record<string, string> = {
  booking: "Reservation",
  turo: "Turo",
  turo_trip: "Turo trip",
  financing: "Loan payment",
  purchase: "Purchase",
  tickets: "Ticket",
};

function categoryLabel(category: string): string {
  return CATEGORY_LABELS[category] ?? category.charAt(0).toUpperCase() + category.slice(1);
}

function formatMoney(amount: number): string {
  return amount.toLocaleString("en-US", { style: "currency", currency: "USD" });
}

function lineDetail(line: LedgerLine): string {
  const dates = !line.date
    ? "No date recorded"
    : line.endDate
      ? `${formatDate(line.date)} → ${formatDate(line.endDate)}`
      : formatDate(line.date);
  if (!line.partial) return dates;
  const { days, totalDays, total } = line.partial;
  return `${dates} · ${days} of ${totalDays} days counted, trip total ${formatMoney(total)}`;
}

function LineRow({ line, signed }: { line: LedgerLine; signed: boolean }) {
  const label = categoryLabel(line.category);
  return (
    <li className={cn(adminListItemClass, "flex items-center justify-between gap-3")}>
      <div className="min-w-0">
        <div className="flex flex-wrap items-center gap-2">
          <Badge className={line.category === "turo" ? "bg-teal-100 text-teal-800" : "bg-fill text-ink-muted"}>
            {label}
          </Badge>
          <p className="min-w-0 break-words text-sm font-medium text-ink">{line.title || label}</p>
        </div>
        <p className="mt-1 text-xs text-ink-dim">{lineDetail(line)}</p>
      </div>
      <span
        className={cn(
          "shrink-0 text-sm font-semibold tabular-nums",
          signed ? (line.type === "revenue" ? INCOME : EXPENSE) : "text-ink"
        )}
      >
        {signed ? (line.type === "revenue" ? "+" : "-") : ""}
        {formatMoney(line.amount)}
      </span>
    </li>
  );
}

function TotalRow({ label, amount, className }: { label: string; amount: number; className?: string }) {
  return (
    <div className="flex items-center justify-between gap-3 text-sm">
      <dt className="text-ink-dim">{label}</dt>
      <dd className={cn("font-semibold tabular-nums text-ink", className)}>{formatMoney(amount)}</dd>
    </div>
  );
}

export function VehicleFinancials({ vehicleId, reloadKey }: { vehicleId: string; reloadKey: number }) {
  const [records, setRecords] = useState<VehicleFinanceRecords | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [retry, setRetry] = useState(0);
  const [period, setPeriod] = useState<LedgerPeriod>("all");
  const [metric, setMetric] = useState<Metric>("revenue");
  const [open, setOpen] = useState(false);

  useEffect(() => {
    let active = true;
    (async () => {
      try {
        const res = await adminFetch(`/api/admin/vehicles/${encodeURIComponent(vehicleId)}/finances`);
        const json = await res.json();
        if (!res.ok || !json?.success) throw new Error(json?.message);
        if (!active) return;
        setRecords(json.data);
        setError(null);
      } catch (e) {
        if (active) setError((e instanceof Error && e.message) || "Failed to load financials");
      }
    })();
    return () => {
      active = false;
    };
  }, [vehicleId, reloadKey, retry]);

  const ledger = useMemo(
    () => (records ? buildVehicleLedger(records, period, getLocalYmd(new Date())) : null),
    [records, period]
  );

  const periodLabel = PERIODS.find((p) => p.id === period)?.label ?? "";
  const metricLabel = METRICS.find((m) => m.id === metric)?.label ?? "";
  const lines = !ledger
    ? []
    : metric === "revenue"
      ? ledger.revenueLines
      : metric === "expenses"
        ? ledger.expenseLines
        : [...ledger.revenueLines, ...ledger.expenseLines].sort((a, b) => (b.date ?? "").localeCompare(a.date ?? ""));
  const openTickets = records?.openTickets;

  return (
    <AdminSection
      title="Financials"
      icon={DollarSign}
      actions={
        <div className="flex flex-wrap items-center justify-end gap-2">
          {PERIODS.map((p) => (
            <Button
              key={p.id}
              type="button"
              size="sm"
              variant={period === p.id ? "default" : "outline"}
              aria-pressed={period === p.id}
              onClick={() => setPeriod(p.id)}
            >
              {p.label}
            </Button>
          ))}
        </div>
      }
    >
      {error ? (
        <AdminCard padding="sm">
          <div className="flex flex-wrap items-center justify-between gap-3" role="alert">
            <p className="text-sm text-red-600">{error}</p>
            <Button type="button" size="sm" variant="outline" onClick={() => setRetry((n) => n + 1)}>
              Try again
            </Button>
          </div>
        </AdminCard>
      ) : (
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
          {METRICS.map(({ id, label, icon: Icon }) => {
            const value = ledger?.[id];
            const tone =
              id === "expenses" || (id === "profit" && (value ?? 0) < 0) ? EXPENSE : INCOME;
            return (
              <button
                key={id}
                type="button"
                disabled={!ledger}
                aria-haspopup="dialog"
                onClick={() => {
                  setMetric(id);
                  setOpen(true);
                }}
                className="block h-full rounded-card text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-violet-500 focus-visible:ring-offset-2"
              >
                <AdminCard padding="sm" hover className="admin-card-press h-full">
                  <span className="flex items-center gap-3">
                    <span className="shrink-0 rounded-lg bg-violet-50 p-2.5 text-violet-600">
                      <Icon className="h-5 w-5" aria-hidden />
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="block text-xs text-ink-dim">{label}</span>
                      <span className={cn("block truncate text-xl font-bold tabular-nums sm:text-2xl", ledger ? tone : "text-ink-dim")}>
                        {value === undefined ? "…" : formatMoney(value)}
                      </span>
                    </span>
                    <ChevronRight className="h-4 w-4 shrink-0 text-ink-dim" aria-hidden />
                  </span>
                </AdminCard>
              </button>
            );
          })}
        </div>
      )}

      <Sheet open={open && !!ledger} onOpenChange={setOpen}>
        <SheetContent side="right" tier="staff" className="sm:max-h-none">
          <SheetHeader>
            <SheetTitle>
              {metricLabel}: {formatMoney(ledger?.[metric] ?? 0)}
            </SheetTitle>
            <SheetDescription>
              {periodLabel}, {lines.length} {lines.length === 1 ? "line item" : "line items"}
            </SheetDescription>
          </SheetHeader>
          <SheetBody className="space-y-4">
            {ledger && metric !== "revenue" && lines.length > 0 ? (
              <dl className="space-y-2">
                {metric === "profit" ? <TotalRow label="Revenue" amount={ledger.revenue} className={INCOME} /> : null}
                {ledger.expenseCategories.map((c) => (
                  <TotalRow
                    key={c.category}
                    label={categoryLabel(c.category)}
                    amount={metric === "profit" ? -c.amount : c.amount}
                  />
                ))}
                <div className="border-t border-hairline pt-2">
                  <TotalRow label={metric === "profit" ? "Profit" : "Total expenses"} amount={ledger[metric]} />
                </div>
              </dl>
            ) : null}
            {metric !== "revenue" && openTickets && openTickets.count > 0 ? (
              <p className="text-xs text-ink-dim">
                Not counted: {openTickets.count} unpaid or disputed {openTickets.count === 1 ? "ticket" : "tickets"} (
                {formatMoney(openTickets.amount)}). A ticket counts as an expense once it is marked paid.
              </p>
            ) : null}
            {lines.length > 0 ? (
              <ul className="space-y-2">
                {lines.map((line) => (
                  <LineRow key={line.id} line={line} signed={metric === "profit"} />
                ))}
              </ul>
            ) : (
              <p className="py-6 text-center text-sm text-ink-dim">Nothing recorded for this period.</p>
            )}
          </SheetBody>
        </SheetContent>
      </Sheet>
    </AdminSection>
  );
}
