"use client";

import React, { useEffect, useState } from "react";
import Link from "next/link";
import { adminFetch } from "@/lib/utils/admin-fetch";
import { useAutoToast } from "@/lib/hooks/useAutoToast";
import type { VehicleListItem, BookingDbRow } from "@/lib/types";
import {
  Ticket,
  Plus,
  Check,
  Car,
  Calendar,
  AlertCircle,
  RefreshCw,
  MapPin,
  Upload,
  Printer,
} from "lucide-react";
import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { AdminPageBody, AdminPageHeader } from "@/components/admin/admin-shell";
import { Pagination, usePagination } from "@/components/ui/pagination";
import { formatDate } from "@/lib/utils/date-helpers";
import { logger } from "@/lib/utils/logger";
import { getStaffVehicleDetailsHref } from "@/lib/admin/staff-vehicle-links";
import { adminPanelConfig, type StaffPanelConfig } from "@/lib/admin/staff-panel-config";
import { STATUS_COLORS, TYPE_COLORS, type TicketRecord } from "./tickets-shared";
import {
  TicketDetailView,
  TicketEditPanel,
  TicketForm,
  type TicketFormState,
} from "./ticket-detail-panel";
import { RecordsHubTabs } from "./records-hub-tabs";
import { TicketImportPanel } from "./ticket-import-panel";
import { RecordsHubSubnav } from "./records-hub-subnav";
import { RecordsHubChip, RecordsHubChipGroup, RecordsHubHeroStats, RecordsHubRecordRow } from "./records-hub-list";
import type { TuroTripOption } from "@/components/admin/trip-association-select";
import type { TripAssociation } from "@/lib/documents/trip-association";
import { formatYyyyMmDdLocal } from "@/lib/utils/booking-dates";
import {
  draftsFromLineItems,
  draftsToLineItems,
  emptyDocumentLineDraft,
  type DocumentLineItemDraft,
} from "@/components/admin/document-line-items-editor";
import { readApiJson } from "@/lib/utils/read-api-json";

type Vehicle = VehicleListItem;
type Booking = BookingDbRow;

const emptyForm = (): TicketFormState => ({
  bookingId: "",
  blockedDateId: "",
  vehicleId: "",
  licensePlate: "",
  // Almost every ticket a rental fleet receives is a parking ticket mailed to the owner.
  ticketType: "parking",
  violationDate: formatYyyyMmDdLocal(new Date()),
  state: "NJ",
  municipality: "",
  courtId: "",
  prefix: "",
  ticketNumber: "",
  amountDue: "",
  status: "unpaid",
  notes: "",
});

