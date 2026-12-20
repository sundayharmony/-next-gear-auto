"use client";

import React, { useCallback, useEffect, useRef, useState } from "react";
import { AlertTriangle, ExternalLink, FileText, Loader2, Trash2, Upload } from "lucide-react";
import { Button } from "@/components/ui/button";
import { DatePicker } from "@/components/ui/date-picker";
import { useConfirm } from "@/components/staff/confirm-dialog";
import { adminFetch } from "@/lib/utils/admin-fetch";
import { compressImage } from "@/lib/utils/compress-image";
import { cn } from "@/lib/utils/cn";
import {
  latestRegistrationExpiry,
  registrationStatus,
} from "@/lib/vehicles/registration-status";
import { RegistrationBadge } from "./vehicle-registration-badge";
import { readApiJson } from "@/lib/utils/read-api-json";

interface RegistrationDoc {
  id: string;
  fileName: string;
  contentType: string;
  createdAt: string;
  expiresOn: string | null;
  url: string | null;
}

export interface RegistrationSummary {
  count: number;
  expiresOn: string | null;
}

interface Props {
  vehicleId: string | "new";
  onChange?: (summary: RegistrationSummary) => void;
  onError?: (message: string) => void;
  disabled?: boolean;
}

const ACCEPT = "application/pdf,image/jpeg,image/png";

