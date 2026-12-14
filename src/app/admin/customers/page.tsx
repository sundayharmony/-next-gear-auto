"use client";

import React, { useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { Plus, ScanLine } from "lucide-react";
import { AdminPageHeader, AdminPageBody } from "@/components/admin/admin-shell";
import { Button } from "@/components/ui/button";
import { useNotification } from "@/lib/context/notification-context";
import { usePagination } from "@/components/ui/pagination";
import {
  adminPanelConfig,
  type StaffPanelConfig,
} from "@/lib/admin/staff-panel-config";
import { useAuth } from "@/lib/context/auth-context";
import { userHasRole } from "@/lib/auth/user-roles";
import { useCustomersData, type CustomerRow } from "./use-customers-data";
import { CustomersWorkspace } from "./components/CustomersWorkspace";
import { CustomerDetailSheet } from "./customer-detail-sheet";
import { AddCustomerModal } from "./components/AddCustomerModal";
import { shouldOpenHighlightedCustomer } from "./highlight-selection";
import {
  countByFilter,
  selectCustomers,
  type CustomerFilter,
  type CustomerSort,
} from "./customer-list-filters";

export default function AdminCustomersPage({
  panelConfig = adminPanelConfig,
}: {
  panelConfig?: StaffPanelConfig;
}) {
  const panelBase = panelConfig.panelBase;
  const isAdminPanel = panelConfig.panelMode === "admin";
  const { user } = useAuth();
  const isAdmin = isAdminPanel && userHasRole(user, "admin");
  const canMutateCustomers = isAdmin;
  const { showToast } = useNotification();
  const { customers, total, setCustomers, loading, refreshing, error, refetch } = useCustomersData({
    includeLicense: isAdmin,
  });
  const [searchInput, setSearchInput] = useState("");
  const [filter, setFilter] = useState<CustomerFilter>("all");
  const [sortBy, setSortBy] = useState<CustomerSort>("name");
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [showAddCustomerModal, setShowAddCustomerModal] = useState(false);
  const { currentPage, pageSize, handlePageChange, handlePageSizeChange, resetPage, paginateArray } =
    usePagination(12);

  // Always read the selected row from the live list so edits made in the detail panel show up.
  const selectedCustomer = useMemo(
    () => (selectedId ? customers.find((c) => c.id === selectedId) ?? null : null),
    [customers, selectedId]
  );

  const visibleCustomers = useMemo(
    () => selectCustomers(customers, { search: searchInput, filter, sort: sortBy }),
    [customers, searchInput, filter, sortBy]
  );
  const filterCounts = useMemo(() => countByFilter(customers), [customers]);

  // Search, filter and sort changes start again from the first page.
  useEffect(() => {
    resetPage();
  }, [searchInput, filter, sortBy, resetPage]);

  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const highlightId = searchParams.get("highlight");
  const dismissedHighlightId = useRef<string | null>(null);
  const missingHighlightNotified = useRef<string | null>(null);

  useEffect(() => {
    if (
      !shouldOpenHighlightedCustomer({
        highlightId,
        dismissedHighlightId: dismissedHighlightId.current,
        hasCustomers: customers.length > 0,
        hasSelection: !!selectedId,
      })
    ) {
      return;
    }
    if (customers.some((c) => c.id === highlightId)) {
      setSelectedId(highlightId);
    } else if (!loading && highlightId && missingHighlightNotified.current !== highlightId) {
      missingHighlightNotified.current = highlightId;
      showToast("error", "Customer not found", "That customer may have been deleted.");
    }
  }, [highlightId, customers, selectedId, loading, showToast]);

  // A customer deleted elsewhere (or by a refresh) closes their panel.
  useEffect(() => {
    if (selectedId && !loading && customers.length > 0 && !selectedCustomer) setSelectedId(null);
  }, [selectedId, selectedCustomer, customers.length, loading]);

  const closeCustomer = () => {
    if (highlightId) dismissedHighlightId.current = highlightId;
    setSelectedId(null);
    if (!highlightId) return;
    const params = new URLSearchParams(searchParams.toString());
    params.delete("highlight");
    const qs = params.toString();
    router.replace(qs ? `${pathname}?${qs}` : pathname, { scroll: false });
  };

  const notifySuccess = (message: string) => showToast("success", "Success", message);
  const notifyError = (message: string) => showToast("error", "Error", message);

  const subtitle = loading
    ? "Loading customers…"
    : total > customers.length
      ? `Showing ${customers.length} of ${total} customers`
      : `${total} ${total === 1 ? "customer" : "customers"}`;

  const sharedDetailProps = {
    panelBase,
    canMutateCustomers,
    canViewLicense: isAdmin,
    setCustomers,
    onSuccess: notifySuccess,
    onError: notifyError,
    onRefreshList: refetch,
  };

  return (
    <>
      <AdminPageHeader
        title="Customers"
        subtitle={subtitle}
        actions={
          isAdmin ? (
            <div className="flex flex-wrap gap-2">
              <Button asChild variant="outline" size="sm" className="border-white/30 bg-white/10 text-white hover:bg-white/20">
                <Link href="/admin/id-scan">
                  <ScanLine className="h-4 w-4" aria-hidden /> Scan ID photos
                </Link>
              </Button>
              <Button size="sm" className="bg-purple-600 hover:bg-purple-700" onClick={() => setShowAddCustomerModal(true)}>
                <Plus className="h-4 w-4" aria-hidden /> Add customer
              </Button>
            </div>
          ) : undefined
        }
      />
      <AdminPageBody className="py-5 sm:py-6 space-y-4">
        <CustomersWorkspace
          allCount={customers.length}
          visibleCustomers={visibleCustomers}
          paginatedCustomers={paginateArray(visibleCustomers)}
          loading={loading}
          refreshing={refreshing}
          error={error}
          searchInput={searchInput}
          onSearchInputChange={setSearchInput}
          onRefresh={refetch}
          filter={filter}
          onFilterChange={setFilter}
          filterCounts={filterCounts}
          sortBy={sortBy}
          onSortChange={setSortBy}
          showLicense={isAdmin}
          selectedCustomer={selectedCustomer}
          onSelectCustomer={(customer: CustomerRow | null) => {
            if (!customer) {
              closeCustomer();
              return;
            }
            setSelectedId(customer.id);
          }}
          currentPage={currentPage}
          pageSize={pageSize}
          onPageChange={handlePageChange}
          onPageSizeChange={handlePageSizeChange}
          {...sharedDetailProps}
        />
      </AdminPageBody>

      {selectedCustomer ? (
        <CustomerDetailSheet
          customer={selectedCustomer}
          open={!!selectedCustomer}
          onClose={closeCustomer}
          {...sharedDetailProps}
        />
      ) : null}

      {showAddCustomerModal ? (
        <AddCustomerModal
          onClose={() => setShowAddCustomerModal(false)}
          onCreated={() => {
            setShowAddCustomerModal(false);
            refetch();
            notifySuccess("Customer created");
          }}
          onError={notifyError}
        />
      ) : null}
    </>
  );
}
