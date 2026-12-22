"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { useQueries, useQueryClient } from "@tanstack/react-query";
import { getLocalYmd } from "@/lib/utils/date-helpers";
import { staffKeys, staffQueryFetcher } from "@/lib/hooks/use-staff-query";
import { fetchAllPages } from "@/lib/utils/fetch-all-pages";
import { withContractTotals } from "@/lib/utils/recurring-booking";
import { dedupeActiveTuroRows } from "@/lib/admin/turo-blocked-fetch";
import { isTuroBlockedSource } from "@/lib/utils/blocked-dates";
import { paidTicketCosts, type FinanceTicketRow } from "@/lib/finance/ticket-costs";
import { allTimeRange, type FinanceDateRange } from "@/lib/finance/all-time";
import { listFinancingPayments } from "@/lib/utils/financing";
import type { Vehicle as SharedVehicle } from "@/lib/types";

export interface FinanceBooking {
  id: string;
  vehicle_id: string;
  status: string;
  total_price: number;
  pickup_date: string;
  return_date: string;
  created_at: string;
  admin_notes?: string | null;
}

export interface FinanceMaintenanceRecord {
  id: string;
  vehicleId: string;
  title: string;
  status: string;
  cost: number | null;
  scheduledDate: string;
  completedDate: string | null;
  createdAt: string;
}

export interface FinanceExpense {
  id: string;
  vehicle_id: string | null;
  category: string;
  amount: number;
  description: string | null;
  date: string;
  created_at: string;
  blocked_date_id?: string | null;
}

export interface BlockedDateFinanceEntry {
  id: string;
  vehicle_id: string;
  start_date: string;
  end_date: string;
  source: string;
  earnings: number | null;
  reason?: string | null;
  cancelled_at?: string | null;
  created_at?: string | null;
}

export type FinanceVehicle = SharedVehicle;

async function fetchFinanceResource<T>(url: string): Promise<T[]> {
  const data = await staffQueryFetcher<T[]>(url);
  return Array.isArray(data) ? data : [];
}

const BOOKINGS_PAGE_SIZE = 500;

/** Every booking, with recurring rentals carrying the price of all their weeks (not just one). */
async function fetchFinanceBookings(): Promise<FinanceBooking[]> {
  const rows = await fetchAllPages(
    (page) =>
      fetchFinanceResource<FinanceBooking>(`/api/admin/bookings?limit=${BOOKINGS_PAGE_SIZE}&page=${page}`),
    BOOKINGS_PAGE_SIZE
  );
  return rows.map((b) => withContractTotals(b));
}

/** Blocked dates with a Turo trip that was imported twice counted once. */
async function fetchFinanceBlockedDates(): Promise<BlockedDateFinanceEntry[]> {
  const rows = await fetchFinanceResource<BlockedDateFinanceEntry>("/api/admin/blocked-dates");
  const turo = dedupeActiveTuroRows(
    rows.filter((r) => isTuroBlockedSource(r.source)) as unknown as Record<string, unknown>[]
  ) as unknown as BlockedDateFinanceEntry[];
  return [...rows.filter((r) => !isTuroBlockedSource(r.source)), ...turo];
}

/** Null when the payment day is invalid; the totals skip that vehicle's loan too. */
function firstLoanPayment(vehicle: FinanceVehicle): string | null {
  try {
    return listFinancingPayments(vehicle)[0]?.date ?? null;
  } catch {
    return null;
  }
}

export function useFinancesData() {
  const queryClient = useQueryClient();
  const [error, setError] = useState<string | null>(null);

  const defaultDateRange = useMemo(
    () => ({
      from: getLocalYmd(new Date(new Date().getFullYear(), 0, 1)),
      to: getLocalYmd(new Date()),
    }),
    []
  );

  const [dateRange, setDateRange] = useState<FinanceDateRange>(defaultDateRange);
  const [draftDateRange, setDraftDateRange] = useState(defaultDateRange);
  const draftDirty = draftDateRange.from !== dateRange.from || draftDateRange.to !== dateRange.to;

  const financeKey = staffKeys.finances(dateRange);

  const results = useQueries({
    queries: [
      {
        queryKey: [...financeKey, "bookings"],
        queryFn: fetchFinanceBookings,
        staleTime: 30_000,
      },
      {
        queryKey: [...financeKey, "blockedDates"],
        queryFn: fetchFinanceBlockedDates,
        staleTime: 30_000,
      },
      {
        queryKey: [...financeKey, "expenses"],
        queryFn: () => fetchFinanceResource<FinanceExpense>("/api/admin/expenses"),
        staleTime: 30_000,
      },
      {
        queryKey: [...financeKey, "vehicles"],
        queryFn: () => fetchFinanceResource<FinanceVehicle>("/api/admin/vehicles"),
        staleTime: 60_000,
      },
      {
        queryKey: [...financeKey, "maintenance"],
        queryFn: () => fetchFinanceResource<FinanceMaintenanceRecord>("/api/admin/maintenance"),
        staleTime: 30_000,
      },
      {
        queryKey: [...financeKey, "tickets"],
        queryFn: () => fetchFinanceResource<FinanceTicketRow>("/api/admin/tickets"),
        staleTime: 30_000,
      },
    ],
  });

  const [bookingsQ, blockedDatesQ, expensesQ, vehiclesQ, maintenanceQ, ticketsQ] = results;

  const loading = results.some((q) => q.isLoading);

  // Any missing source makes the totals wrong, so say which one instead of showing them as complete.
  const missing = [
    bookingsQ.error && "bookings",
    blockedDatesQ.error && "Turo trips",
    expensesQ.error && "expenses",
    vehiclesQ.error && "vehicles",
    maintenanceQ.error && "maintenance",
    ticketsQ.error && "tickets",
  ].filter(Boolean);
  const loadError = missing.length
    ? `Couldn't load ${missing.join(", ")}, so the totals below are incomplete. Refresh to try again.`
    : null;

  useEffect(() => {
    if (loadError) setError(loadError);
  }, [loadError]);

  const fetchData = useCallback(async () => {
    await queryClient.invalidateQueries({ queryKey: staffKeys.finances(dateRange) });
  }, [queryClient, dateRange]);

  /** Everything on record up to today, including the price of cars bought outright. */
  const showAllTime = () => {
    const range = allTimeRange(
      [
        ...(bookingsQ.data ?? []).map((b) => b.pickup_date),
        ...(blockedDatesQ.data ?? []).filter((b) => isTuroBlockedSource(b.source)).map((b) => b.start_date),
        ...(expensesQ.data ?? []).map((e) => e.date),
        ...(maintenanceQ.data ?? []).map((m) => m.completedDate || m.scheduledDate || m.createdAt),
        ...paidTicketCosts(ticketsQ.data ?? []).map((t) => t.date),
        ...(vehiclesQ.data ?? []).map(firstLoanPayment),
      ],
      getLocalYmd(new Date())
    );
    setDraftDateRange({ from: range.from, to: range.to });
    setDateRange(range);
  };

  return {
    bookings: bookingsQ.data ?? [],
    blockedDates: blockedDatesQ.data ?? [],
    expenses: expensesQ.data ?? [],
    vehicles: vehiclesQ.data ?? [],
    maintenance: maintenanceQ.data ?? [],
    tickets: ticketsQ.data ?? [],
    loading,
    error,
    setError,
    fetchData,
    dateRange,
    setDateRange,
    draftDateRange,
    setDraftDateRange,
    draftDirty,
    defaultDateRange,
    showAllTime,
  };
}
