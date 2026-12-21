"use client";

import { isInService } from "@/lib/vehicles/service-status";
import React, { useState, useEffect, useCallback } from "react";
import dynamic from "next/dynamic";
import { useSearchParams } from "next/navigation";
import { Check, Info } from "lucide-react";
import { AdminPageHeader, AdminPageBody } from "@/components/admin/admin-shell";
import { AdminStatusBanner } from "@/components/admin/ui-feedback";
import { Pagination, usePagination } from "@/components/ui/pagination";
import { exportToCSV } from "@/lib/utils/csv-export";
import { formatDate } from "@/lib/utils/date-helpers";
import {
  getBookingBalanceDue,
  getBookingDisplayTotal,
  getDisplayReturnDate,
} from "@/lib/utils/recurring-booking";
import { getVehicleDisplayName } from "@/lib/types";
import { adminFetch } from "@/lib/utils/admin-fetch";
import { useConfirm } from "@/components/staff/confirm-dialog";

import { useBookings } from "./hooks/useBookings";
import { TodaySummary } from "./components/TodaySummary";
import BookingFilters from "./components/BookingFilters";
import { CreateBookingShell } from "./components/create-booking-shell";
import BookingTable from "./components/BookingTable";
const BookingDetailPanel = dynamic(
  () => import("./components/BookingDetailPanel").then((m) => m.BookingDetailPanel),
  { ssr: false }
);
import { InPersonAgreementSign } from "./components/InPersonAgreementSign";
import { TuroTripDetailPanel } from "./components/TuroTripDetailPanel";
const CreateBookingForm = dynamic(() => import("./components/CreateBookingForm"), {
  ssr: false,
});
import type { BookingRow } from "./types";
import type { BookingsPageConfig } from "./config";
import { formatYyyyMmDdLocal } from "@/lib/utils/booking-dates";

interface SharedBookingsPageProps {
  config: BookingsPageConfig;
}

