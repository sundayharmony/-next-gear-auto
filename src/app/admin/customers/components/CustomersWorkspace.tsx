"use client";

import { cn } from "@/lib/utils/cn";
import type { StaffPanelBase } from "@/lib/admin/staff-panel-base";
import type { CustomerRow } from "../use-customers-data";
import type { CustomerFilter, CustomerSort } from "../customer-list-filters";
import { CustomerListPanel } from "./CustomerListPanel";
import { CustomerDetailPanel } from "./CustomerDetailPanel";

export function CustomersWorkspace({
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
  selectedCustomer,
  onSelectCustomer,
  currentPage,
  pageSize,
  onPageChange,
  onPageSizeChange,
  panelBase,
  canMutateCustomers,
  canViewLicense,
  setCustomers,
  onSuccess,
  onError,
  onRefreshList,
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
  selectedCustomer: CustomerRow | null;
  onSelectCustomer: (customer: CustomerRow | null) => void;
  currentPage: number;
  pageSize: number;
  onPageChange: (page: number) => void;
  onPageSizeChange: (size: number) => void;
  panelBase: StaffPanelBase;
  canMutateCustomers: boolean;
  canViewLicense: boolean;
  setCustomers: React.Dispatch<React.SetStateAction<CustomerRow[]>>;
  onSuccess: (message: string) => void;
  onError: (message: string) => void;
  onRefreshList: () => void;
}) {
  const showListOnMobile = !selectedCustomer;

  return (
    <div className="grid grid-cols-1 gap-4 xl:grid-cols-[minmax(300px,360px)_1fr] xl:items-stretch">
      <div
        className={cn(
          "flex flex-col rounded-xl border border-gray-200 bg-white shadow-sm overflow-hidden xl:h-[calc(100dvh-12rem)] xl:min-h-[560px]",
          !showListOnMobile && "max-xl:hidden"
        )}
      >
        <CustomerListPanel
          allCount={allCount}
          visibleCustomers={visibleCustomers}
          paginatedCustomers={paginatedCustomers}
          loading={loading}
          refreshing={refreshing}
          error={error}
          searchInput={searchInput}
          onSearchInputChange={onSearchInputChange}
          onRefresh={onRefresh}
          filter={filter}
          onFilterChange={onFilterChange}
          filterCounts={filterCounts}
          sortBy={sortBy}
          onSortChange={onSortChange}
          showLicense={showLicense}
          onOpenCustomer={onSelectCustomer}
          currentPage={currentPage}
          pageSize={pageSize}
          onPageChange={onPageChange}
          onPageSizeChange={onPageSizeChange}
          selectedCustomerId={selectedCustomer?.id}
        />
      </div>

      <div className="hidden xl:flex xl:h-[calc(100dvh-12rem)] xl:min-h-[560px] flex-col rounded-xl border border-gray-200 bg-white shadow-sm overflow-hidden">
        {selectedCustomer ? (
          <CustomerDetailPanel
            key={selectedCustomer.id}
            customer={selectedCustomer}
            panelBase={panelBase}
            canMutateCustomers={canMutateCustomers}
            canViewLicense={canViewLicense}
            setCustomers={setCustomers}
            onClose={() => onSelectCustomer(null)}
            onSuccess={onSuccess}
            onError={onError}
            onRefreshList={onRefreshList}
            showBack={false}
          />
        ) : (
          <div className="flex flex-1 items-center justify-center p-8 text-center text-sm text-gray-500">
            Select a customer to see their profile, license details, documents and trips.
          </div>
        )}
      </div>
    </div>
  );
}
