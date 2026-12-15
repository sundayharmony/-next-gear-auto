"use client";

import React, { useState } from "react";
import { adminFetch } from "@/lib/utils/admin-fetch";
import { AdminPageHeader, AdminPageBody, AdminCard } from "@/components/admin/admin-shell";
import { Button } from "@/components/ui/button";
import { SignaturesCard } from "./signatures-card";

interface RunResult {
  totalSigned?: number;
  processed?: number;
  reissued?: number;
  skipped?: number;
  failed?: number;
  remaining?: number;
  withoutStoredSignature?: number;
  error?: string;
}

export default function AdminAgreementsPage() {
  const [busy, setBusy] = useState(false);
  const [last, setLast] = useState<RunResult | null>(null);
  const [totals, setTotals] = useState({ reissued: 0, skipped: 0, failed: 0 });

  const run = async (dryRun: boolean) => {
    setBusy(true);
    try {
      const res = await adminFetch("/api/admin/reissue-agreements", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ dryRun, limit: 8 }),
      });
      const data: RunResult & { success?: boolean } = await res.json().catch(() => ({}));
      if (!res.ok || data.success === false) {
        setLast({ error: data.error || "Request failed" });
      } else {
        setLast(data);
        if (!dryRun) {
          setTotals((t) => ({
            reissued: t.reissued + (data.reissued ?? 0),
            skipped: t.skipped + (data.skipped ?? 0),
            failed: t.failed + (data.failed ?? 0),
          }));
        }
      }
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
    <AdminPageHeader
      title="Agreements"
      subtitle="Saved signatures for court paperwork, and re-issuing signed rental agreements."
      backHref="/admin"
      backLabel="Back to dashboard"
    />
    <AdminPageBody narrow>
      <SignaturesCard />
      <AdminCard>
        <h2 className="text-base font-semibold text-gray-900">Re-issue signed agreements</h2>
        <p className="mt-1 text-sm text-gray-600">
          Rebuilds previously signed agreements in the current format using each customer&apos;s original
          signature. The original PDF is saved first (in the same storage folder, under
          &quot;original&quot;) and the new copy is marked as re-issued. Contracts without a stored signature
          are left as they are.
        </p>


      <div className="mt-4 flex flex-wrap gap-2">
        <Button type="button" variant="outline" disabled={busy} onClick={() => run(true)}>
          Count what is left
        </Button>
        <Button type="button" disabled={busy} loading={busy} onClick={() => run(false)}>
          {busy ? "Working…" : "Re-issue next 8"}
        </Button>
      </div>
      </AdminCard>

      {last?.error && <p role="alert" className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700">{last.error}</p>}
      {last && !last.error && (
        <div role="status" className="rounded-xl border border-gray-200/80 bg-white px-4 py-3 text-sm text-gray-800 shadow-sm">
          <p>Signed agreements on file: {last.totalSigned}</p>
          <p>Waiting to be re-issued: {last.remaining}</p>
          <p>Cannot be re-issued (no stored signature): {last.withoutStoredSignature}</p>
          {last.processed !== undefined && (
            <p className="mt-2">
              This run: {last.reissued} re-issued, {last.skipped} skipped, {last.failed} failed.
            </p>
          )}
          <p className="mt-2 text-xs text-gray-500">
            Session total: {totals.reissued} re-issued, {totals.skipped} skipped, {totals.failed} failed. Skipped
            contracts (the original could not be saved first) are left unchanged. Keep pressing the button
            until &quot;Waiting&quot; reaches 0.
          </p>
        </div>
      )}
    </AdminPageBody>
    </>
  );
}
