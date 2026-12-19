"use client";

import React, { useRef, useState } from "react";
import { AlertCircle, CheckCircle2, Loader2, Upload, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import type { BookingDbRow } from "@/lib/types";
import type { TuroTripOption } from "@/components/admin/trip-association-select";
import {
  loadUploads,
  matchTickets,
  pagesToPdf,
  readAllPages,
  readerMode,
  rowFromMatch,
  saveRow,
  type ImportRow,
  type LoadedUpload,
  type ReaderMode,
} from "./ticket-import-client";
import { TicketImportRow } from "./ticket-import-row";

type Phase = "pick" | "reading" | "review" | "saving" | "done";

/**
 * Upload court notices or tickets (PDF scans or photos, any number of pages). Claude reads
 * every page, each ticket is matched to an existing ticket and to the trip by plate + date,
 * and staff review the filled rows before one Save.
 */
export function TicketImportPanel({
  bookings,
  turoTrips,
  onClose,
  onSaved,
}: {
  bookings: BookingDbRow[];
  turoTrips: TuroTripOption[];
  onClose: () => void;
  onSaved: () => void;
}) {
  const [phase, setPhase] = useState<Phase>("pick");
  const [progress, setProgress] = useState({ done: 0, total: 0 });
  const [rows, setRows] = useState<ImportRow[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [warning, setWarning] = useState<string | null>(null);
  const [busyKey, setBusyKey] = useState<string | null>(null);
  const [mode, setMode] = useState<ReaderMode>("free");
  const upload = useRef<LoadedUpload | null>(null);

  const start = async (files: File[]) => {
    if (!files.length) return;
    setError(null);
    setWarning(null);
    setPhase("reading");
    try {
      const [loaded, m] = await Promise.all([loadUploads(files), readerMode()]);
      upload.current = loaded;
      setMode(m);
      const { group, failedPages, unreadableRows } = await readAllPages(loaded, m, (done, total) => setProgress({ done, total }));
      if (!group.tickets.length) {
        throw new Error(failedPages.length === loaded.pageCount
          ? "The text reader could not open the scan. Try the upload again, or save it as a PDF or JPEG photo."
          : "No ticket numbers were found in the upload.");
      }
      const matches = await matchTickets(group.tickets);
      const byKey = new Map(matches.map((m) => [m.key, m]));
      setRows(group.tickets.map((t) => rowFromMatch(t, byKey.get(t.key)!)));
      const notes = [
        failedPages.length ? `Pages ${failedPages.join(", ")} could not be read; upload them again or add those tickets by hand.` : "",
        group.unrecognizedPages.length ? `Pages ${group.unrecognizedPages.join(", ")} had no ticket on them and were skipped.` : "",
        unreadableRows ? `${unreadableRows} table row${unreadableRows > 1 ? "s" : ""} could not be read (usually crossed out by hand); check the scan for those.` : "",
      ].filter(Boolean);
      setWarning(notes.join(" ") || null);
      setPhase("review");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not read the upload");
      setPhase("pick");
    }
  };

  const recheck = async (index: number) => {
    const row = rows[index];
    setBusyKey(row.ticket.key);
    try {
      const [m] = await matchTickets([row.ticket]);
      setRows((rs) => rs.map((r, i) => (i === index ? { ...rowFromMatch(r.ticket, m), include: r.include } : r)));
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not re-check");
    } finally {
      setBusyKey(null);
    }
  };

  const viewPages = async (row: ImportRow) => {
    if (!upload.current) return;
    const bytes = await pagesToPdf(upload.current, row.ticket.pages);
    window.open(URL.createObjectURL(new Blob([bytes as BlobPart], { type: "application/pdf" })), "_blank");
  };

  const saveAll = async () => {
    if (!upload.current) return;
    setPhase("saving");
    const picked = rows.map((r, i) => ({ r, i })).filter(({ r }) => r.include && !r.result?.ok);
    setProgress({ done: 0, total: picked.length });
    let done = 0;
    for (const { r, i } of picked) {
      let result: ImportRow["result"];
      try {
        result = await saveRow(upload.current, r);
      } catch (err) {
        result = { ok: false, message: err instanceof Error ? err.message : "Save failed" };
      }
      setRows((rs) => rs.map((x, j) => (j === i ? { ...x, result } : x)));
      setProgress({ done: ++done, total: picked.length });
    }
    setPhase("done");
    onSaved();
  };

  const included = rows.filter((r) => r.include);
  const noTrip = included.filter((r) => !r.keepExistingTrip && !r.trip).length;
  const failed = rows.filter((r) => r.result && !r.result.ok).length;

  return (
    <Card className="mb-6">
      <CardContent className="p-4 sm:p-6">
        <div className="mb-4 flex items-start justify-between gap-3">
          <div>
            <h2 className="text-lg font-bold text-gray-900">Upload ticket or court notice</h2>
            <p className="text-sm text-gray-500">
              PDF scans or photos, one or many pages. Each ticket is filled in, matched to its trip by plate and date, and
              gets its own notice PDF for the court packet. Nothing is saved until you press Save.
            </p>
          </div>
          <button type="button" onClick={onClose} className="rounded p-1 text-gray-400 hover:text-gray-700" aria-label="Close">
            <X className="h-5 w-5" />
          </button>
        </div>

        {error && (
          <div className="mb-4 flex items-center gap-2 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700">
            <AlertCircle className="h-4 w-4 shrink-0" />
            {error}
          </div>
        )}

        {phase === "pick" && (
          <label className="flex cursor-pointer flex-col items-center justify-center gap-2 rounded-xl border-2 border-dashed border-purple-200 bg-purple-50/40 px-4 py-10 text-center hover:bg-purple-50">
            <Upload className="h-8 w-8 text-purple-500" />
            <span className="font-medium text-gray-800">Choose ticket PDFs or photos</span>
            <span className="text-xs text-gray-500">Multi-page scans with several notices are fine.</span>
            <input
              type="file"
              multiple
              accept="application/pdf,image/jpeg,image/png,image/webp"
              className="sr-only"
              onChange={(e) => start(Array.from(e.target.files ?? []))}
            />
          </label>
        )}

        {(phase === "reading" || phase === "saving") && (
          <div className="flex items-center gap-3 rounded-lg bg-gray-50 px-4 py-6 text-sm text-gray-700">
            <Loader2 className="h-5 w-5 animate-spin text-purple-600" />
            {phase === "reading"
              ? progress.total
                ? `Reading page ${Math.min(progress.done + 1, progress.total)} of ${progress.total}… (${mode === "free" ? "a few seconds per page" : "about 20 seconds per few pages"})`
                : "Opening the upload…"
              : `Saving ticket ${Math.min(progress.done + 1, progress.total)} of ${progress.total}…`}
          </div>
        )}

        {(phase === "review" || phase === "done") && (
          <>
            {warning && (
              <div className="mb-3 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-900">{warning}</div>
            )}
            <div className="mb-3 flex flex-wrap items-center gap-3 text-sm text-gray-700">
              <span>
                {rows.length} ticket{rows.length === 1 ? "" : "s"} found · {rows.filter((r) => !r.existing).length} new ·{" "}
                {rows.filter((r) => r.existing).length} already tracked
              </span>
              {noTrip > 0 && <span className="font-medium text-amber-700">{noTrip} need a trip</span>}
              {phase === "done" && (
                <span className={`flex items-center gap-1 font-medium ${failed ? "text-red-700" : "text-green-700"}`}>
                  <CheckCircle2 className="h-4 w-4" />
                  {failed ? `${failed} did not save; fix and press Save again` : "All saved"}
                </span>
              )}
            </div>
            <div className="space-y-3">
              {rows.map((row, i) => (
                <TicketImportRow
                  key={row.ticket.key}
                  row={row}
                  bookings={bookings}
                  turoTrips={turoTrips}
                  busy={busyKey === row.ticket.key}
                  onChange={(next) => setRows((rs) => rs.map((r, j) => (j === i ? next : r)))}
                  onRecheck={() => recheck(i)}
                  onViewPages={() => viewPages(row)}
                />
              ))}
            </div>
            <div className="sticky bottom-0 mt-4 flex flex-wrap justify-end gap-2 border-t bg-white pt-3">
              <Button variant="outline" onClick={onClose}>{phase === "done" ? "Close" : "Cancel"}</Button>
              {(phase === "review" || failed > 0) && (
                <Button onClick={saveAll} disabled={!included.length}>
                  Save {included.filter((r) => !r.result?.ok).length} ticket{included.length === 1 ? "" : "s"}
                </Button>
              )}
            </div>
          </>
        )}
      </CardContent>
    </Card>
  );
}
