import {
  customerSearchText,
  licenseStatus,
  type LicenseStatus,
} from "@/lib/customers/license-summary";
import type { CustomerRow } from "./use-customers-data";

export type CustomerSort = "name" | "recent" | "trips";
export type CustomerFilter = "all" | "needs_details" | "expiring" | "no_id";

export const CUSTOMER_FILTERS: { key: CustomerFilter; label: string; adminOnly?: boolean }[] = [
  { key: "all", label: "All" },
  { key: "needs_details", label: "Needs license details", adminOnly: true },
  { key: "expiring", label: "Expired or expiring", adminOnly: true },
  { key: "no_id", label: "No ID" },
];

export function isStaffRole(role: string | null | undefined): boolean {
  return role === "admin" || role === "manager";
}

/** License status for a row; staff accounts don't rent, so they have none. */
export function rowLicenseStatus(c: CustomerRow, now: Date = new Date()): LicenseStatus | null {
  if (isStaffRole(c.role)) return null;
  return licenseStatus(c.license, Boolean(c.idDocumentUrl), now);
}

function matchesFilter(c: CustomerRow, filter: CustomerFilter, now: Date): boolean {
  if (filter === "all") return true;
  const status = rowLicenseStatus(c, now);
  if (!status) return false;
  if (filter === "no_id") return status === "missing";
  if (filter === "needs_details") return status === "photo_only";
  return status === "expired" || status === "expiring";
}

/** Search, filter and sort the whole list (paging happens after this). */
export function selectCustomers(
  customers: CustomerRow[],
  opts: { search: string; filter: CustomerFilter; sort: CustomerSort; now?: Date },
): CustomerRow[] {
  const now = opts.now ?? new Date();
  const terms = opts.search.toLowerCase().split(/\s+/).filter(Boolean);
  const list = customers.filter((c) => {
    if (!matchesFilter(c, opts.filter, now)) return false;
    if (terms.length === 0) return true;
    const hay = customerSearchText(c);
    return terms.every((t) => hay.includes(t) || hay.includes(t.replace(/\D/g, "") || "\u0000"));
  });
  const byName = (a: CustomerRow, b: CustomerRow) => (a.name || "").localeCompare(b.name || "");
  if (opts.sort === "name") list.sort(byName);
  else if (opts.sort === "trips") list.sort((a, b) => (b.trips ?? 0) - (a.trips ?? 0) || byName(a, b));
  else list.sort((a, b) => new Date(b.createdAt || 0).getTime() - new Date(a.createdAt || 0).getTime());
  return list;
}

/** How many rows each filter would show, for the chip counts. */
export function countByFilter(customers: CustomerRow[], now: Date = new Date()): Record<CustomerFilter, number> {
  const counts: Record<CustomerFilter, number> = { all: customers.length, needs_details: 0, expiring: 0, no_id: 0 };
  for (const c of customers) {
    for (const f of ["needs_details", "expiring", "no_id"] as const) {
      if (matchesFilter(c, f, now)) counts[f] += 1;
    }
  }
  return counts;
}