export function TicketsMainTab({
  panelConfig = adminPanelConfig,
}: {
  panelConfig?: StaffPanelConfig;
}) {
  const panelBase = panelConfig.panelBase;
  const [tickets, setTickets] = useState<TicketRecord[]>([]);
const [vehicles, setVehicles] = useState<Vehicle[]>([]);
const [bookings, setBookings] = useState<Booking[]>([]);
const [turoTrips, setTuroTrips] = useState<TuroTripOption[]>([]);
const [lineDrafts, setLineDrafts] = useState<DocumentLineItemDraft[]>([emptyDocumentLineDraft()]);
const [loading, setLoading] = useState(true);
const { error, setError, success, setSuccess } = useAutoToast();
const [statusFilter, setStatusFilter] = useState<"all" | "unpaid" | "paid" | "disputed" | "dismissed">("all");
const [typeFilter, setTypeFilter] = useState<"all" | "traffic" | "parking">("all");
const [printFilter, setPrintFilter] = useState<"all" | "printed" | "not_printed">("all");
const [noTripOnly, setNoTripOnly] = useState(false);
const [adding, setAdding] = useState(false);
const [importing, setImporting] = useState(false);
const canImport = panelBase === "/admin";
const [selectedTicket, setSelectedTicket] = useState<TicketRecord | null>(null);
const [editMode, setEditMode] = useState(false);
const [deleteConfirm, setDeleteConfirm] = useState<string | null>(null);
const [isSubmitting, setIsSubmitting] = useState(false);
const [isDeleting, setIsDeleting] = useState(false);
const { currentPage, pageSize, handlePageChange, handlePageSizeChange, resetPage, paginateArray } = usePagination(10);

const [form, setForm] = useState<TicketFormState>(emptyForm);
const [ticketFile, setTicketFile] = useState<File | null>(null);

const fetchData = async (silent = false) => {
  if (!silent) setLoading(true);
  setError(null);
  try {
    const [ticketsResult, vehiclesResult, bookingsResult, blockedResult] = await Promise.allSettled([
      adminFetch("/api/admin/tickets"),
      adminFetch("/api/admin/vehicles"),
      adminFetch("/api/admin/bookings"),
      adminFetch("/api/admin/blocked-dates?scope=visible"),
    ]);

    let allFailed = true;

    if (ticketsResult.status === "fulfilled" && ticketsResult.value.ok) {
      const ticketsData = await ticketsResult.value.json();
      setTickets(ticketsData.data || []);
      allFailed = false;
    } else if (ticketsResult.status === "rejected") {
      logger.error("Tickets fetch rejected:", ticketsResult.reason);
    }

    if (vehiclesResult.status === "fulfilled" && vehiclesResult.value.ok) {
      const vehiclesData = await vehiclesResult.value.json();
      setVehicles(vehiclesData.data || []);
      allFailed = false;
    } else if (vehiclesResult.status === "rejected") {
      logger.error("Vehicles fetch rejected:", vehiclesResult.reason);
    }

    if (bookingsResult.status === "fulfilled" && bookingsResult.value.ok) {
      const bookingsData = await bookingsResult.value.json();
      setBookings(bookingsData.data || []);
      allFailed = false;
    } else if (bookingsResult.status === "rejected") {
      logger.error("Bookings fetch rejected:", bookingsResult.reason);
    }

    if (blockedResult.status === "fulfilled" && blockedResult.value.ok) {
      const blockedData = await blockedResult.value.json();
      const rows = (blockedData.data || []) as {
        id: string;
        vehicle_id?: string | null;
        start_date: string;
        source?: string;
        reason?: string;
        location?: string;
      }[];
      setTuroTrips(
        rows
          .filter((r) => r.source === "turo-email")
          .slice(0, 200)
          .map((r) => ({
            id: r.id,
            label: `Turo — ${r.reason || r.location || "Trip"} (${r.start_date})`,
            vehicleId: r.vehicle_id ?? null,
          }))
      );
    }

    if (allFailed) {
      setError("Failed to load tickets and related data");
    }
  } catch (err) {
    logger.error("Error fetching tickets:", err);
    setError(err instanceof Error ? err.message : "Failed to load tickets");
  } finally {
    setLoading(false);
  }
};

useEffect(() => {
  fetchData();
}, []);

const resetForm = () => {
  setForm(emptyForm());
  setTicketFile(null);
  setLineDrafts([emptyDocumentLineDraft()]);
};

const populateFormFromTicket = (t: TicketRecord) => {
  setTicketFile(null);
  setForm({
    bookingId: t.bookingId || "",
    blockedDateId: t.blockedDateId || "",
    vehicleId: t.vehicleId || "",
    licensePlate: t.licensePlate,
    ticketType: t.ticketType,
    violationDate: t.violationDate,
    state: t.state,
    municipality: t.municipality,
    courtId: t.courtId,
    prefix: t.prefix,
    ticketNumber: t.ticketNumber,
    amountDue: String(t.amountDue),
    status: t.status,
    notes: t.notes,
  });
  setLineDrafts(draftsFromLineItems(t.lineItems || []));
};

const handleTripChange = (trip: TripAssociation) => {
  setForm((f) => ({
    ...f,
    bookingId: trip.bookingId || "",
    blockedDateId: trip.blockedDateId || "",
  }));
  // The trip decides the vehicle, and the vehicle decides the plate.
  const vehicleId = trip.bookingId
    ? bookings.find((b) => b.id === trip.bookingId)?.vehicle_id
    : trip.blockedDateId
      ? turoTrips.find((t) => t.id === trip.blockedDateId)?.vehicleId
      : null;
  if (vehicleId) {
    const plate = (vehicles.find((v) => v.id === vehicleId) as { licensePlate?: string } | undefined)?.licensePlate || "";
    setForm((f) => ({ ...f, vehicleId, licensePlate: plate || f.licensePlate }));
  }
};

/** Uploads the ticket scan as citation evidence so it lands in the court packet. */
const uploadTicketFile = async (ticketId: string): Promise<boolean> => {
  if (!ticketFile) return true;
  const fd = new FormData();
  fd.append("file", ticketFile);
  fd.append("kind", "citation");
  fd.append("ticketId", ticketId);
  const res = await adminFetch("/api/admin/tickets/evidence", { method: "POST", body: fd, timeoutMs: 60000 });
  const j = await res.json().catch(() => null);
  if (!res.ok || !j?.success) {
    setError(`Ticket saved, but the ticket file did not upload: ${j?.message || "upload failed"}. Add it from the Dispute packet section.`);
    return false;
  }
  setTicketFile(null);
  return true;
};

const handleCreate = async () => {
  if (!form.violationDate) {
    setError("Violation date is required");
    return;
  }
  const parsedAmount = parseFloat(form.amountDue);
  if (isNaN(parsedAmount) || parsedAmount < 0) {
    setError("Amount due must be a non-negative number");
    return;
  }
  try {
    setIsSubmitting(true);
    let customerId = "";
    if (form.bookingId) {
      const booking = bookings.find((b) => b.id === form.bookingId);
      if (booking) customerId = booking.customer_id ?? "";
    }

    const res = await adminFetch("/api/admin/tickets", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        ...form,
        customerId: customerId || null,
        amountDue: parseFloat(form.amountDue) || 0,
        lineItems: draftsToLineItems(lineDrafts),
      }),
    });
    const created = await readApiJson(res);
    if (!created.success) throw new Error(created.message || "Failed to create ticket");
    if (created.data?.id) await uploadTicketFile(created.data.id);
    resetForm();
    setAdding(false);
    fetchData();
  } catch (err) {
    logger.error("Error creating ticket:", err);
    setError(err instanceof Error && err.message ? err.message : "Failed to create ticket");
  } finally {
    setIsSubmitting(false);
  }
};

