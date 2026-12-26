"use client";

import React, { useCallback, useEffect, useRef, useState } from "react";
import { adminFetch } from "@/lib/utils/admin-fetch";
import { AdminPageHeader, AdminPageBody } from "@/components/admin/admin-shell";
import { AdminEmptyState } from "@/components/admin/ui-feedback";
import { Button } from "@/components/ui/button";
import { IdReview, SavedNote, type SavedId } from "./_scanner/id-review";
import { runScan, type ScanOutcome } from "./_scanner/run-scan";
import { UploadPanel } from "./_scanner/upload-panel";

interface Row { id: string; name: string; email: string | null; frontUrl: string; backUrl: string | null; hasDetails: boolean }
interface RowState { step?: string; scan?: ScanOutcome; saved?: SavedId; error?: string }

async function downloadPhoto(url: string, customerId: string, side: "front" | "back"): Promise<Blob> {
  try {
    const res = await fetch(url);
    if (res.ok) return await res.blob();
  } catch { /* fall through to the staff-only proxy */ }
  const res = await adminFetch(`/api/admin/id-scan/image?customerId=${encodeURIComponent(customerId)}&side=${side}`);
  if (!res.ok) throw new Error("Could not download the photo");
  return res.blob();
}

export default function AdminIdScanPage() {
  const [rows, setRows] = useState<Row[] | null>(null);
  const [state, setState] = useState<Record<string, RowState>>({});
  const [loadError, setLoadError] = useState("");
  const [showAll, setShowAll] = useState(false);
  const [batchRunning, setBatchRunning] = useState(false);
  const stopRef = useRef(false);

  const load = useCallback(async () => {
    setLoadError("");
    try {
      const res = await adminFetch(`/api/admin/id-scan${showAll ? "?all=1" : ""}`);
      const j = await res.json().catch(() => ({}));
      if (!res.ok || !j.success) throw new Error(j.error || "Could not load clients");
      setRows(j.customers);
    } catch (e) {
      setLoadError(e instanceof Error ? e.message : "Could not load clients");
    }
  }, [showAll]);

  useEffect(() => {
    void load();
    return () => { stopRef.current = true; };
  }, [load]);

  const put = (id: string, next: RowState) => setState((s) => ({ ...s, [id]: next }));

  async function scanRow(row: Row) {
    put(row.id, { step: "Opening the photos…" });
    try {
      const photos = [await downloadPhoto(row.frontUrl, row.id, "front")];
      if (row.backUrl) photos.push(await downloadPhoto(row.backUrl, row.id, "back"));
      const scan = await runScan(photos, (step) => put(row.id, { step }));
      put(row.id, { scan });
    } catch (e) {
      put(row.id, { error: e instanceof Error ? e.message : "Scan failed" });
    }
  }

  async function scanAll() {
    stopRef.current = false;
    setBatchRunning(true);
    for (const row of rows ?? []) {
      if (stopRef.current) break;
      const st = state[row.id];
      if (!st?.scan && !st?.saved) await scanRow(row);
    }
    setBatchRunning(false);
  }

  const waiting = rows?.filter((r) => !state[r.id]?.saved).length ?? 0;

  return (
    <>
      <AdminPageHeader
        title="ID scan"
        subtitle="Upload an ID to update a client or add a new one."
        backHref="/admin/customers"
        backLabel="Back to customers"
      />
      <AdminPageBody narrow>
        <UploadPanel onSaved={() => void load()} />

        <div className="flex flex-wrap items-center justify-between gap-3 pt-2">
          <div>
            <h2 className="text-base font-semibold text-ink">IDs already on file</h2>
            <p className="text-sm text-ink-muted">
              {showAll ? "Every client with an ID photo." : "Clients with an ID photo but no saved license details."}
              {rows ? ` ${waiting} to review.` : ""}
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-3">
            <label className="flex cursor-pointer items-center gap-2 text-sm text-ink-muted">
              <input type="checkbox" className="accent-violet-600" checked={showAll} disabled={batchRunning} onChange={(e) => setShowAll(e.target.checked)} />
              Include clients with details
            </label>
            {rows && rows.length > 0 && (
              batchRunning
                ? <Button type="button" size="sm" variant="outline" onClick={() => { stopRef.current = true; }}>Stop</Button>
                : <Button type="button" size="sm" disabled={waiting === 0} onClick={() => void scanAll()}>Scan all</Button>
            )}
          </div>
        </div>
        {loadError && <p role="alert" className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700">{loadError}</p>}
        {!rows && !loadError && (
          <div className="space-y-3" role="status" aria-label="Loading clients to scan">
            {[0, 1].map((i) => <div key={i} className="h-24 animate-pulse rounded-xl surface" />)}
          </div>
        )}
        {rows?.length === 0 && (
          <AdminEmptyState title="Nothing to scan" description="Every client with an ID photo already has their license details saved." />
        )}
        <ul className="space-y-4">
          {rows?.map((row) => {
            const st = state[row.id] ?? {};
            return (
              <li key={row.id} className="space-y-4 rounded-xl surface p-4">
                <div className="flex flex-wrap items-center gap-4">
                  <a href={row.frontUrl} target="_blank" rel="noopener noreferrer">
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img src={row.frontUrl} alt={`ID for ${row.name}`} className="h-16 w-24 rounded border border-hairline object-cover" loading="lazy" />
                  </a>
                  <div className="min-w-0 flex-1">
                    <p className="font-medium text-ink">{row.name}</p>
                    <p className="truncate text-xs text-ink-dim">{row.email}</p>
                    {st.step && <p role="status" className="text-xs text-ink-muted">{st.step}</p>}
                    {st.error && <p role="alert" className="text-xs text-red-600">{st.error}</p>}
                  </div>
                  {!st.scan && !st.saved && (
                    <Button type="button" size="sm" variant="outline" disabled={Boolean(st.step) || batchRunning} onClick={() => void scanRow(row)}>
                      {st.step ? "Scanning…" : st.error ? "Try again" : "Scan"}
                    </Button>
                  )}
                </div>
                {st.saved && <SavedNote saved={st.saved} />}
                {st.scan && (
                  <IdReview scan={st.scan} customer={row} onDiscard={() => put(row.id, {})} onSaved={(saved) => put(row.id, { saved })} />
                )}
              </li>
            );
          })}
        </ul>
      </AdminPageBody>
    </>
  );
}
