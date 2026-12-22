"use client";

import { useEffect, useMemo, useState } from "react";
import { Loader2 } from "lucide-react";
import { adminFetch } from "@/lib/utils/admin-fetch";
import { fetchAllPages } from "@/lib/utils/fetch-all-pages";
import { staffQueryFetcher } from "@/lib/hooks/use-staff-query";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { DatePicker } from "@/components/ui/date-picker";
import { AdminCard } from "@/components/admin/admin-shell";
import { DocumentLineItemsEditor } from "@/components/admin/document-line-items-editor";
import { defaultInvoiceDueDate } from "@/lib/invoices/invoice-due-date";
import { emptyDraft, parseDraftLines, type DraftLine } from "./invoice-types";

type BookingOption = {
  id: string;
  customer_name?: string | null;
  customer_email?: string | null;
  pickup_date?: string | null;
  return_date?: string | null;
};

export function InvoiceCreateForm({
  onCancel,
  onCreated,
  onError,
}: {
  onCancel: () => void;
  onCreated: (invoiceId: string, existed: boolean) => void;
  onError: (message: string) => void;
}) {
  const [bookings, setBookings] = useState<BookingOption[]>([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [query, setQuery] = useState("");
  const [bookingId, setBookingId] = useState("");
  const [dueDate, setDueDate] = useState(defaultInvoiceDueDate());
  const [drafts, setDrafts] = useState<DraftLine[]>([emptyDraft()]);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        // All pages: the plain request returns only the newest bookings, so older trips couldn't be found.
        const rows = await fetchAllPages(
          (page) => staffQueryFetcher<BookingOption[]>(`/api/admin/bookings?limit=500&page=${page}`),
          500
        );
        if (!cancelled) setBookings(rows);
      } catch (err) {
        if (!cancelled) onError((err instanceof Error && err.message) || "Could not load bookings");
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [onError]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    const rows = q
      ? bookings.filter((b) =>
          `${b.customer_name || ""} ${b.customer_email || ""} ${b.id}`.toLowerCase().includes(q),
        )
      : bookings;
    return rows.slice(0, 40);
  }, [bookings, query]);

  const create = async () => {
    if (!bookingId) {
      onError("Select a booking to invoice");
      return;
    }
    setSaving(true);
    try {
      const res = await adminFetch("/api/admin/invoices", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          bookingId,
          dueDate,
          additionalLineItems: parseDraftLines(drafts),
        }),
      });
      const json = await res.json();
      if (!res.ok || !json.success) {
        onError(json.message || "Could not create invoice");
        return;
      }
      onCreated(json.data.id as string, Boolean(json.existed));
    } catch {
      onError("Could not create invoice");
    } finally {
      setSaving(false);
    }
  };

  return (
    <AdminCard className="space-y-4 max-w-5xl">
      <div>
        <h2 className="text-lg font-semibold text-ink">New invoice</h2>
        <p className="text-sm text-ink-dim mt-1">
          Each booking has one invoice. Line items you add are what get billed — the trip balance is not included unless you add it as a line. Creating one for a booking that already has an invoice opens that invoice so you can edit and send it.
        </p>
      </div>
      <div>
        <label className="text-xs font-semibold uppercase text-ink-dim block mb-1">Find booking</label>
        <Input
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Search customer, email, or booking id"
        />
      </div>
      {loading ? (
        <p className="text-sm text-ink-dim">Loading bookings…</p>
      ) : (
        <div className="max-h-56 overflow-y-auto border border-hairline rounded-lg divide-y">
          {filtered.length === 0 ? (
            <p className="p-3 text-sm text-ink-dim">No bookings match.</p>
          ) : (
            filtered.map((b) => (
              <button
                key={b.id}
                type="button"
                onClick={() => setBookingId(b.id)}
                className={`w-full text-left px-3 py-2 text-sm ${
                  bookingId === b.id ? "bg-violet-50" : "hover:bg-fill-subtle"
                }`}
              >
                <span className="font-medium text-ink">{b.customer_name || "Customer"}</span>
                <span className="text-ink-dim"> · {b.pickup_date || "—"} → {b.return_date || "—"}</span>
                <span className="block text-xs text-ink-dim font-mono">{b.id}</span>
              </button>
            ))
          )}
        </div>
      )}
      <div className="max-w-xs">
        <label className="text-xs font-semibold uppercase text-ink-dim block mb-1">Due date</label>
        <DatePicker value={dueDate} onChange={setDueDate} />
      </div>
      <DocumentLineItemsEditor drafts={drafts} onChange={setDrafts} showCreditToggle />
      <div className="flex flex-wrap gap-2">
        <Button onClick={() => void create()} disabled={saving || !bookingId}>
          {saving ? <Loader2 className="h-4 w-4 animate-spin mr-2" /> : null}
          Create invoice
        </Button>
        <Button variant="outline" onClick={onCancel} disabled={saving}>
          Cancel
        </Button>
      </div>
    </AdminCard>
  );
}