const handleUpdate = async () => {
  if (!selectedTicket) return;
  setIsSubmitting(true);
  try {
    let customerId = selectedTicket.customerId || "";
    if (form.bookingId) {
      const booking = bookings.find((b) => b.id === form.bookingId);
      if (booking) customerId = booking.customer_id ?? "";
    }

    const parsedAmount = parseFloat(form.amountDue);
    if (isNaN(parsedAmount) || parsedAmount < 0) {
      setError("Amount due must be a non-negative number");
      setIsSubmitting(false);
      return;
    }

    const res = await adminFetch("/api/admin/tickets", {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        id: selectedTicket.id,
        ...form,
        customerId: customerId || null,
        amountDue: parsedAmount,
        lineItems: draftsToLineItems(lineDrafts),
      }),
    });
    const updated = await readApiJson(res);
    if (!updated.success) throw new Error(updated.message || "Failed to update ticket");
    await uploadTicketFile(selectedTicket.id);
    setTicketFile(null);
    setEditMode(false);
    setSelectedTicket(null);
    fetchData();
  } catch (err) {
    logger.error("Error updating ticket:", err);
    setError(err instanceof Error && err.message ? err.message : "Failed to update ticket");
  } finally {
    setIsSubmitting(false);
  }
};

const handleDelete = async (id: string) => {
  setIsDeleting(true);
  try {
    const res = await adminFetch(`/api/admin/tickets?id=${id}`, { method: "DELETE" });
    const deleted = await readApiJson(res);
    if (!deleted.success) throw new Error(deleted.message || "Failed to delete ticket");
    setDeleteConfirm(null);
    setSelectedTicket(null);
    fetchData();
  } catch (err) {
    logger.error("Error deleting ticket:", err);
    setError(err instanceof Error && err.message ? err.message : "Failed to delete ticket");
  } finally {
    setIsDeleting(false);
  }
};

