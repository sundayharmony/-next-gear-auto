"use client";

import React, { useEffect, useState, useCallback } from "react";
import Link from "next/link";
import { adminFetch } from "@/lib/utils/admin-fetch";
import type { LucideIcon } from "lucide-react";
import {
  Car, DollarSign, Calendar, CalendarDays, Users, TrendingUp, Clock,
  ArrowRight, Tag, Star, BarChart3, AlertCircle, ClipboardList, Wrench,
  RefreshCw, CheckCircle2, Settings, Sparkles, MapPin, FileText, AlertTriangle,
  CircleDollarSign, ShieldBan, ScanLine,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  AdminPageHeader,
  AdminPageBody,
  AdminCard,
  AdminSection,
  AdminStatCard,
} from "@/components/admin/admin-shell";
import { DashboardSkeleton } from "@/components/admin/skeleton";
import { addDaysToYmd, formatDateShort, formatTime, getLocalYmd } from "@/lib/utils/date-helpers";
import { formatStatusLabel } from "@/lib/utils/status-colors";
import { logger } from "@/lib/utils/logger";
import { cn } from "@/lib/utils/cn";

interface BookingRow {
  id: string;
  customer_name: string;
  vehicleName: string;
  vehicle_id: string;
  pickup_date: string;
  return_date: string;
  pickup_time?: string;
  return_time?: string;
  total_price: number;
  deposit?: number;
  status: string;
  created_at: string;
  is_overdue: boolean;
  is_payment_overdue: boolean;
}

interface VehicleRow {
  id: string;
  maintenanceStatus?: string;
  isAvailable?: boolean;
}

interface FleetStatus {
  total: number;
  onRent: number;
  available: number;
  service: number;
}

interface DashboardData {
  confirmedBookings: number;
  pendingBookings: number;
  awaitingApproval: number;
  activeBookings: number;
  overdueReturns: number;
  paymentsDue: number;
  totalRevenue: number;
  totalDeposits: number;
  recentBookings: BookingRow[];
  fleet: FleetStatus | null;
}

interface MaintenanceRow {
  id: string;
  title: string;
  vehicleName: string;
  scheduledDate: string;
}

type HighlightItem = { key: string; label: string; sub: string; href: string; sortKey?: string };

interface TodayHighlightLists {
  pickups: HighlightItem[];
  returns: HighlightItem[];
  maintenance: HighlightItem[];
}

