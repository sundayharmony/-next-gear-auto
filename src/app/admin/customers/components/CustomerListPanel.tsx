"use client";

import { RefreshCw, Search, X } from "lucide-react";
import { cn } from "@/lib/utils/cn";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { Pagination } from "@/components/ui/pagination";
import { AdminEmptyState, AdminStatusBanner } from "@/components/admin/ui-feedback";
import { ListSkeleton } from "@/components/admin/skeleton";
import { formatDateShort } from "@/lib/utils/date-helpers";
import { ageFromDob } from "@/lib/customers/license-summary";
import type { CustomerRow } from "../use-customers-data";
import {
  CUSTOMER_FILTERS,
  isStaffRole,
  rowLicenseStatus,
  type CustomerFilter,
  type CustomerSort,
} from "../customer-list-filters";
import { LicenseStatusBadge } from "./LicenseStatusBadge";
import { Select } from "@/components/ui/select";

const SORTS: { key: CustomerSort; label: string }[] = [
  { key: "name", label: "Name" },
  { key: "recent", label: "Newest" },
  { key: "trips", label: "Most trips" },
];

export function CustomerListPanel({
  allCount,
  visibleCustomers,
  paginatedCustomers,
  loading,
  refreshing,
  error,
  searchInput,
  onSearchInputChange,
  onRefresh,
  filter,
  onFilterChange,
  filterCounts,
  sortBy,
  onSortChange,
  showLicense,
  onOpenCustomer,
  currentPage,
  pageSize,
  onPageChange,
  onPageSizeChange,
  selectedCustomerId,
}: {
  allCount: number;
  visibleCustomers: CustomerRow[];
  paginatedCustomers: CustomerRow[];
  loading: boolean;
  refreshing: boolean;
  error: string | null;
  searchInput: string;
  onSearchInputChange: (value: string) => void;
  onRefresh: () => void;
  filter: CustomerFilter;
  onFilterChange: (filter: CustomerFilter) => void;
  filterCounts: Record<CustomerFilter, number>;
  sortBy: CustomerSort;
  onSortChange: (sort: CustomerSort) => void;
  showLicense: boolean;
  onOpenCustomer: (customer: CustomerRow) => void;
  currentPage: number;
  pageSize: number;
  onPageChange: (page: number) => void;
  onPageSizeChange: (size: number) => void;
  selectedCustomerId?: string;
}) {
  const filters = CUSTOMER_FILTERS.filter((f) => showLicense || !f.adminOnly);
  const searching = searchInput.trim().length > 0;

  return (
    <div className="flex min-h-0 flex-col xl:h-full">
      <div className="shrink-0 space-y-3 border-b border-hairline p-3">
        <div className="flex gap-2">
          <div className="relative min-w-0 flex-1">
            <Search className="pointer-events-none absolute left-2.5 top-1/2 z-10 h-4 w-4 -translate-y-1/2 text-ink-dim/75" aria-hidden />
            <Input
              type="search"
              value={searchInput}
              onChange={(e) => onSearchInputChange(e.target.value)}
              placeholder={showLicense ? "Name, email, phone or license #" : "Name, email or phone"}
              className="h-10 pl-8 pr-8 text-sm"
              aria-label="Search customers"
            />
            {searchInput ? (
              <button
                type="button"
                onClick={() => onSearchInputChange("")}
                className="absolute right-1 top-1/2 inline-flex h-8 w-8 -translate-y-1/2 items-center justify-center text-ink-dim/75 hover:text-ink-muted"
                aria-label="Clear search"
              >
                <X className="h-4 w-4" aria-hidden />
              </button>
            ) : null}
          </div>
          <Button
            type="button"
            variant="outline"
            size="sm"
            className="h-10 w-10 shrink-0 p-0"
            onClick={onRefresh}
            disabled={loading || refreshing}
            aria-label="Refresh customers"
          >
            <RefreshCw className={cn("h-4 w-4", refreshing && "animate-spin")} aria-hidden />
          </Button>
        </div>

        <div className="-mx-1 flex gap-1.5 overflow-x-auto px-1 pb-0.5" role="group" aria-label="Filter customers">
          {filters.map((f) => (
            <button
              key={f.key}
              type="button"
              aria-pressed={filter === f.key}
              onClick={() => onFilterChange(f.key)}
              className={cn(
                "shrink-0 whitespace-nowrap rounded-full border px-2.5 py-1 text-xs font-medium transition-colors",
                filter === f.key
                  ? "border-violet-300 bg-violet-100 text-violet-800"
                  : "border-hairline text-ink-muted hover:bg-fill-subtle"
              )}
            >
              {f.label}
              {!loading ? <span className="ml-1 text-ink-dim/75">{filterCounts[f.key]}</span> : null}
            </button>
          ))}
        </div>

        <div className="flex items-center justify-between gap-2 text-xs text-ink-dim">
          <span aria-live="polite">
            {loading ? "" : `${visibleCustomers.length} of ${allCount} shown`}
          </span>
          <label className="flex items-center gap-1.5">
            Sort
            <Select
              value={sortBy}
              onChange={(e) => onSortChange(e.target.value as CustomerSort)}
              wrapperClassName="w-auto"
              className="h-8 rounded-lg bg-white py-1 pl-2.5 pr-8 text-xs"
            >
              {SORTS.map((s) => (
                <option key={s.key} value={s.key}>
                  {s.label}
                </option>
              ))}
            </Select>
          </label>
        </div>
      </div>

      <div className="xl:min-h-0 xl:flex-1 xl:overflow-y-auto">
        {loading ? (
          <div className="p-3">
            <ListSkeleton rows={8} />
          </div>
        ) : error && allCount === 0 ? (
          <div className="p-4">
            <AdminStatusBanner type="error" message={error} />
            <Button type="button" variant="outline" size="sm" onClick={onRefresh}>
              Try again
            </Button>
          </div>
        ) : visibleCustomers.length === 0 ? (
          <div className="p-4">
            <AdminEmptyState
              title={allCount === 0 ? "No customers yet" : "No matches"}
              description={
                allCount === 0
                  ? "Customers appear after their first booking."
                  : searching
                    ? "Try a different name, email, phone or license number."
                    : "No customers fit this filter."
              }
              action={
                allCount > 0 && (searching || filter !== "all") ? (
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={() => {
                      onSearchInputChange("");
                      onFilterChange("all");
                    }}
                  >
                    Show all customers
                  </Button>
                ) : undefined
              }
            />
          </div>
        ) : (
          <ul className="divide-y divide-hairline">
            {paginatedCustomers.map((c) => (
              <CustomerListItem
                key={c.id}
                customer={c}
                selected={selectedCustomerId === c.id}
                showLicense={showLicense}
                onOpen={() => onOpenCustomer(c)}
              />
            ))}
          </ul>
        )}
      </div>

      {!loading && visibleCustomers.length > 0 ? (
        <div className="shrink-0 border-t border-hairline p-2">
          <Pagination
            currentPage={currentPage}
            totalItems={visibleCustomers.length}
            pageSize={pageSize}
            onPageChange={onPageChange}
            onPageSizeChange={onPageSizeChange}
            pageSizeOptions={[12, 24, 48, 96]}
          />
        </div>
      ) : null}
    </div>
  );
}

