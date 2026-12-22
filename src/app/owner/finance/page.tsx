"use client";

import React, { useMemo, useState } from "react";
import { DollarSign, Wallet, TrendingUp, Banknote, Loader2, Download } from "lucide-react";
import {
  AdminPageHeader,
  AdminPageBody,
  AdminStatCard,
  AdminCard,
  AdminSection,
  AdminTableWrap,
  adminListItemClass,
} from "@/components/admin/admin-shell";
import { cn } from "@/lib/utils/cn";
import { Select } from "@/components/ui/select";
import { DatePicker } from "@/components/ui/date-picker";
import { Button } from "@/components/ui/button";
import { useOwnerData } from "@/lib/owner/owner-data-context";
import { computeOwnerFinanceSummary } from "@/lib/owner/owner-metrics";
import { PayoutStatusBadge, OwnerBookingDetailModal } from "@/components/owner/owner-shared";
import { formatCurrency, formatDate } from "@/lib/utils/date-helpers";
import { exportToCSV } from "@/lib/utils/csv-export";
import type { OwnerBooking, OwnerBookingStatus } from "@/lib/types";
import { formatYyyyMmDdLocal } from "@/lib/utils/booking-dates";
import { isRevenueBooking } from "@/lib/owner/finance";
import { onActivateKeys } from "@/lib/utils/activate-keys";

