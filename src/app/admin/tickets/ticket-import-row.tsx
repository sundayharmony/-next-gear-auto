"use client";

import React from "react";
import { AlertTriangle, CheckCircle2, FileText, Link2, RefreshCw } from "lucide-react";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Select } from "@/components/ui/select";
import { DatePicker } from "@/components/ui/date-picker";
import { TripAssociationSelect, type TuroTripOption } from "@/components/admin/trip-association-select";
import type { BookingDbRow } from "@/lib/types";
import type { TripAssociation } from "@/lib/documents/trip-association";
import { findCourtByCode } from "@/lib/disputes/court-codes";
import type { ImportedTicket } from "@/lib/tickets/notice-import";
import type { TripCandidate } from "@/lib/tickets/trip-match";
import type { ImportRow } from "./ticket-import-client";

const fieldLabel = "text-[11px] font-semibold uppercase tracking-wide text-gray-500 block mb-0.5";

function tripText(t: TripCandidate): string {
  return `${t.label}${t.vehicleName ? ` · ${t.vehicleName}` : ""} · ${t.start} → ${t.end}`;
}

export function TicketImportRow({
  row,
  onChange,
  onRecheck,
  onViewPages,
  bookings,
  turoTrips,
  busy,
}: {
  row: ImportRow;
  onChange: (next: ImportRow) => void;
  onRecheck: () => void;
  onViewPages: () => void;
  bookings: BookingDbRow[];
  turoTrips: TuroTripOption[];
  busy: boolean;
}) {
  const t = row.ticket;
  const setTicket = (patch: Partial<ImportedTicket>) => onChange({ ...row, ticket: { ...t, ...patch } });
  const pick = (trip: TripCandidate | null) => onChange({ ...row, trip, keepExistingTrip: false });
  const label = [t.courtId, t.prefix, t.ticketNumber].filter(Boolean).join("-") || "Ticket";
  const linked = row.keepExistingTrip || row.trip;
  const m = row.match;

  const manualPick = (a: TripAssociation) => {
    if (a.bookingId) {
      const b = bookings.find((x) => x.id === a.bookingId);
      pick(b ? {
        kind: "booking", id: b.id, vehicleId: b.vehicle_id, vehicleName: b.vehicleName || "", label: b.customer_name,
        customerId: b.customer_id ?? null, start: b.pickup_date, end: b.return_date, startTime: null, endTime: null,
        state: "live", status: b.status,
      } : null);
    } else if (a.blockedDateId) {
      const r = turoTrips.find((x) => x.id === a.blockedDateId);
      pick(r ? {
        kind: "turo", id: r.id, vehicleId: r.vehicleId ?? null, vehicleName: "", label: r.label, customerId: null,
        start: "", end: "", startTime: null, endTime: null, state: "live", status: "turo",
      } : null);
    } else pick(null);
  };

  return (
    <div className={`rounded-xl border bg-white p-4 ${row.include ? "border-gray-200" : "border-gray-100 opacity-60"}`}>
      <div className="flex flex-wrap items-center gap-2">
        <label className="flex items-center gap-2 font-semibold text-gray-900">
          <input
            type="checkbox"
            checked={row.include}
            onChange={(e) => onChange({ ...row, include: e.target.checked })}
            className="h-4 w-4"
          />
          <span className="font-mono">{label}</span>
        </label>
        <Badge className={row.existing ? "bg-blue-100 text-blue-700" : "bg-green-100 text-green-700"}>
          {row.existing ? "Already in tickets: will update" : "New ticket"}
        </Badge>
        {t.crossedOut && <Badge className="bg-gray-100 text-gray-600">Crossed out on notice</Badge>}
        <button type="button" onClick={onViewPages} className="ml-auto flex items-center gap-1 text-xs text-purple-700 hover:underline">
          <FileText className="h-3.5 w-3.5" />
          Page{t.pages.length > 1 ? "s" : ""} {t.pages.join(", ")}
        </button>
      </div>

      <div className="mt-3 grid grid-cols-2 gap-2 sm:grid-cols-4 lg:grid-cols-8">
        <div>
          <span className={fieldLabel}>Court ID</span>
          <Input
            value={t.courtId}
            onChange={(e) => {
              const courtId = e.target.value;
              const court = findCourtByCode(courtId);
              setTicket({ courtId, municipality: court?.municipality ?? t.municipality });
            }}
          />
        </div>
        <div className="col-span-1 lg:col-span-2">
          <span className={fieldLabel}>Municipality</span>
          <Input value={t.municipality} onChange={(e) => setTicket({ municipality: e.target.value })} />
        </div>
        <div>
          <span className={fieldLabel}>Prefix</span>
          <Input value={t.prefix} onChange={(e) => setTicket({ prefix: e.target.value })} />
        </div>
        <div>
          <span className={fieldLabel}>Ticket #</span>
          <Input value={t.ticketNumber} onChange={(e) => setTicket({ ticketNumber: e.target.value })} />
        </div>
        <div>
          <span className={fieldLabel}>Violation date</span>
          <DatePicker value={t.violationDate} onChange={(v) => setTicket({ violationDate: v })} />
        </div>
        <div>
          <span className={fieldLabel}>Plate</span>
          <Input value={t.plate} placeholder="none" onChange={(e) => setTicket({ plate: e.target.value.toUpperCase() })} />
        </div>
        <div>
          <span className={fieldLabel}>Amount</span>
          <Input
            type="number"
            step="0.01"
            value={t.amountDue ?? ""}
            placeholder="not shown"
            onChange={(e) => setTicket({ amountDue: e.target.value === "" ? null : Number(e.target.value) })}
          />
        </div>
      </div>
      <div className="mt-2 flex flex-wrap items-center gap-2 text-xs text-gray-600">
        <Select
          value={t.ticketType}
          onChange={(e) => setTicket({ ticketType: e.target.value as ImportedTicket["ticketType"] })}
          className="h-8 w-28 text-xs"
        >
          <option value="parking">Parking</option>
          <option value="traffic">Traffic</option>
        </Select>
        {(t.violationCode || t.description) && <span>{[t.violationCode, t.description].filter(Boolean).join(" · ")}</span>}
        {t.violationTime && <span>at {t.violationTime}</span>}
        {t.notices[0]?.courtDate && <span>Court {t.notices[0].courtDate} {t.notices[0].courtTime}</span>}
      </div>

      <div className={`mt-3 rounded-lg p-3 text-sm ${linked ? "bg-green-50" : "bg-amber-50"}`}>
        {row.keepExistingTrip ? (
          <p className="flex items-center gap-1.5 text-green-800">
            <CheckCircle2 className="h-4 w-4 shrink-0" />
            Keeps the trip already linked on this ticket.
          </p>
        ) : row.trip ? (
          <p className="flex items-center gap-1.5 text-green-800">
            <CheckCircle2 className="h-4 w-4 shrink-0" />
            Trip: {tripText(row.trip)}
            <button type="button" className="ml-2 text-xs text-gray-500 underline" onClick={() => pick(null)}>unlink</button>
          </p>
        ) : (
          <p className="flex items-center gap-1.5 text-amber-900">
            <AlertTriangle className="h-4 w-4 shrink-0" />
            {m.message}
          </p>
        )}
        {!row.keepExistingTrip && !row.trip && (m.candidates.length > 0 || m.nearMisses.length > 0) && (
          <ul className="mt-2 space-y-1">
            {m.candidates.map((c) => (
              <li key={`c-${c.kind}-${c.id}`} className="flex flex-wrap items-center gap-2 text-gray-800">
                <Button size="sm" variant="outline" className="h-7 px-2 text-xs" onClick={() => pick(c)}>
                  <Link2 className="mr-1 h-3 w-3" />Link
                </Button>
                {tripText(c)}
              </li>
            ))}
            {m.nearMisses.map((n) => (
              <li key={`n-${n.trip.kind}-${n.trip.id}`} className="flex flex-wrap items-center gap-2 text-gray-700">
                <Button size="sm" variant="outline" className="h-7 px-2 text-xs" onClick={() => pick(n.trip)}>
                  <Link2 className="mr-1 h-3 w-3" />Link anyway
                </Button>
                <span>{tripText(n.trip)}</span>
                <span className="text-xs text-amber-800">({n.reason})</span>
              </li>
            ))}
          </ul>
        )}
        {!row.keepExistingTrip && (
          <div className="mt-2 flex flex-wrap items-center gap-2">
            <TripAssociationSelect
              value={{
                bookingId: row.trip?.kind === "booking" ? row.trip.id : null,
                blockedDateId: row.trip && row.trip.kind !== "booking" ? row.trip.id : null,
              }}
              onChange={manualPick}
              bookings={bookings}
              turoTrips={turoTrips}
              className="h-8 max-w-md text-xs"
            />
            <Button size="sm" variant="outline" className="h-8 text-xs" onClick={onRecheck} disabled={busy}>
              <RefreshCw className="mr-1 h-3 w-3" />Re-check trip
            </Button>
          </div>
        )}
      </div>
      {row.result && (
        <p className={`mt-2 text-sm ${row.result.ok ? "text-green-700" : "text-red-700"}`}>{row.result.message}</p>
      )}
    </div>
  );
}