function formatCurrency(amount: number): string {
  return amount.toLocaleString("en-US", { style: "currency", currency: "USD", minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

async function fetchJsonData<T>(path: string, signal?: AbortSignal): Promise<T | null> {
  try {
    const res = await adminFetch(path, { signal });
    if (!res.ok) return null;
    const json = await res.json();
    if (!json.success) return null;
    return json.data as T;
  } catch {
    return null;
  }
}

/** Calendar day from DB date or ISO datetime (YYYY-MM-DD). */
function bookingCalendarDay(value: string | null | undefined): string {
  if (!value) return "";
  const s = String(value).trim();
  if (s.length >= 10 && /^\d{4}-\d{2}-\d{2}/.test(s)) return s.slice(0, 10);
  return s;
}

const UPCOMING_STATUSES = new Set(["pending", "pending_approval", "confirmed", "active"]);

function buildHighlights(
  todayStr: string,
  bookings: BookingRow[],
  maintenance: MaintenanceRow[] | null
): TodayHighlightLists {
  const pickups: HighlightItem[] = [];
  const returns: HighlightItem[] = [];
  const seen = new Set<string>();
  const tomorrowStr = addDaysToYmd(todayStr, 1);

  function addPickup(b: BookingRow, dayLabel: "Today" | "Tomorrow") {
    const key = `b-pu-${b.id}`;
    if (seen.has(key)) return;
    seen.add(key);
    const vehicle = b.vehicleName || "Vehicle";
    const timeSuffix = b.pickup_time ? ` · ${formatTime(b.pickup_time)}` : "";
    pickups.push({
      key,
      label: b.customer_name || "Customer",
      sub: `${dayLabel} · ${vehicle}${timeSuffix}`,
      href: `/admin/bookings?booking=${b.id}`,
      sortKey: `${dayLabel === "Today" ? 0 : 1}-${b.pickup_time || "99:99"}`,
    });
  }

  // Only website reservations — not blocked_dates / Turo calendar rows (those can disagree with rental pickup/return dates).
  for (const b of bookings) {
    if (b.status === "cancelled") continue;

    const pickupDay = bookingCalendarDay(b.pickup_date);
    const returnDay = bookingCalendarDay(b.return_date);

    if (pickupDay === todayStr && UPCOMING_STATUSES.has(b.status)) {
      addPickup(b, "Today");
    } else if (pickupDay === tomorrowStr && UPCOMING_STATUSES.has(b.status)) {
      addPickup(b, "Tomorrow");
    }

    // Returns today: any non-cancelled trip whose return day is today
    if (returnDay === todayStr) {
      const key = `b-rt-${b.id}`;
      if (!seen.has(key)) {
        seen.add(key);
        const timeSuffix = b.return_time ? ` · ${formatTime(b.return_time)}` : "";
        returns.push({
          key,
          label: b.customer_name || "Customer",
          sub: `${b.vehicleName || "Vehicle"}${timeSuffix}`,
          href: `/admin/bookings?booking=${b.id}`,
        });
      }
    }
  }

  // Today first, then tomorrow; within a day, earliest time first.
  pickups.sort((a, b) => (a.sortKey ?? "").localeCompare(b.sortKey ?? ""));

  const maintList: HighlightItem[] = (maintenance || []).map((m) => ({
    key: `m-${m.id}`,
    label: m.title || "Maintenance",
    sub: m.vehicleName || "Vehicle",
    href: "/admin/maintenance",
  }));

  return { pickups, returns, maintenance: maintList };
}

function buildFleetStatus(todayStr: string, vehicles: VehicleRow[] | null, bookings: BookingRow[]): FleetStatus | null {
  if (!vehicles || vehicles.length === 0) return null;
  const onRentIds = new Set(
    bookings
      .filter((b) => {
        if (b.status !== "active" || !b.vehicle_id) return false;
        const start = bookingCalendarDay(b.pickup_date);
        return start <= todayStr;
      })
      .map((b) => b.vehicle_id)
  );
  let onRent = 0;
  let service = 0;
  let available = 0;
  for (const v of vehicles) {
    if (onRentIds.has(v.id)) onRent++;
    else if (v.maintenanceStatus && v.maintenanceStatus !== "good") service++;
    else available++;
  }
  return { total: vehicles.length, onRent, available, service };
}

const QUICK_ACTIONS = [
  { label: "Bookings", href: "/admin/bookings", icon: ClipboardList },
  { label: "Calendar", href: "/admin/calendar", icon: CalendarDays },
  { label: "Block dates", href: "/admin/blocked-dates", icon: ShieldBan },
  { label: "Vehicles", href: "/admin/vehicles", icon: Car },
  { label: "Customers", href: "/admin/customers", icon: Users },
  { label: "ID scan", href: "/admin/id-scan", icon: ScanLine },
  { label: "Maintenance", href: "/admin/maintenance", icon: Wrench },
  { label: "Finances", href: "/admin/finances", icon: BarChart3 },
  { label: "Promo codes", href: "/admin/promo-codes", icon: Tag },
  { label: "Reviews", href: "/admin/reviews", icon: Star },
  { label: "Managers", href: "/admin/managers", icon: Settings },
] as const;

const STATUS_DOT: Record<string, string> = {
  pending_approval: "bg-amber-400",
  pending: "bg-yellow-400",
  confirmed: "bg-green-500",
  active: "bg-blue-500",
  completed: "bg-gray-300",
  cancelled: "bg-red-400",
  "no-show": "bg-orange-400",
};

const STATUS_TEXT: Record<string, string> = {
  pending_approval: "text-amber-700",
  pending: "text-yellow-700",
  confirmed: "text-green-700",
  active: "text-blue-700",
};

function HighlightColumn({
  title,
  icon: Icon,
  items,
  emptyText,
  href,
}: {
  title: string;
  icon: LucideIcon;
  items: HighlightItem[];
  emptyText: string;
  href: string;
}) {
  return (
    <AdminCard padding="sm" className="h-full">
      <div className="mb-2 flex items-center justify-between gap-2">
        <Link
          href={href}
          className="flex min-w-0 items-center gap-2 rounded-md text-sm font-semibold text-gray-900 transition-colors hover:text-purple-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-purple-500"
        >
          <Icon className="h-4 w-4 shrink-0 text-purple-600" aria-hidden />
          <span className="truncate">{title}</span>
        </Link>
        <span
          className={cn(
            "inline-flex h-6 min-w-6 items-center justify-center rounded-full px-2 text-xs font-semibold tabular-nums",
            items.length ? "bg-purple-100 text-purple-700" : "bg-gray-100 text-gray-400"
          )}
        >
          {items.length}
        </span>
      </div>
      {items.length === 0 ? (
        <p className="px-1 py-2 text-xs text-gray-500">{emptyText}</p>
      ) : (
        <ul className="space-y-1">
          {items.slice(0, 6).map((item) => (
            <li key={item.key}>
              <Link
                href={item.href}
                className="block rounded-lg px-2 py-1.5 -mx-1 transition-colors hover:bg-purple-50/60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-purple-500"
              >
                <p className="truncate text-sm font-medium text-gray-900">{item.label}</p>
                <p className="truncate text-xs text-gray-500">{item.sub}</p>
              </Link>
            </li>
          ))}
          {items.length > 6 ? (
            <li>
              <Link href={href} className="block px-1 pt-1 text-xs font-medium text-purple-700 hover:underline">
                +{items.length - 6} more
              </Link>
            </li>
          ) : null}
        </ul>
      )}
    </AdminCard>
  );
}

function AttentionChip({
  href,
  icon: Icon,
  count,
  label,
  tone,
}: {
  href: string;
  icon: LucideIcon;
  count: number;
  label: string;
  tone: "red" | "amber" | "yellow";
}) {
  const tones = {
    red: "border-red-200 bg-red-50 text-red-700 hover:bg-red-100",
    amber: "border-amber-200 bg-amber-50 text-amber-800 hover:bg-amber-100",
    yellow: "border-yellow-200 bg-yellow-50 text-yellow-700 hover:bg-yellow-100",
  } as const;
  return (
    <Link
      href={href}
      className={cn(
        "inline-flex items-center gap-2 rounded-full border px-3 py-1.5 text-sm font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-purple-500",
        tones[tone]
      )}
    >
      <Icon className="h-4 w-4 shrink-0" aria-hidden />
      <span className="tabular-nums font-semibold">{count}</span>
      {label}
      <ArrowRight className="h-3.5 w-3.5 opacity-60" aria-hidden />
    </Link>
  );
}

function FleetStatusCard({ fleet }: { fleet: FleetStatus }) {
  const segments = [
    { key: "onRent", label: "On rent", value: fleet.onRent, bar: "bg-blue-500", dot: "bg-blue-500" },
    { key: "available", label: "Available", value: fleet.available, bar: "bg-emerald-500", dot: "bg-emerald-500" },
    { key: "service", label: "In service", value: fleet.service, bar: "bg-amber-400", dot: "bg-amber-400" },
  ];
  const utilization = fleet.total ? Math.round((fleet.onRent / fleet.total) * 100) : 0;
  return (
    <AdminCard padding="sm" className="h-full">
      <div className="mb-3 flex items-center justify-between gap-2">
        <Link
          href="/admin/vehicles"
          className="flex items-center gap-2 rounded-md text-sm font-semibold text-gray-900 hover:text-purple-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-purple-500"
        >
          <Car className="h-4 w-4 text-purple-600" aria-hidden />
          Fleet status
        </Link>
        <span className="text-xs text-gray-500">
          <span className="font-semibold text-gray-900 tabular-nums">{utilization}%</span> on rent today
        </span>
      </div>
      <div
        className="flex h-2.5 w-full overflow-hidden rounded-full bg-gray-100"
        role="img"
        aria-label={`${fleet.onRent} on rent, ${fleet.available} available, ${fleet.service} needing service, of ${fleet.total} vehicles`}
      >
        {segments.map((s) =>
          s.value > 0 ? (
            <div key={s.key} className={cn("h-full", s.bar)} style={{ width: `${(s.value / fleet.total) * 100}%` }} />
          ) : null
        )}
      </div>
      <dl className="mt-3 grid grid-cols-3 gap-2">
        {segments.map((s) => (
          <div key={s.key} className="min-w-0">
            <dt className="flex items-center gap-1.5 truncate text-[11px] text-gray-500">
              <span className={cn("h-2 w-2 shrink-0 rounded-full", s.dot)} aria-hidden />
              {s.label}
            </dt>
            <dd className="text-lg font-bold tabular-nums text-gray-900">{s.value}</dd>
          </div>
        ))}
      </dl>
    </AdminCard>
  );
}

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
      const [bookingsRes, maintenanceRows, vehicles] = await Promise.all([
        adminFetch("/api/bookings", { signal }),
        fetchJsonData<MaintenanceRow[]>(
          `/api/admin/maintenance?from=${encodeURIComponent(todayStr)}&to=${encodeURIComponent(todayStr)}`,
          signal
        ),
        fetchJsonData<VehicleRow[]>("/api/admin/vehicles", signal),
      ]);
      if (!bookingsRes.ok) throw new Error(`HTTP ${bookingsRes.status}`);
      const result = await bookingsRes.json();
      if (!result.success) {
        setError(true);
        return;
      }

      const allBookings: BookingRow[] = (result.data || []).map((b: Record<string, unknown>) => ({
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
        is_overdue: b.is_overdue === true,
        is_payment_overdue: b.is_payment_overdue === true,
      }));

      const bookings = allBookings.filter((b) => b.status !== "cancelled");
      const revenueBookings = bookings.filter((b) => ["confirmed", "active", "completed"].includes(b.status));
      const totalRevenue = revenueBookings.reduce((sum, b) => sum + (b.total_price ?? 0), 0);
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
        fleet: buildFleetStatus(todayStr, vehicles, bookings),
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
            <AlertCircle className="mx-auto mb-3 h-10 w-10 text-red-500" aria-hidden />
            <p className="font-medium text-gray-900">Failed to load dashboard data.</p>
            <p className="mt-1 text-sm text-gray-500">Check your connection and try again.</p>
            <Button className="mt-4" onClick={() => fetchData()}>Retry</Button>
          </AdminCard>
        ) : data ? (
          <>
            {attentionCount > 0 ? (
              <section aria-label="Needs attention" className="flex flex-wrap items-center gap-2">
                <span className="mr-1 inline-flex items-center gap-1.5 text-sm font-semibold text-gray-700">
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
                { label: "Revenue (all time)", value: formatCurrency(data.totalRevenue ?? 0), icon: DollarSign, color: "text-green-600", bg: "bg-green-50", href: "/admin/finances" },
                { label: "Collected (all time)", value: formatCurrency(data.totalDeposits ?? 0), icon: TrendingUp, color: "text-emerald-600", bg: "bg-emerald-50", href: "/admin/finances" },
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
                  className="inline-flex shrink-0 items-center gap-1.5 rounded-full border border-gray-200/80 bg-white px-3 py-1.5 text-xs font-medium text-gray-700 shadow-sm transition-colors hover:border-purple-200 hover:bg-purple-50 hover:text-purple-800 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-purple-500"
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
                <Button asChild variant="outline" size="sm" className="gap-1 text-purple-700 border-purple-200 hover:bg-purple-50 hover:border-purple-300 max-lg:h-8 max-lg:px-2.5 max-lg:text-xs">
                  <Link href="/admin/bookings">
                    View all <ArrowRight className="h-3.5 w-3.5" />
                  </Link>
                </Button>
              }
            >
              {data.recentBookings.length === 0 ? (
                <AdminCard className="py-12 text-center">
                  <CheckCircle2 className="mx-auto mb-3 h-10 w-10 text-green-400" aria-hidden />
                  <p className="font-medium text-gray-700">All caught up</p>
                  <p className="mt-1 text-sm text-gray-500">When new bookings need action or vehicles are out, they will appear here.</p>
                </AdminCard>
              ) : (
                <AdminCard padding="none" className="divide-y divide-gray-100 overflow-hidden">
                  {data.recentBookings.map((booking) => (
                    <Link
                      key={booking.id}
                      href={`/admin/bookings?booking=${booking.id}`}
                      className="group flex items-center gap-3 px-4 py-3 transition-colors hover:bg-gray-50 focus-visible:bg-purple-50 focus-visible:outline-none sm:px-5"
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
                          <span className="truncate text-sm font-semibold text-gray-900 group-hover:text-purple-700">
                            {booking.customer_name || "Unknown customer"}
                          </span>
                          <span className={cn("text-[11px] font-semibold uppercase tracking-wide", STATUS_TEXT[booking.status] || "text-gray-500")}>
                            {formatStatusLabel(booking.status)}
                          </span>
                          {booking.is_overdue ? (
                            <span className="rounded-full bg-red-100 px-1.5 py-0.5 text-[10px] font-semibold text-red-700">Overdue</span>
                          ) : null}
                        </div>
                        <p className="mt-0.5 truncate text-xs text-gray-500">
                          {booking.vehicleName || "—"} · {formatDateShort(booking.pickup_date)}
                          {booking.pickup_time ? ` ${formatTime(booking.pickup_time)}` : ""} → {formatDateShort(booking.return_date)}
                          {booking.return_time ? ` ${formatTime(booking.return_time)}` : ""}
                        </p>
                      </div>
                      <span className="shrink-0 text-sm font-bold tabular-nums text-gray-900">
                        {formatCurrency(booking.total_price ?? 0)}
                      </span>
                      <ArrowRight className="hidden h-4 w-4 shrink-0 text-gray-300 transition-colors group-hover:text-purple-500 sm:block" aria-hidden />
                    </Link>
                  ))}
                </AdminCard>
              )}
            </AdminSection>

            <AdminCard padding="sm" className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
              <div className="flex min-w-0 items-start gap-3">
                <span className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-purple-50 text-purple-600">
                  <FileText className="h-4 w-4" aria-hidden />
                </span>
                <div className="min-w-0">
                  <p className="text-sm font-semibold text-gray-900">Week-to-week contracts</p>
                  <p className="text-xs text-gray-500">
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