useEffect(() => { resetPage(); }, [statusFilter, typeFilter, noTripOnly, printFilter, resetPage]);

const hasTrip = (t: TicketRecord) => Boolean(t.bookingId || t.blockedDateId);
const noTripCount = tickets.filter((t) => !hasTrip(t)).length;
const printedCount = tickets.filter((t) => t.packetPrintedAt).length;

const filtered = tickets.filter((t) => {
  if (statusFilter !== "all" && t.status !== statusFilter) return false;
  if (typeFilter !== "all" && t.ticketType !== typeFilter) return false;
  if (noTripOnly && hasTrip(t)) return false;
  if (printFilter === "printed" && !t.packetPrintedAt) return false;
  if (printFilter === "not_printed" && t.packetPrintedAt) return false;
  return true;
});

const statusCounts = {
  all: tickets.length,
  unpaid: tickets.filter((t) => t.status === "unpaid").length,
  paid: tickets.filter((t) => t.status === "paid").length,
  disputed: tickets.filter((t) => t.status === "disputed").length,
  dismissed: tickets.filter((t) => t.status === "dismissed").length,
};

const totalUnpaid = tickets
  .filter((t) => t.status === "unpaid")
  .reduce((s, t) => s + (t.amountDue ?? 0), 0);

const totalAll = tickets.reduce((s, t) => s + (t.amountDue ?? 0), 0);

if (selectedTicket && !editMode) {
  return (
    <TicketDetailView
      ticket={selectedTicket}
      panelBase={panelBase}
      deleteConfirm={deleteConfirm}
      isDeleting={isDeleting}
      onBack={() => setSelectedTicket(null)}
      onEdit={() => {
        populateFormFromTicket(selectedTicket);
        setEditMode(true);
      }}
      onPrintedChange={(at) => {
        const patch = (t: TicketRecord) => (t.id === selectedTicket.id ? { ...t, packetPrintedAt: at } : t);
        setSelectedTicket((t) => (t ? patch(t) : t));
        setTickets((list) => list.map(patch));
      }}
      onDeleteConfirm={() => setDeleteConfirm(selectedTicket.id)}
      onDeleteCancel={() => setDeleteConfirm(null)}
      onDelete={() => handleDelete(selectedTicket.id)}
    />
  );
}

if (selectedTicket && editMode) {
  return (
    <TicketEditPanel
      form={form}
      setForm={setForm}
      bookings={bookings}
      vehicles={vehicles}
      turoTrips={turoTrips}
      lineDrafts={lineDrafts}
      onLineDraftsChange={setLineDrafts}
      onTripChange={handleTripChange}
      ticketFile={ticketFile}
      onTicketFileChange={setTicketFile}
      onSubmit={handleUpdate}
      onCancel={() => {
        setEditMode(false);
        setSelectedTicket(null);
      }}
      isSubmitting={isSubmitting}
    />
  );
}

if (loading) {
  return (
    <AdminPageBody>
      <div className="flex items-center justify-center py-20">
        <RefreshCw className="h-8 w-8 animate-spin text-violet-600" />
      </div>
    </AdminPageBody>
  );
}