export function SharedBookingsPage({ config }: SharedBookingsPageProps) {
  const searchParams = useSearchParams();
  const confirmAction = useConfirm();
  const {
    bookings, vehicles, allCustomers, loading,
    error, success, setError, setSuccess,
    statusFilter, setStatusFilter,
    vehicleFilter, setVehicleFilter,
    searchQuery, setSearchQuery,
    sortField, sortOrder, setSort,
    fetchBookings, mergeBookingInList, updateStatus, bulkUpdateStatus, updating,
    todayPickups, todayReturns, overdueBookings, paymentDueBookings,
  } = useBookings(config);

  // UI state
  const [selectedBooking, setSelectedBooking] = useState<BookingRow | null>(null);
  const [showDetail, setShowDetail] = useState(false);
  const [showCreateForm, setShowCreateForm] = useState(false);
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [bulkUpdating, setBulkUpdating] = useState(false);
  const [bulkSending, setBulkSending] = useState(false);
  const [prefillApplied, setPrefillApplied] = useState(false);
  const [inPersonSignBooking, setInPersonSignBooking] = useState<BookingRow | null>(null);
  const detailDirtyRef = React.useRef(false);

  const { currentPage, pageSize, handlePageChange, handlePageSizeChange, resetPage, paginateArray } = usePagination(10);

  const [prefillData, setPrefillData] = useState<{
    customerName?: string;
    customerEmail?: string;
    customerPhone?: string;
  } | undefined>(undefined);

  const [appliedHighlightId, setAppliedHighlightId] = useState<string | null>(null);
  const [statusFromUrlApplied, setStatusFromUrlApplied] = useState(false);

  useEffect(() => {
    if (statusFromUrlApplied) return;
    const status = searchParams.get("status");
    if (status && ["all", "pending_approval", "pending", "confirmed", "active", "completed", "cancelled"].includes(status)) {
      setStatusFilter(status);
    }
    setStatusFromUrlApplied(true);
  }, [searchParams, setStatusFilter, statusFromUrlApplied]);

  // Deep links (?booking=ID) from the dashboard, notifications and customer pages.
  // Track the applied id (not a one-shot flag) so a second link while already on
  // this page — e.g. from the notification bell — still opens the right booking.
  const highlightId = searchParams.get("booking") || searchParams.get("highlight");
  useEffect(() => {
    if (!highlightId || highlightId === appliedHighlightId || loading) return;
    if (bookings.length === 0) return;
    const found = bookings.find((b) => b.id === highlightId);
    if (found) {
      setSelectedBooking(found);
      setShowDetail(true);
    } else if (statusFilter !== "all") {
      // The booking may be hidden by a status filter; widen once and retry.
      setStatusFilter("all");
      return;
    } else {
      setError("That booking is not in the current list (it may be cancelled or archived).");
    }
    setAppliedHighlightId(highlightId);
  }, [highlightId, appliedHighlightId, bookings, loading, statusFilter, setStatusFilter, setError]);

  // Deep link from a vehicle's page: /bookings?vehicle_id=… narrows to that vehicle.
  const vehicleIdParam = searchParams.get("vehicle_id");
  const [vehicleParamApplied, setVehicleParamApplied] = useState<string | null>(null);
  useEffect(() => {
    if (!vehicleIdParam || vehicleIdParam === vehicleParamApplied || vehicles.length === 0) return;
    const match = vehicles.find((v) => v.id === vehicleIdParam);
    if (match) setVehicleFilter(getVehicleDisplayName(match));
    setVehicleParamApplied(vehicleIdParam);
  }, [vehicleIdParam, vehicleParamApplied, vehicles, setVehicleFilter]);

  useEffect(() => {
    if (prefillApplied) return;
    const customerName = searchParams.get("customerName");
    const customerEmail = searchParams.get("customerEmail");
    if (customerName || customerEmail) {
      setPrefillData({
        customerName: customerName || undefined,
        customerEmail: customerEmail || undefined,
        customerPhone: searchParams.get("customerPhone") || undefined,
      });
      if (config.capabilities.canCreateBookings) {
        setShowCreateForm(true);
      }
      setPrefillApplied(true);
    }
  }, [searchParams, prefillApplied, config.capabilities.canCreateBookings]);

  useEffect(() => {
    resetPage();
    // Never let bulk actions hit rows the user can no longer see.
    setSelectedIds(new Set());
  }, [statusFilter, vehicleFilter, searchQuery, resetPage]);

  useEffect(() => {
    if (!error) return;
    const timer = setTimeout(() => setError(null), 5000);
    return () => clearTimeout(timer);
  }, [error, setError]);

  useEffect(() => {
    if (!success) return;
    const timer = setTimeout(() => setSuccess(null), 4000);
    return () => clearTimeout(timer);
  }, [success, setSuccess]);

  const inServiceVehicles = React.useMemo(() => vehicles.filter(isInService), [vehicles]);

  const vehicleOptions = React.useMemo(() => {
    const uniqueNames = new Map<string, string>();
    vehicles.forEach((v) => {
      const name = getVehicleDisplayName(v);
      if (!uniqueNames.has(name)) uniqueNames.set(name, v.id);
    });
    return Array.from(uniqueNames.entries())
      .map(([name, id]) => ({ id, name }))
      .sort((a, b) => a.name.localeCompare(b.name));
  }, [vehicles]);

  const paginatedBookings = paginateArray(bookings);

  const toggleSelect = useCallback((id: string) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id); else next.add(id);
      return next;
    });
  }, []);

  const toggleSelectAll = useCallback(() => {
    const currentPageIds = paginatedBookings
      .filter(
        (b) =>
          !b.id.startsWith("turo:") &&
          b.occupancy_kind !== "turo" &&
          (config.capabilities.canBulkUpdate || b.canManage !== false)
      )
      .map((b) => b.id);
    const allSelected = currentPageIds.length > 0 && currentPageIds.every((id) => selectedIds.has(id));
    setSelectedIds((prev) => {
      if (allSelected) {
        const next = new Set(prev);
        currentPageIds.forEach((id) => next.delete(id));
        return next;
      }
      const next = new Set(prev);
      currentPageIds.forEach((id) => next.add(id));
      return next;
    });
  }, [config.capabilities.canBulkUpdate, paginatedBookings, selectedIds]);

  const handleBulkUpdate = useCallback(async (newStatus: string) => {
    if (selectedIds.size === 0) return;
    const count = selectedIds.size;
    const plural = count === 1 ? "booking" : "bookings";
    if (newStatus === "cancelled") {
      const ok = await confirmAction({
        title: `Cancel ${count} ${plural}?`,
        description: "Cancelled bookings free up their vehicles and drop out of the default list. Customers may be notified.",
        confirmLabel: `Cancel ${plural}`,
        cancelLabel: "Keep",
        tone: "danger",
      });
      if (!ok) return;
    } else if (count > 1) {
      const verb = newStatus === "confirmed" ? "Confirm" : newStatus === "active" ? "Start" : newStatus === "completed" ? "Complete" : "Update";
      const ok = await confirmAction({ title: `${verb} ${count} ${plural}?`, confirmLabel: verb });
      if (!ok) return;
    }
    setBulkUpdating(true);
    try {
      await bulkUpdateStatus(selectedIds, newStatus);
      setSelectedIds(new Set());
    } finally {
      setBulkUpdating(false);
    }
  }, [selectedIds, bulkUpdateStatus, confirmAction]);

  const handleBulkEmail = useCallback(async () => {
    if (!config.capabilities.canBulkEmail || !config.sendBookingEmailEndpoint) return;
    if (bulkSending) return;
    if (selectedIds.size === 0) return;
    setBulkSending(true);
    try {
      const ids = Array.from(selectedIds);
      let sentCount = 0;
      let failCount = 0;
      const batchSize = 5;

      for (let i = 0; i < ids.length; i += batchSize) {
        const batch = ids.slice(i, i + batchSize);
        const promises = batch.map((id) =>
          adminFetch(config.sendBookingEmailEndpoint!, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ bookingId: id }),
          })
            .then(async (res) => {
              if (!res.ok) return false;
              const data = await res.json();
              return data?.success ?? false;
            })
            .catch(() => false)
        );

        const results = await Promise.allSettled(promises);
        results.forEach((result) => {
          if (result.status === "fulfilled" && result.value) sentCount++;
          else failCount++;
        });
      }

      if (sentCount > 0) {
        setSuccess(`Sent ${sentCount} booking email${sentCount !== 1 ? "s" : ""}`);
      }
      if (failCount > 0) {
        setError(`Failed to send ${failCount} email${failCount !== 1 ? "s" : ""}`);
      }
      setSelectedIds(new Set());
    } finally {
      setBulkSending(false);
    }
  }, [bulkSending, config.capabilities.canBulkEmail, config.sendBookingEmailEndpoint, selectedIds, setError, setSuccess]);

  const handleExportCSV = useCallback(() => {
    if (!config.capabilities.canExportCsv) return;
    const exportData = bookings.map((b) => ({
      "Booking ID": b.id,
      "Customer Name": b.customer_name,
      Email: b.customer_email,
      Vehicle: b.vehicleName,
      "Pickup Date": formatDate(b.pickup_date),
      "Return Date": formatDate(
        getDisplayReturnDate(b.return_date, b.admin_notes, b.effective_return_date)
      ),
      Status: b.status,
      "Total Amount":
        b.canViewPricing === false
          ? "Hidden"
          : `$${getBookingDisplayTotal(b).toFixed(2)}`,
      Paid: b.canViewPricing === false ? "Hidden" : `$${(b.deposit ?? 0).toFixed(2)}`,
      Balance:
        b.canViewPricing === false ? "Hidden" : `$${getBookingBalanceDue(b).toFixed(2)}`,
      "Payment Method": b.payment_method || "stripe",
      "Created Date": formatDate(b.created_at),
    }));
    exportToCSV(exportData, `bookings-export-${formatYyyyMmDdLocal(new Date())}`);
  }, [bookings, config.capabilities.canExportCsv]);

  const handleSelectBooking = useCallback((booking: BookingRow) => {
    setSelectedBooking(booking);
    setShowDetail(true);
  }, []);

  // Keep detail panel in sync with latest list row updates.
  useEffect(() => {
    if (!selectedBooking) return;
    const latest = bookings.find((b) => b.id === selectedBooking.id);
    if (!latest) {
      setShowDetail(false);
      setSelectedBooking(null);
      return;
    }
    if (latest !== selectedBooking) {
      setSelectedBooking(latest);
    }
  }, [bookings, selectedBooking]);

  const handleUpdateBookingInList = useCallback(
    (updated: BookingRow) => {
      mergeBookingInList(updated);
      setSelectedBooking(updated);
      detailDirtyRef.current = true;
    },
    [mergeBookingInList]
  );

  const handleUpdateStatusFromDetail = useCallback(
    async (bookingId: string, newStatus: string) => {
      const ok = await updateStatus(bookingId, newStatus);
      if (!ok) return false;
      setSelectedBooking((prev) => (prev && prev.id === bookingId ? { ...prev, status: newStatus } : prev));
      detailDirtyRef.current = true;
      return true;
    },
    [updateStatus]
  );

  const handleCloseDetail = useCallback(() => {
    setShowDetail(false);
    if (detailDirtyRef.current) {
      detailDirtyRef.current = false;
      fetchBookings();
    }
  }, [fetchBookings]);

  return (
    <>
      <AdminPageHeader
        title={config.title}
        subtitle={config.subtitle}
        backHref={config.homeHref}
        backLabel="Back to dashboard"
      />

      <AdminPageBody>
        {config.mode === "manager" && (
          <div
            className="mb-4 rounded-xl border border-blue-200 bg-blue-50 px-4 py-3 text-sm text-blue-900 flex gap-2"
            title="Manager bookings show all fleet trips; Analytics is scoped to manager-origin bookings only."
          >
            <Info className="h-5 w-5 shrink-0 text-blue-600" aria-hidden />
            <p>
              This list shows <strong>all active and upcoming fleet trips</strong>, including Turo and admin-created bookings.
              Use it for day-to-day trip management. <strong>Analytics</strong> on the manager dashboard counts only bookings you created.
            </p>
          </div>
        )}
        {success ? (
          <AdminStatusBanner type="success" message={success} onDismiss={() => setSuccess(null)} />
        ) : null}
        {error ? (
          <AdminStatusBanner type="error" message={error} onDismiss={() => setError(null)} />
        ) : null}

        {/* Today's summary is computed from the loaded list, so only show it when the
            list is not narrowed by status or search (otherwise counts would read 0). */}
        {statusFilter === "all" && !searchQuery.trim() ? (
          <TodaySummary
            todayPickups={todayPickups}
            todayReturns={todayReturns}
            overdueBookings={overdueBookings}
            paymentDueBookings={paymentDueBookings}
            onSelectBooking={handleSelectBooking}
          />
        ) : null}

        <BookingFilters
          statusFilterPreset={config.mode === "manager" ? "manager" : "admin"}
          statusFilter={statusFilter}
          onStatusChange={setStatusFilter}
          vehicleFilter={vehicleFilter}
          onVehicleChange={setVehicleFilter}
          vehicleOptions={vehicleOptions}
          searchQuery={searchQuery}
          onSearchChange={setSearchQuery}
          sortField={sortField}
          sortOrder={sortOrder}
          bookingCount={bookings.length}
          loading={loading}
          onRefresh={fetchBookings}
          onExportCSV={handleExportCSV}
          onCreateNew={() => setShowCreateForm(true)}
          selectedCount={selectedIds.size}
          onBulkConfirm={() => handleBulkUpdate("confirmed")}
          onBulkStart={() => handleBulkUpdate("active")}
          onBulkComplete={() => handleBulkUpdate("completed")}
          onBulkCancel={() => handleBulkUpdate("cancelled")}
          onBulkEmail={handleBulkEmail}
          onClearSelection={() => setSelectedIds(new Set())}
          bulkUpdating={bulkUpdating || bulkSending}
          capabilities={{
            canExportCsv: config.capabilities.canExportCsv,
            canBulkUpdate: config.capabilities.canBulkUpdate,
            canBulkEmail: config.capabilities.canBulkEmail,
            canCreateBookings: config.capabilities.canCreateBookings,
          }}
        />

        {config.capabilities.canCreateBookings && (
          <CreateBookingShell
            open={showCreateForm}
            onClose={() => { setShowCreateForm(false); setPrefillData(undefined); }}
          >
            <CreateBookingForm
              vehicles={inServiceVehicles}
              allCustomers={allCustomers}
              embeddedInSheet
              onClose={() => { setShowCreateForm(false); setPrefillData(undefined); }}
              onCreated={() => { setShowCreateForm(false); setPrefillData(undefined); fetchBookings(); }}
              onError={setError}
              onSuccess={setSuccess}
              prefillData={prefillData}
            />
          </CreateBookingShell>
        )}

        <BookingTable
          bookings={paginatedBookings}
          loading={loading && bookings.length === 0}
          selectedIds={selectedIds}
          onToggleSelect={toggleSelect}
          onToggleSelectAll={toggleSelectAll}
          onSelectBooking={handleSelectBooking}
          onUpdateStatus={handleUpdateStatusFromDetail}
          updating={updating}
          sortField={sortField}
          sortOrder={sortOrder}
          onSort={setSort}
          capabilities={{
            canSeePricingByDefault: config.mode === "admin",
          }}
        />

        <Pagination
          currentPage={currentPage}
          totalItems={bookings.length}
          pageSize={pageSize}
          onPageChange={handlePageChange}
          onPageSizeChange={handlePageSizeChange}
        />
      </AdminPageBody>

      {showDetail && selectedBooking && (
        selectedBooking.occupancy_kind === "turo" || selectedBooking.id.startsWith("turo:") ? (
          <TuroTripDetailPanel booking={selectedBooking} onClose={handleCloseDetail} />
        ) : (
          <BookingDetailPanel
            booking={selectedBooking}
            vehicles={vehicles}
            onClose={handleCloseDetail}
            onUpdateBooking={handleUpdateBookingInList}
            onUpdateStatus={handleUpdateStatusFromDetail}
            onError={setError}
            onSuccess={setSuccess}
            capabilities={{
              canSendBookingEmail: config.capabilities.canSendBookingEmail,
              canSendInvoice: config.capabilities.canSendInvoice,
              canViewAdminNotes: config.capabilities.canViewAdminNotes,
              canViewActivityTimeline: config.capabilities.canViewActivityTimeline,
              canManagePayments: config.capabilities.canManagePayments,
              canExtendBooking: config.capabilities.canExtendBooking,
              canSignAgreementInPerson: config.capabilities.canSignAgreementInPerson,
              canManageManagerFinancialAccess: config.capabilities.canManageManagerFinancialAccess,
              customerDetailsBasePath: config.customerDetailsBasePath,
              ticketsPagePath: config.ticketsPagePath,
            }}
            onStartInPersonSign={() => setInPersonSignBooking(selectedBooking)}
          />
        )
      )}

      {inPersonSignBooking && (
        <InPersonAgreementSign
          booking={inPersonSignBooking}
          vehicles={vehicles}
          onClose={() => setInPersonSignBooking(null)}
          onSigned={(fields) => {
            const updated = { ...inPersonSignBooking, ...fields };
            handleUpdateBookingInList(updated);
            if (selectedBooking?.id === inPersonSignBooking.id) {
              setSelectedBooking(updated);
            }
            setSuccess("Rental agreement signed in person.");
          }}
        />
      )}
    </>
  );
}