export default function OwnerFinancePage() {
  const { bookings, vehicles, loading } = useOwnerData();
  const summary = useMemo(() => computeOwnerFinanceSummary(bookings, vehicles), [bookings, vehicles]);
  const [vehicleId, setVehicleId] = useState("");
  const [status, setStatus] = useState("");
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [selected, setSelected] = useState<OwnerBooking | null>(null);

  const filtered = useMemo(() => {
    return bookings.filter((b) => {
      if (vehicleId && b.vehicleId !== vehicleId) return false;
      if (status && b.status !== status) return false;
      if (from && b.returnDate < from) return false;
      if (to && b.pickupDate > to) return false;
      return true;
    });
  }, [bookings, vehicleId, status, from, to]);

  const filteredTotals = useMemo(() => {
    return filtered.reduce(
      (acc, b) => {
        if (!isRevenueBooking(b.rawStatus)) return acc;
        acc.gross += b.grossRevenue;
        acc.payout += b.ownerPayout;
        return acc;
      },
      { gross: 0, payout: 0 }
    );
  }, [filtered]);

  const clearFilters = () => {
    setVehicleId("");
    setStatus("");
    setFrom("");
    setTo("");
  };

  const exportCsv = () => {
    const rows = filtered.map((b) => ({
      "Booking ID": b.id,
      Vehicle: b.vehicleName,
      "Pickup Date": b.pickupDate,
      "Return Date": b.returnDate,
      Status: b.status,
      "Gross Revenue": b.grossRevenue.toFixed(2),
      "Processing Fees": b.processingFees.toFixed(2),
      "Other Expenses": b.otherExpenses.toFixed(2),
      "Net Revenue": b.netRevenue.toFixed(2),
      "Owner %": b.ownerPercentage,
      Profit: b.ownerPayout.toFixed(2),
      "Payout Status": b.payoutStatus,
      "Payout Date": b.payoutDate ?? "",
    }));
    const stamp = formatYyyyMmDdLocal(new Date());
    exportToCSV(rows, `owner-revenue-profit-${stamp}`);
  };

  return (
    <>
      <AdminPageHeader title="Revenue & Profit" subtitle="Vehicle revenue after financing. Profit is your share after fees." />
      <AdminPageBody>
        {loading && bookings.length === 0 ? (
          <div className="flex justify-center py-16"><Loader2 className="h-8 w-8 animate-spin text-violet-600" role="status" aria-label="Loading finance" /></div>
        ) : (
          <>
            <div className="grid grid-cols-2 gap-3 lg:grid-cols-5">
              <AdminStatCard label="This Month Revenue" value={formatCurrency(summary.currentMonthRevenue)} icon={DollarSign} />
              <AdminStatCard label="This Month Profit" value={formatCurrency(summary.currentMonthPayout)} icon={Wallet} iconClassName="text-blue-600" iconBgClassName="bg-blue-50" />
              <AdminStatCard label="Lifetime Revenue" value={formatCurrency(summary.lifetimeRevenue)} icon={TrendingUp} iconClassName="text-emerald-600" iconBgClassName="bg-emerald-50" />
              <AdminStatCard label="Lifetime Profit" value={formatCurrency(summary.lifetimePayouts)} icon={Banknote} iconClassName="text-indigo-600" iconBgClassName="bg-indigo-50" />
              <AdminStatCard label="Financing this month" value={formatCurrency(summary.financingThisMonth)} icon={DollarSign} iconClassName="text-amber-600" iconBgClassName="bg-amber-50" />
            </div>

            <AdminSection
              title="Bookings"
              description={`${filtered.length} booking(s) · ${formatCurrency(filteredTotals.payout)} profit`}
              actions={
                <Button variant="secondary" size="sm" onClick={exportCsv} disabled={filtered.length === 0}>
                  <Download className="h-4 w-4" /> Export CSV
                </Button>
              }
            >
              <AdminCard padding="sm">
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
                  <Select label="Vehicle" value={vehicleId} onChange={(e) => setVehicleId(e.target.value)}>
                    <option value="">All vehicles</option>
                    {vehicles.map((v) => (
                      <option key={v.id} value={v.id}>{v.year} {v.make} {v.model}</option>
                    ))}
                  </Select>
                  <Select label="Status" value={status} onChange={(e) => setStatus(e.target.value)}>
                    <option value="">All statuses</option>
                    {(["upcoming", "active", "completed", "cancelled"] as OwnerBookingStatus[]).map((s) => (
                      <option key={s} value={s} className="capitalize">{s}</option>
                    ))}
                  </Select>
                  <DatePicker label="From" value={from} onChange={setFrom} />
                  <DatePicker label="To" value={to} onChange={setTo} />
                </div>
                {(vehicleId || status || from || to) && (
                  <div className="mt-3">
                    <Button variant="ghost" size="sm" onClick={clearFilters}>Clear filters</Button>
                  </div>
                )}
              </AdminCard>

              {/* Mobile: stacked cards (the 9-column table scrolls awkwardly on phones) */}
              <div className="mt-4 space-y-3 sm:hidden">
                {filtered.length === 0 ? (
                  <AdminCard padding="sm">
                    <p className="py-6 text-center text-sm text-ink-dim">No matching bookings.</p>
                  </AdminCard>
                ) : (
                  filtered.map((b) => (
                    <button
                      key={b.id}
                      type="button"
                      onClick={() => setSelected(b)}
                      className={cn(adminListItemClass, "w-full text-left")}
                    >
                      <div className="flex items-start justify-between gap-3">
                        <div className="min-w-0">
                          <p className="truncate font-medium text-ink">{b.vehicleName}</p>
                          <p className="font-mono text-xs text-ink-dim">{b.id}</p>
                        </div>
                        <PayoutStatusBadge status={b.payoutStatus} />
                      </div>
                      <div className="mt-3 grid grid-cols-2 gap-x-4 gap-y-2 text-sm">
                        <div className="flex justify-between border-b border-hairline pb-1">
                          <span className="text-ink-dim">Gross</span>
                          <span className="tabular-nums text-ink">{formatCurrency(b.grossRevenue)}</span>
                        </div>
                        <div className="flex justify-between border-b border-hairline pb-1">
                          <span className="text-ink-dim">Fees/Exp.</span>
                          <span className="tabular-nums text-red-600">{formatCurrency(b.processingFees + b.otherExpenses)}</span>
                        </div>
                        <div className="flex justify-between border-b border-hairline pb-1">
                          <span className="text-ink-dim">Net</span>
                          <span className="tabular-nums text-ink">{formatCurrency(b.netRevenue)}</span>
                        </div>
                        <div className="flex justify-between border-b border-hairline pb-1">
                          <span className="text-ink-dim">Owner %</span>
                          <span className="tabular-nums text-ink">{b.ownerPercentage}%</span>
                        </div>
                        <div className="col-span-2 flex items-center justify-between pt-1">
                          <span className="font-medium text-ink-muted">Profit</span>
                          <span className="text-base font-bold tabular-nums text-violet-700">{formatCurrency(b.ownerPayout)}</span>
                        </div>
                      </div>
                      {b.payoutDate && (
                        <p className="mt-2 text-xs text-ink-dim">Paid {formatDate(b.payoutDate)}</p>
                      )}
                    </button>
                  ))
                )}
              </div>

              <AdminTableWrap className="mt-4 hidden sm:block">
                <table className="w-full text-sm">
                  <thead>
                    <tr className="border-b border-hairline text-left text-xs uppercase tracking-wide text-ink-dim">
                      <th className="px-4 py-3 font-semibold">Booking</th>
                      <th className="px-4 py-3 font-semibold">Vehicle</th>
                      <th className="px-4 py-3 text-right font-semibold">Gross</th>
                      <th className="px-4 py-3 text-right font-semibold">Fees/Exp.</th>
                      <th className="px-4 py-3 text-right font-semibold">Net</th>
                      <th className="px-4 py-3 text-right font-semibold">Owner %</th>
                      <th className="px-4 py-3 text-right font-semibold">Profit</th>
                      <th className="px-4 py-3 font-semibold">Status</th>
                      <th className="px-4 py-3 font-semibold">Date</th>
                    </tr>
                  </thead>
                  <tbody>
                    {filtered.length === 0 ? (
                      <tr><td colSpan={9} className="px-4 py-8 text-center text-ink-dim">No matching bookings.</td></tr>
                    ) : (
                      filtered.map((b) => (
                        <tr
                          key={b.id}
                          onClick={() => setSelected(b)}
                          onKeyDown={onActivateKeys(() => setSelected(b))}
                          tabIndex={0}
                          className="cursor-pointer border-b border-hairline transition-colors hover:bg-violet-50/40 focus-visible:outline-none focus-visible:bg-violet-50"
                        >
                          <td className="px-4 py-3 font-mono text-xs text-ink-dim">{b.id}</td>
                          <td className="px-4 py-3 text-ink">{b.vehicleName}</td>
                          <td className="px-4 py-3 text-right tabular-nums">{formatCurrency(b.grossRevenue)}</td>
                          <td className="px-4 py-3 text-right tabular-nums text-red-600">{formatCurrency(b.processingFees + b.otherExpenses)}</td>
                          <td className="px-4 py-3 text-right tabular-nums">{formatCurrency(b.netRevenue)}</td>
                          <td className="px-4 py-3 text-right tabular-nums">{b.ownerPercentage}%</td>
                          <td className="px-4 py-3 text-right font-semibold tabular-nums text-ink">{formatCurrency(b.ownerPayout)}</td>
                          <td className="px-4 py-3"><PayoutStatusBadge status={b.payoutStatus} /></td>
                          <td className="px-4 py-3 whitespace-nowrap text-ink-dim">{b.payoutDate ? formatDate(b.payoutDate) : "—"}</td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </AdminTableWrap>
            </AdminSection>
          </>
        )}
      </AdminPageBody>

      <OwnerBookingDetailModal booking={selected} onClose={() => setSelected(null)} />
    </>
  );
}