return (
  <>
    <AdminPageHeader
      title="Tickets & billing"
      subtitle="Traffic & parking violations linked to trips"
      actions={
        <>
          <Button
            onClick={() => fetchData()}
            variant="outline"
            size="sm"
            className="page-hero-btn-outline"
          >
            <RefreshCw className={`h-4 w-4 mr-1 ${loading ? "animate-spin" : ""}`} />
            Refresh
          </Button>
          {canImport && (
            <Button
              onClick={() => { setAdding(false); setImporting(true); }}
              size="sm"
              className="bg-white text-violet-900 hover:bg-violet-50"
            >
              <Upload className="h-4 w-4 mr-1" />
              Upload notice
            </Button>
          )}
          <Button
            onClick={() => { resetForm(); setAdding(true); }}
            size="sm"
            variant="outline"
            className="page-hero-btn-outline"
          >
            <Plus className="h-4 w-4 mr-1" />
            New ticket
          </Button>
        </>
      }
    >
      <RecordsHubTabs panelBase={panelBase} className="mt-4 max-lg:hidden" />
      <RecordsHubHeroStats
        stats={[
          { value: tickets.length, label: "Total Tickets" },
          { value: statusCounts.unpaid, label: "Unpaid", valueClassName: "text-red-300" },
          { value: `$${totalUnpaid.toLocaleString()}`, label: "Outstanding Amount" },
          { value: `$${totalAll.toLocaleString()}`, label: "Total Amount" },
        ]}
      />
    </AdminPageHeader>

    <AdminPageBody>
      <RecordsHubSubnav panelBase={panelBase} />
      {success && (
        <div className="mb-6 flex items-center gap-2 bg-green-50 border border-green-200 rounded-lg px-4 py-3 text-sm text-green-700">
          <Check className="h-4 w-4 shrink-0" />
          {success}
        </div>
      )}
      {error && (
        <div className="mb-6 flex items-center gap-2 bg-red-50 border border-red-200 rounded-lg px-4 py-3 text-sm text-red-700">
          <AlertCircle className="h-4 w-4 shrink-0" />
          {error}
        </div>
      )}

      {importing && (
        <TicketImportPanel
          bookings={bookings}
          turoTrips={turoTrips}
          onClose={() => setImporting(false)}
          onSaved={() => fetchData(true)}
        />
      )}

      {adding && (
        <div className="mb-6">
          <h2 className="text-lg font-bold text-ink mb-3">New Ticket</h2>
          <TicketForm
            form={form}
            setForm={setForm}
            bookings={bookings}
            vehicles={vehicles}
            turoTrips={turoTrips}
            lineDrafts={lineDrafts}
            onLineDraftsChange={setLineDrafts}
            onTripChange={handleTripChange}
            ticketFile={ticketFile}
            onTicketFileChange={setTicketFile}
            onSubmit={handleCreate}
            onCancel={() => {
              setAdding(false);
              resetForm();
            }}
            isEdit={false}
            isSubmitting={isSubmitting}
          />
        </div>
      )}

      <div className="flex flex-wrap gap-2 mb-4">
        <RecordsHubChipGroup>
          {(["all", "unpaid", "paid", "disputed", "dismissed"] as const).map((s) => (
            <RecordsHubChip key={s} active={statusFilter === s} onClick={() => setStatusFilter(s)}>
              {s} ({statusCounts[s]})
            </RecordsHubChip>
          ))}
        </RecordsHubChipGroup>
        <RecordsHubChipGroup>
          {(["all", "traffic", "parking"] as const).map((t) => (
            <RecordsHubChip key={t} active={typeFilter === t} onClick={() => setTypeFilter(t)}>
              {t}
            </RecordsHubChip>
          ))}
        </RecordsHubChipGroup>
        <RecordsHubChipGroup>
          <RecordsHubChip active={noTripOnly} onClick={() => setNoTripOnly((v) => !v)}>
            no trip ({noTripCount})
          </RecordsHubChip>
        </RecordsHubChipGroup>
        <RecordsHubChipGroup>
          <RecordsHubChip active={printFilter === "printed"} onClick={() => setPrintFilter((v) => (v === "printed" ? "all" : "printed"))}>
            printed ({printedCount})
          </RecordsHubChip>
          <RecordsHubChip active={printFilter === "not_printed"} onClick={() => setPrintFilter((v) => (v === "not_printed" ? "all" : "not_printed"))}>
            not printed ({tickets.length - printedCount})
          </RecordsHubChip>
        </RecordsHubChipGroup>
      </div>

      {filtered.length === 0 ? (
        <Card>
          <CardContent className="p-12 text-center">
            <Ticket className="h-12 w-12 text-gray-300 mx-auto mb-3" />
            <p className="text-ink-dim font-medium">No tickets found</p>
            <p className="text-sm text-ink-dim mt-1">
              {tickets.length === 0
                ? "Add your first ticket to start tracking violations"
                : "Try adjusting your filters"}
            </p>
            {tickets.length === 0 && (
              <Button
                onClick={() => { resetForm(); setAdding(true); }}
                className="mt-4"
              >
                <Plus className="h-4 w-4 mr-2" />
                Add First Ticket
              </Button>
            )}
          </CardContent>
        </Card>
      ) : (
        <>
        <div className="space-y-2">
          {paginateArray(filtered).map((t) => (
            <RecordsHubRecordRow
              key={t.id}
              onClick={() => setSelectedTicket(t)}
              icon={t.ticketType === "traffic" ? <Car className="h-5 w-5" /> : <MapPin className="h-5 w-5" />}
              iconClassName={t.ticketType === "traffic" ? "bg-blue-100 text-blue-600" : "bg-violet-100 text-violet-600"}
              title={
                t.prefix && t.ticketNumber
                  ? `${t.prefix}-${t.ticketNumber}`
                  : t.ticketType === "traffic" ? "Traffic Violation" : "Parking Violation"
              }
              badges={
                <>
                  <Badge className={`text-xs ${TYPE_COLORS[t.ticketType]}`}>{t.ticketType}</Badge>
                  <Badge className={`text-xs border ${STATUS_COLORS[t.status]}`}>{t.status}</Badge>
                  {t.packetPrintedAt && <Badge className="text-xs border bg-green-50 text-green-700 border-green-200"><Printer className="h-3 w-3 mr-1" />printed</Badge>}
                </>
              }
              meta={
                <>
                  {t.municipality && <span className="flex items-center gap-0.5"><MapPin className="h-3 w-3" />{t.municipality}{t.state ? `, ${t.state}` : ""}</span>}
                  <span className="flex items-center gap-0.5"><Calendar className="h-3 w-3" />{formatDate(t.violationDate)}</span>
                  {t.vehicleName && (
                    <span className="flex items-center gap-0.5">
                      <Car className="h-3 w-3" />
                      {t.vehicleId ? (
                        <Link
                          href={getStaffVehicleDetailsHref(t.vehicleId, panelBase)}
                          className="hover:text-violet-700 hover:underline"
                          onClick={(e) => e.stopPropagation()}
                        >
                          {t.vehicleName}
                        </Link>
                      ) : (
                        t.vehicleName
                      )}
                    </span>
                  )}
                  {t.customerName && <span>Driver: {t.customerName}</span>}
                  {t.licensePlate && <span className="font-mono">{t.licensePlate}</span>}
                </>
              }
              trailing={
                <p className={`text-lg font-bold ${t.status === "unpaid" ? "text-red-600" : t.status === "paid" ? "text-green-600" : "text-ink-muted"}`}>
                  ${t.amountDue.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                </p>
              }
            />
          ))}
        </div>
        <Pagination
          currentPage={currentPage}
          totalItems={filtered.length}
          pageSize={pageSize}
          onPageChange={handlePageChange}
          onPageSizeChange={handlePageSizeChange}
        />
        </>
      )}
      </AdminPageBody>
    </>
  );
}
