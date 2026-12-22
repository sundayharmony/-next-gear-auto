"use client";

import React, { useEffect, useState, useCallback } from "react";
import Link from "next/link";
import { formatWholeCurrency } from "@/lib/finance/chart-data";
import { isRevenueStatus } from "@/lib/finance/revenue-status";
import { withContractTotals } from "@/lib/utils/recurring-booking";
import { resolveTuroTripRevenue } from "@/lib/utils/turo-blocked-date";
import { Car, DollarSign, Calendar, TrendingUp, Clock, ArrowRight, AlertCircle, Wrench, RefreshCw, CheckCircle2, Sparkles, MapPin, FileText, AlertTriangle, CircleDollarSign } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  AdminPageHeader,
  AdminPageBody,
  AdminCard,
  AdminSection,
  AdminStatCard,
} from "@/components/admin/admin-shell";
import { DashboardSkeleton } from "@/components/admin/skeleton";
import { formatDateShort, formatTime, getLocalYmd } from "@/lib/utils/date-helpers";
import { formatStatusLabel } from "@/lib/utils/status-colors";
import { logger } from "@/lib/utils/logger";
import { cn } from "@/lib/utils/cn";
import {
  type BookingRow, type VehicleRow, type DashboardData, type MaintenanceRow, type TodayHighlightLists,
  formatCurrency, buildHighlights, buildFleetStatus, QUICK_ACTIONS, STATUS_DOT, STATUS_TEXT, HighlightColumn, AttentionChip, FleetStatusCard, fetchJsonData, fetchAllBookings, fetchTuroTrips } from "./_dashboard/dashboard-widgets";

