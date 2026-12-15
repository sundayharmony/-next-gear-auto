"use client";

import { useCallback, type SetStateAction } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { staffKeys, useStaffQuery } from "@/lib/hooks/use-staff-query";
import { adminFetch } from "@/lib/utils/admin-fetch";
import type { CustomerLicenseSummary } from "@/lib/customers/license-summary";

export interface CustomerRow {
  id: string;
  name: string;
  email: string;
  phone: string;
  role: string;
  createdAt: string;
  profilePictureUrl?: string | null;
  idDocumentUrl?: string | null;
  idDocumentBackUrl?: string | null;
  /** Non-cancelled bookings linked to the profile. */
  trips?: number;
  /** Pickup date (YYYY-MM-DD) of the newest non-cancelled booking. */
  lastTripDate?: string | null;
  /** Saved license details. Only present for admins; managers never receive them. */
  license?: CustomerLicenseSummary | null;
}

interface CustomersPayload {
  customers: CustomerRow[];
  total: number;
}

/** The whole list is loaded once; search, filters, sort and paging run in the browser. */
const LIST_LIMIT = 1000;

export function useCustomersData({ includeLicense }: { includeLicense: boolean }) {
  const queryClient = useQueryClient();
  // Own cache key: other pages keep a plain array under staffKeys.customers().
  const keyScope = includeLicense ? "directory:license" : "directory";
  const key = staffKeys.customers(keyScope);
  const url = `/api/admin/customers?limit=${LIST_LIMIT}${includeLicense ? "&include=license" : ""}`;

  const query = useStaffQuery<CustomersPayload>(key, url, {
    queryFn: async () => {
      const res = await adminFetch(url);
      const json = await res.json().catch(() => ({}));
      if (!res.ok || !json.success) throw new Error(json.message || `Could not load customers (${res.status})`);
      const customers = (json.data || []) as CustomerRow[];
      return { customers, total: typeof json.total === "number" ? json.total : customers.length };
    },
    placeholderData: (prev) => prev,
  });

  const setCustomers = useCallback(
    (updater: SetStateAction<CustomerRow[]>) => {
      queryClient.setQueryData<CustomersPayload>(staffKeys.customers(keyScope), (prev) => {
        const current = prev?.customers ?? [];
        const next = typeof updater === "function" ? updater(current) : updater;
        return { customers: next, total: (prev?.total ?? current.length) + (next.length - current.length) };
      });
    },
    [queryClient, keyScope]
  );

  return {
    customers: query.data?.customers ?? [],
    total: query.data?.total ?? 0,
    setCustomers,
    /** First load only; background refreshes keep the list on screen. */
    loading: query.isLoading,
    refreshing: query.isFetching && !query.isLoading,
    error: query.error ? query.error.message : null,
    refetch: () => void query.refetch(),
  };
}
