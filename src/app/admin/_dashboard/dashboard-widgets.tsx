import React from "react";
import Link from "next/link";
import { adminFetch } from "@/lib/utils/admin-fetch";
import type { LucideIcon } from "lucide-react";
import { Car, Calendar, CalendarDays, Users, ArrowRight, Tag, Star, BarChart3, ClipboardList, Wrench, Settings, ShieldBan, ScanLine } from "lucide-react";
import { fetchAllPages } from "@/lib/utils/fetch-all-pages";
import { dedupeActiveTuroRows } from "@/lib/admin/turo-blocked-fetch";
import { isTuroBlockedSource } from "@/lib/utils/blocked-dates";
import { AdminCard } from "@/components/admin/admin-shell";
import { addDaysToYmd, formatTime } from "@/lib/utils/date-helpers";
import { cn } from "@/lib/utils/cn";

export interface BookingRow {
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
  admin_notes?: string | null;
}

export interface TuroTripRow {
  vehicle_id: string;
  start_date: string;
  end_date: string;
  source: string;
  earnings?: number | string | null;
  reason?: string | null;
}

export interface VehicleRow {
  id: string;
  maintenanceStatus?: string;
  isAvailable?: boolean;
  outOfService?: unknown;
}

export interface FleetStatus {
  total: number;
  onRent: number;
  available: number;
  service: number;
}

export interface DashboardData {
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

export interface MaintenanceRow {
  id: string;
  title: string;
  vehicleName: string;
  scheduledDate: string;
}

export type HighlightItem = { key: string; label: string; sub: string; href: string; sortKey?: string };

export interface TodayHighlightLists {
  pickups: HighlightItem[];
  returns: HighlightItem[];
  maintenance: HighlightItem[];
}

export function formatCurrency(amount: number): string {
  return amount.toLocaleString("en-US", { style: "currency", currency: "USD", minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

export async function fetchJsonData<T>(path: string, signal?: AbortSignal): Promise<T | null> {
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

async function fetchRequired<T>(path: string, signal?: AbortSignal): Promise<T[]> {
  const res = await adminFetch(path, { signal });
  const json = await res.json();
  if (!res.ok || !json.success) throw new Error(json.message || `HTTP ${res.status}`);
  return (json.data || []) as T[];
}

const BOOKINGS_PAGE_SIZE = 200;

/** Every booking. Without paging the API returns only the newest 50, which cut the all-time totals short. */
export function fetchAllBookings(signal?: AbortSignal): Promise<Record<string, unknown>[]> {
  return fetchAllPages(
    (page) => fetchRequired(`/api/bookings?page=${page}&per_page=${BOOKINGS_PAGE_SIZE}`, signal),
    BOOKINGS_PAGE_SIZE
  );
}

/** Turo trips that weren't cancelled, each counted once. */
export async function fetchTuroTrips(signal?: AbortSignal): Promise<TuroTripRow[]> {
  const rows = await fetchRequired<TuroTripRow>("/api/admin/blocked-dates", signal);
  return dedupeActiveTuroRows(
    rows.filter((r) => isTuroBlockedSource(r.source)) as unknown as Record<string, unknown>[]
  ) as unknown as TuroTripRow[];
}

/** Calendar day from DB date or ISO datetime (YYYY-MM-DD). */
export function bookingCalendarDay(value: string | null | undefined): string {
  if (!value) return "";
  const s = String(value).trim();
  if (s.length >= 10 && /^\d{4}-\d{2}-\d{2}/.test(s)) return s.slice(0, 10);
  return s;
}

export const UPCOMING_STATUSES = new Set(["pending", "pending_approval", "confirmed", "active"]);

export function buildHighlights(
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

export function buildFleetStatus(todayStr: string, allVehicles: VehicleRow[] | null, bookings: BookingRow[], turoTrips: TuroTripRow[] = []): FleetStatus | null {
  const vehicles = (allVehicles || []).filter((v) => !v.outOfService);
  if (vehicles.length === 0) return null;
  const onRentIds = new Set(
    bookings
      .filter((b) => {
        if (b.status !== "active" || !b.vehicle_id) return false;
        const start = bookingCalendarDay(b.pickup_date);
        return start <= todayStr;
      })
      .map((b) => b.vehicle_id)
  );
  for (const t of turoTrips) {
    if (t.start_date <= todayStr && t.end_date >= todayStr) onRentIds.add(t.vehicle_id);
  }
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

export const QUICK_ACTIONS = [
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

export const STATUS_DOT: Record<string, string> = {
  pending_approval: "bg-amber-400",
  pending: "bg-yellow-400",
  confirmed: "bg-green-500",
  active: "bg-blue-500",
  completed: "bg-gray-300",
  cancelled: "bg-red-400",
  "no-show": "bg-orange-400",
};

export const STATUS_TEXT: Record<string, string> = {
  pending_approval: "text-amber-700",
  pending: "text-yellow-700",
  confirmed: "text-green-700",
  active: "text-blue-700",
};

export function HighlightColumn({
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
          className="flex min-w-0 items-center gap-2 rounded-md text-sm font-semibold text-ink transition-colors hover:text-violet-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-violet-500"
        >
          <Icon className="h-4 w-4 shrink-0 text-violet-600" aria-hidden />
          <span className="truncate">{title}</span>
        </Link>
        <span
          className={cn(
            "inline-flex h-6 min-w-6 items-center justify-center rounded-full px-2 text-xs font-semibold tabular-nums",
            items.length ? "bg-violet-100 text-violet-700" : "bg-fill text-ink-dim"
          )}
        >
          {items.length}
        </span>
      </div>
      {items.length === 0 ? (
        <p className="px-1 py-2 text-xs text-ink-dim">{emptyText}</p>
      ) : (
        <ul className="space-y-1">
          {items.slice(0, 6).map((item) => (
            <li key={item.key}>
              <Link
                href={item.href}
                className="block rounded-lg px-2 py-1.5 -mx-1 transition-colors hover:bg-violet-50/60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-violet-500"
              >
                <p className="truncate text-sm font-medium text-ink">{item.label}</p>
                <p className="truncate text-xs text-ink-dim">{item.sub}</p>
              </Link>
            </li>
          ))}
          {items.length > 6 ? (
            <li>
              <Link href={href} className="block px-1 pt-1 text-xs font-medium text-violet-700 hover:underline">
                +{items.length - 6} more
              </Link>
            </li>
          ) : null}
        </ul>
      )}
    </AdminCard>
  );
}

export function AttentionChip({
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
        "inline-flex items-center gap-2 rounded-full border px-3 py-1.5 text-sm font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-violet-500",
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

export function FleetStatusCard({ fleet }: { fleet: FleetStatus }) {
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
          className="flex items-center gap-2 rounded-md text-sm font-semibold text-ink hover:text-violet-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-violet-500"
        >
          <Car className="h-4 w-4 text-violet-600" aria-hidden />
          Fleet status
        </Link>
        <span className="text-xs text-ink-dim">
          <span className="font-semibold text-ink tabular-nums">{utilization}%</span> on rent today
        </span>
      </div>
      <div
        className="flex h-2.5 w-full overflow-hidden rounded-full bg-fill"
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
            <dt className="flex items-center gap-1.5 truncate text-[11px] text-ink-dim">
              <span className={cn("h-2 w-2 shrink-0 rounded-full", s.dot)} aria-hidden />
              {s.label}
            </dt>
            <dd className="text-lg font-bold tabular-nums text-ink">{s.value}</dd>
          </div>
        ))}
      </dl>
    </AdminCard>
  );
}