export default function AdminDashboardPage() {
  const [data, setData] = useState<DashboardData | null>(null);
  const [highlights, setHighlights] = useState<TodayHighlightLists | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState(false);
  const [updatedAt, setUpdatedAt] = useState<Date | null>(null);

  const fetchData = useCallback(async (signal?: AbortSignal, opts?: { background?: boolean }) => {
    if (opts?.background) setRefreshing(true);
    else setLoading(true);
    setError(false);
    try {
      const todayStr = getLocalYmd(new Date());

      // Independent requests in parallel — the dashboard used to wait for bookings before asking for maintenance.
      const [rawBookings, turoTrips, maintenanceRows, vehicles] = await Promise.all([
        fetchAllBookings(signal),
        fetchTuroTrips(signal),
        fetchJsonData<MaintenanceRow[]>(
          `/api/admin/maintenance?from=${encodeURIComponent(todayStr)}&to=${encodeURIComponent(todayStr)}`,
          signal
        ),
        fetchJsonData<VehicleRow[]>("/api/admin/vehicles", signal),
      ]);

      const allBookings: BookingRow[] = rawBookings.map((b) => ({
        id: String(b.id),
        customer_name: String(b.customer_name ?? ""),
        vehicleName: String(b.vehicleName ?? ""),
        vehicle_id: String(b.vehicle_id ?? ""),
        pickup_date: String(b.pickup_date ?? ""),
        return_date: String(b.return_date ?? ""),
        pickup_time: b.pickup_time ? String(b.pickup_time) : undefined,
        return_time: b.return_time ? String(b.return_time) : undefined,
        total_price: Number(b.total_price ?? 0),
        deposit: b.deposit !== undefined && b.deposit !== null ? Number(b.deposit) : undefined,
        status: String(b.status ?? ""),
        created_at: String(b.created_at ?? ""),
        admin_notes: b.admin_notes ? String(b.admin_notes) : null,
        is_overdue: b.is_overdue === true,
        is_payment_overdue: b.is_payment_overdue === true,
      }));

      const bookings = allBookings.filter((b) => b.status !== "cancelled");
      const revenueBookings = bookings.filter((b) => isRevenueStatus(b.status));
      const totalRevenue =
        revenueBookings.reduce((sum, b) => sum + (withContractTotals(b).total_price ?? 0), 0) +
        turoTrips.reduce((sum, t) => sum + resolveTuroTripRevenue(t), 0);
      const totalDeposits = revenueBookings.reduce((sum, b) => sum + (b.deposit ?? 0), 0);

      const needsAction = bookings.filter(
        (b) => b.status === "pending" || b.status === "pending_approval" || b.status === "active"
      );
      const recentBookings = [...needsAction]
        .sort((a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime())
        .slice(0, 10);

      setHighlights(buildHighlights(todayStr, allBookings, maintenanceRows));

      setData({
        confirmedBookings: bookings.filter((b) => b.status === "confirmed").length,
        pendingBookings: bookings.filter((b) => b.status === "pending").length,
        awaitingApproval: bookings.filter((b) => b.status === "pending_approval").length,
        activeBookings: bookings.filter((b) => b.status === "active").length,
        overdueReturns: bookings.filter((b) => b.is_overdue).length,
        paymentsDue: bookings.filter((b) => b.is_payment_overdue).length,
        totalRevenue,
        totalDeposits,
        recentBookings,
        fleet: buildFleetStatus(todayStr, vehicles, bookings, turoTrips),
      });
      setUpdatedAt(new Date());
    } catch (err) {
      if (err instanceof DOMException && err.name === "AbortError") return;
      logger.error("Failed to fetch dashboard data:", err);
      setError(true);
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    fetchData(controller.signal);
    return () => controller.abort();
  }, [fetchData]);

  const attentionCount = data ? data.overdueReturns + data.awaitingApproval + data.pendingBookings + data.paymentsDue : 0;

  return (
    <>
      <AdminPageHeader
        title="Dashboard"
        subtitle={
          updatedAt
            ? `Overview of your rental business · updated ${updatedAt.toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit" })}`
            : "Overview of your rental business."
        }
        actions={
          data ? (
            <Button
              variant="outline"
              size="sm"
              className="page-hero-btn-outline"
              onClick={() => fetchData(undefined, { background: true })}
              disabled={refreshing}
              aria-label="Refresh dashboard"
            >
              <RefreshCw className={cn("h-3.5 w-3.5 sm:mr-1.5", refreshing && "animate-spin")} />
              <span className="hidden sm:inline">{refreshing ? "Refreshing…" : "Refresh"}</span>
            </Button>
          ) : undefined
        }
      />

      <AdminPageBody>
        {loading ? (
          <div role="status" aria-label="Loading dashboard">
            <DashboardSkeleton />
          </div>
        ) : error ? (
          <AdminCard className="py-12 text-center">
            <AlertCircle className="mx-auto mb-3 h-10 w-10 text-red-600" aria-hidden />
            <p className="font-medium text-ink">Failed to load dashboard data.</p>
            <p className="mt-1 text-sm text-ink-dim">Check your connection and try again.</p>
            <Button className="mt-4" onClick={() => fetchData()}>Retry</Button>
          </AdminCard>
        ) : data ? (
          <>
            {attentionCount > 0 ? (
              <section aria-label="Needs attention" className="flex flex-wrap items-center gap-2">
                <span className="mr-1 inline-flex items-center gap-1.5 text-sm font-semibold text-ink-muted">
                  <AlertTriangle className="h-4 w-4 text-amber-500" aria-hidden />
                  Needs attention
                </span>
                {data.overdueReturns > 0 && (
                  <AttentionChip href="/admin/bookings?status=active" icon={AlertTriangle} count={data.overdueReturns} label={data.overdueReturns === 1 ? "overdue return" : "overdue returns"} tone="red" />
                )}
                {data.awaitingApproval > 0 && (
                  <AttentionChip href="/admin/bookings?status=pending_approval" icon={Clock} count={data.awaitingApproval} label="awaiting approval" tone="amber" />
                )}
                {data.pendingBookings > 0 && (
                  <AttentionChip href="/admin/bookings?status=pending" icon={Clock} count={data.pendingBookings} label={data.pendingBookings === 1 ? "pending booking" : "pending bookings"} tone="yellow" />
                )}
                {data.paymentsDue > 0 && (
                  <AttentionChip href="/admin/bookings?status=active" icon={CircleDollarSign} count={data.paymentsDue} label={data.paymentsDue === 1 ? "weekly payment due" : "weekly payments due"} tone="amber" />
                )}
              </section>
            ) : null}

            <div className="grid grid-cols-2 gap-2 sm:gap-4 md:grid-cols-3 lg:grid-cols-5">
              {[
                { label: "Active rentals", value: data.activeBookings, icon: Car, color: "text-blue-600", bg: "bg-blue-50", href: "/admin/bookings?status=active" },
                { label: "Confirmed", value: data.confirmedBookings, icon: CheckCircle2, color: "text-green-600", bg: "bg-green-50", href: "/admin/bookings?status=confirmed" },
                { label: "Pending", value: data.pendingBookings, icon: Clock, color: "text-yellow-600", bg: "bg-yellow-50", href: "/admin/bookings?status=pending" },
                { label: "Revenue (all time)", value: formatWholeCurrency(data.totalRevenue ?? 0), icon: DollarSign, color: "text-green-600", bg: "bg-green-50", href: "/admin/finances" },
                { label: "Collected on bookings", value: formatWholeCurrency(data.totalDeposits ?? 0), icon: TrendingUp, color: "text-emerald-600", bg: "bg-emerald-50", href: "/admin/finances" },
              ].map((stat) => (
                <AdminStatCard
                  key={stat.label}
                  label={stat.label}
                  value={stat.value}
                  icon={stat.icon}
                  iconClassName={stat.color}
                  iconBgClassName={stat.bg}
                  href={stat.href}
                />
              ))}
            </div>

            <AdminSection title="Today" icon={Sparkles}>
              <div className="grid grid-cols-1 gap-3 sm:gap-4 md:grid-cols-2 xl:grid-cols-4">
                {highlights && (
                  <>
                    <HighlightColumn
                      title="Upcoming pickups"
                      icon={MapPin}
                      items={highlights.pickups}
                      emptyText="No pickups today or tomorrow."
                      href="/admin/calendar"
                    />
                    <HighlightColumn
                      title="Returns today"
                      icon={Calendar}
                      items={highlights.returns}
                      emptyText="No returns scheduled for today."
                      href="/admin/bookings?status=active"
                    />
                    <HighlightColumn
                      title="Maintenance today"
                      icon={Wrench}
                      items={highlights.maintenance}
                      emptyText="No maintenance scheduled for today."
                      href="/admin/maintenance"
                    />
                  </>
                )}
                {data.fleet ? <FleetStatusCard fleet={data.fleet} /> : null}
              </div>
            </AdminSection>

            <nav aria-label="Quick links" className="-mx-1 flex gap-2 overflow-x-auto px-1 pb-1 scrollbar-hide sm:flex-wrap sm:overflow-visible">
              {QUICK_ACTIONS.map((item) => (
                <Link
                  key={item.href}
                  href={item.href}
                  className="inline-flex shrink-0 items-center gap-1.5 rounded-full surface px-3 py-1.5 text-xs font-medium text-ink-muted transition-colors hover:border-violet-200 hover:bg-violet-50 hover:text-violet-800 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-violet-500"
                >
                  <item.icon className="h-3.5 w-3.5" aria-hidden />
                  {item.label}
                </Link>
              ))}
            </nav>

            <AdminSection
              title="Needs action"
              compactOnMobile
              description="Pending, awaiting-approval and active rentals — newest first"
              actions={
                <Button asChild variant="outline" size="sm" className="gap-1 text-violet-700 border-violet-200 hover:bg-violet-50 hover:border-violet-300 max-lg:h-8 max-lg:px-2.5 max-lg:text-xs">
                  <Link href="/admin/bookings">
                    View all <ArrowRight className="h-3.5 w-3.5" />
                  </Link>
                </Button>
              }
            >
              {data.recentBookings.length === 0 ? (
                <AdminCard className="py-12 text-center">
                  <CheckCircle2 className="mx-auto mb-3 h-10 w-10 text-green-400" aria-hidden />
                  <p className="font-medium text-ink-muted">All caught up</p>
                  <p className="mt-1 text-sm text-ink-dim">When new bookings need action or vehicles are out, they will appear here.</p>
                </AdminCard>
              ) : (
                <AdminCard padding="none" className="divide-y divide-hairline overflow-hidden">
                  {data.recentBookings.map((booking) => (
                    <Link
                      key={booking.id}
                      href={`/admin/bookings?booking=${booking.id}`}
                      className="group flex items-center gap-3 px-4 py-3 transition-colors hover:bg-fill-subtle focus-visible:bg-violet-50 focus-visible:outline-none sm:px-5"
                    >
                      <span
                        className={cn(
                          "h-2.5 w-2.5 shrink-0 rounded-full",
                          STATUS_DOT[booking.status] || "bg-gray-300",
                          booking.status === "active" && "animate-pulse"
                        )}
                        aria-hidden
                      />
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
                          <span className="truncate text-sm font-semibold text-ink group-hover:text-violet-700">
                            {booking.customer_name || "Unknown customer"}
                          </span>
                          <span className={cn("text-[11px] font-semibold uppercase tracking-wide", STATUS_TEXT[booking.status] || "text-ink-dim")}>
                            {formatStatusLabel(booking.status)}
                          </span>
                          {booking.is_overdue ? (
                            <span className="rounded-full bg-red-100 px-1.5 py-0.5 text-[10px] font-semibold text-red-700">Overdue</span>
                          ) : null}
                        </div>
                        <p className="mt-0.5 truncate text-xs text-ink-dim">
                          {booking.vehicleName || "—"} · {formatDateShort(booking.pickup_date)}
                          {booking.pickup_time ? ` ${formatTime(booking.pickup_time)}` : ""} → {formatDateShort(booking.return_date)}
                          {booking.return_time ? ` ${formatTime(booking.return_time)}` : ""}
                        </p>
                      </div>
                      <span className="shrink-0 text-sm font-bold tabular-nums text-ink">
                        {formatCurrency(booking.total_price ?? 0)}
                      </span>
                      <ArrowRight className="hidden h-4 w-4 shrink-0 text-gray-300 transition-colors group-hover:text-violet-500 sm:block" aria-hidden />
                    </Link>
                  ))}
                </AdminCard>
              )}
            </AdminSection>

            <AdminCard padding="sm" className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
              <div className="flex min-w-0 items-start gap-3">
                <span className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-violet-50 text-violet-600">
                  <FileText className="h-4 w-4" aria-hidden />
                </span>
                <div className="min-w-0">
                  <p className="text-sm font-semibold text-ink">Week-to-week contracts</p>
                  <p className="text-xs text-ink-dim">
                    Open a booking and mark it as Recurring Long-Term to generate the week-to-week contract from that booking.
                  </p>
                </div>
              </div>
              <Button asChild variant="outline" size="sm" className="shrink-0">
                <Link href="/admin/bookings">Go to bookings</Link>
              </Button>
            </AdminCard>
          </>
        ) : null}
      </AdminPageBody>
    </>
  );
}