export function VehicleRegistrationManager({ vehicleId, onChange, onError, disabled = false }: Props) {
  const confirmAction = useConfirm();
  const [docs, setDocs] = useState<RegistrationDoc[] | null>(null);
  const [expiryColumn, setExpiryColumn] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [newExpiry, setNewExpiry] = useState("");
  const [busy, setBusy] = useState<string | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const onChangeRef = useRef(onChange);
  onChangeRef.current = onChange;
  const isNew = vehicleId === "new";
  const base = `/api/admin/vehicles/${encodeURIComponent(vehicleId)}/registration`;

  const load = useCallback(async () => {
    if (isNew) return;
    setLoadError(null);
    try {
      const res = await adminFetch(base);
      const j = await res.json();
      if (!res.ok || !j.success) throw new Error(j.message || "Could not load registrations");
      const list = j.documents as RegistrationDoc[];
      setDocs(list);
      setExpiryColumn(j.expiryColumn !== false);
      onChangeRef.current?.({ count: list.length, expiresOn: latestRegistrationExpiry(list) });
    } catch (err) {
      setLoadError(err instanceof Error ? err.message : "Could not load registrations");
    }
  }, [base, isNew]);

  useEffect(() => {
    void load();
  }, [load]);

  const upload = async (raw: File | undefined) => {
    if (!raw) return;
    setBusy("upload");
    try {
      const file = raw.type.startsWith("image/") ? await compressImage(raw, 8, 2400, 0.85) : raw;
      const fd = new FormData();
      fd.append("file", file);
      if (newExpiry) fd.append("expiresOn", newExpiry);
      const res = await adminFetch(base, { method: "POST", body: fd, timeoutMs: 60000 });
      const j = await res.json().catch(() => ({}));
      if (!res.ok || !j.success) throw new Error(j.message || "Upload failed");
      if (j.warning) onError?.(j.warning);
      setNewExpiry("");
      await load();
    } catch (err) {
      onError?.(err instanceof Error ? err.message : "Upload failed");
    } finally {
      setBusy(null);
      if (fileRef.current) fileRef.current.value = "";
    }
  };

  const saveExpiry = async (doc: RegistrationDoc, expiresOn: string) => {
    setBusy(doc.id);
    try {
      const res = await adminFetch(base, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id: doc.id, expiresOn: expiresOn || null }),
      });
      const j = await res.json().catch(() => ({}));
      if (!res.ok || !j.success) throw new Error(j.message || "Could not save the expiry date");
      await load();
    } catch (err) {
      onError?.(err instanceof Error ? err.message : "Could not save the expiry date");
    } finally {
      setBusy(null);
    }
  };

  const remove = async (doc: RegistrationDoc) => {
    const ok = await confirmAction({
      title: "Delete this registration?",
      description: `${doc.fileName} will be deleted and left out of future court packets.`,
      confirmLabel: "Delete",
      tone: "danger",
    });
    if (!ok) return;
    setBusy(doc.id);
    try {
      const res = await adminFetch(`${base}?id=${encodeURIComponent(doc.id)}`, { method: "DELETE" });
      const result = await readApiJson(res);
      if (!result.success) throw new Error(result.message || "Could not remove the registration");
      await load();
    } catch (err) {
      onError?.(err instanceof Error ? err.message : "Could not remove the registration");
    } finally {
      setBusy(null);
    }
  };

  if (isNew) {
    return (
      <p className="rounded-lg border border-dashed border-hairline-strong bg-fill-subtle px-3 py-3 text-sm text-ink-dim">
        Save the vehicle first, then upload its registration here.
      </p>
    );
  }

  const status = docs ? registrationStatus(docs.length, latestRegistrationExpiry(docs)) : null;

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-2">
        {status ? <RegistrationBadge status={status} /> : null}
        {!docs && !loadError ? <Loader2 className="h-4 w-4 animate-spin text-violet-500" aria-label="Loading registrations" /> : null}
      </div>

      {loadError ? (
        <div className="flex items-center justify-between gap-2 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700">
          <span>{loadError}</span>
          <Button size="sm" variant="outline" onClick={() => void load()}>Retry</Button>
        </div>
      ) : null}

      {!expiryColumn ? (
        <p className="flex items-start gap-2 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-800">
          <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
          Expiry dates can&apos;t be saved until supabase-vehicle-registration.sql is run in Supabase. Files still upload.
        </p>
      ) : null}

      {docs && docs.length > 0 ? (
        <ul className="divide-y divide-hairline rounded-lg border border-hairline">
          {docs.map((doc, idx) => (
            <li key={doc.id} className="flex flex-wrap items-center gap-2 px-3 py-2.5">
              <div className="flex min-w-[12rem] flex-1 items-center gap-2">
                <FileText className="h-4 w-4 shrink-0 text-ink-dim" aria-hidden />
                <div className="min-w-0">
                  <p className="truncate text-sm font-medium text-ink">
                    {doc.fileName}
                    {idx === 0 ? <span className="ml-2 text-xs font-normal text-violet-700">Latest</span> : null}
                  </p>
                  <p className="text-xs text-ink-dim">Uploaded {new Date(doc.createdAt).toLocaleDateString()}</p>
                </div>
              </div>
              <div className="ml-auto flex items-center gap-1">
                <DatePicker
                  value={doc.expiresOn || ""}
                  onChange={(v) => void saveExpiry(doc, v)}
                  placeholder="Expiry date"
                  disabled={disabled || !expiryColumn || busy === doc.id}
                  className="w-40"
                />
                {doc.url ? (
                  <a
                    href={doc.url}
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex h-9 w-9 items-center justify-center rounded-lg text-ink-dim hover:bg-fill hover:text-violet-700"
                    aria-label={`View ${doc.fileName}`}
                  >
                    <ExternalLink className="h-4 w-4" />
                  </a>
                ) : null}
                <button
                  type="button"
                  onClick={() => void remove(doc)}
                  disabled={disabled || busy === doc.id}
                  aria-label={`Delete ${doc.fileName}`}
                  className="inline-flex h-9 w-9 items-center justify-center rounded-lg text-ink-dim hover:bg-red-50 hover:text-red-600 disabled:opacity-40"
                >
                  {busy === doc.id ? <Loader2 className="h-4 w-4 animate-spin" /> : <Trash2 className="h-4 w-4" />}
                </button>
              </div>
            </li>
          ))}
        </ul>
      ) : null}

      <div className={cn("rounded-lg border-2 border-dashed border-hairline-strong p-3", (disabled || busy === "upload") && "opacity-60")}>
        <p className="mb-2 text-sm font-medium text-ink-muted">
          {docs && docs.length > 0 ? "Add a renewed registration" : "Add the registration"}
        </p>
        <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
          <DatePicker
            value={newExpiry}
            onChange={setNewExpiry}
            placeholder="Expires on (optional)"
            disabled={disabled || !expiryColumn || busy === "upload"}
            className="sm:w-52"
          />
          <Button
            type="button"
            variant="outline"
            onClick={() => fileRef.current?.click()}
            disabled={disabled || busy === "upload"}
            className="w-full sm:w-auto"
          >
            {busy === "upload" ? <Loader2 className="mr-1.5 h-4 w-4 animate-spin" /> : <Upload className="mr-1.5 h-4 w-4" />}
            {busy === "upload" ? "Uploading..." : "Upload PDF or photo"}
          </Button>
          <input
            ref={fileRef}
            type="file"
            accept={ACCEPT}
            className="hidden"
            onChange={(e) => void upload(e.target.files?.[0])}
          />
        </div>
        <p className="mt-1.5 text-xs text-ink-dim">
          Kept private. Court packets attach the registration that was valid on the ticket date.
        </p>
      </div>
    </div>
  );
}