function CustomerListItem({
  customer: c,
  selected,
  showLicense,
  onOpen,
}: {
  customer: CustomerRow;
  selected: boolean;
  showLicense: boolean;
  onOpen: () => void;
}) {
  const status = rowLicenseStatus(c);
  const age = showLicense ? ageFromDob(c.license?.dob) : null;
  const trips = c.trips ?? 0;

  return (
    <li>
      <button
        type="button"
        onClick={onOpen}
        aria-current={selected ? "true" : undefined}
        className={cn(
          "flex w-full items-center gap-3 px-3 py-3 text-left transition-colors hover:bg-fill-subtle",
          selected && "border-l-4 border-l-purple-600 bg-violet-50 pl-[calc(0.75rem-4px)] hover:bg-violet-50"
        )}
      >
        {c.profilePictureUrl ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={c.profilePictureUrl} alt="" className="h-10 w-10 shrink-0 rounded-full border border-hairline object-cover" />
        ) : (
          <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-violet-100 text-sm font-semibold text-violet-700">
            {c.name?.charAt(0)?.toUpperCase() || "?"}
          </div>
        )}
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-2">
            <p className="truncate text-sm font-medium text-ink" title={c.name}>
              {c.name || "No name"}
            </p>
            {isStaffRole(c.role) ? (
              <Badge variant="secondary" className="shrink-0 text-[10px]">
                {c.role === "admin" ? "Admin" : "Manager"}
              </Badge>
            ) : null}
          </div>
          <p className="truncate text-xs text-ink-dim" title={c.email}>
            {c.email}
            {c.phone ? ` · ${c.phone}` : ""}
          </p>
          <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1 text-[11px] text-ink-dim">
            {status ? <LicenseStatusBadge status={status} showLicense={showLicense} /> : null}
            {age !== null ? (
              <span className={cn(age < 25 && "font-medium text-amber-700")}>Age {age}</span>
            ) : null}
            <span>
              {trips === 0 ? "No trips" : `${trips} ${trips === 1 ? "trip" : "trips"}`}
              {c.lastTripDate ? ` · last ${formatDateShort(c.lastTripDate)}` : ""}
            </span>
          </div>
        </div>
      </button>
    </li>
  );
}
