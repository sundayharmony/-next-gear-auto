"use client";

import React, { useCallback, useEffect, useRef, useState } from "react";
import { adminFetch } from "@/lib/utils/admin-fetch";
import { mergeGuesses, nameAppearsInText, parseFrontLicenseText, sanityWarnings } from "@/lib/license/front-ocr";

const TESSERACT_SRC = "https://cdn.jsdelivr.net/npm/tesseract.js@5.1.1/dist/tesseract.min.js";
const LANG_PATH = "https://cdn.jsdelivr.net/npm/@tesseract.js-data/eng/4.0.0_best_int";

interface Row { id: string; name: string; email: string; dob: string | null; frontUrl: string }
interface Fields { licenseNumber: string; licenseState: string; dob: string; expires: string; addressLine: string; city: string; state: string; zip: string }
type RowState = { fields: Fields; status: "idle" | "scanning" | "scanned" | "saving" | "saved" | "error"; message?: string; raw?: string; nameOk?: boolean };

const EMPTY: Fields = { licenseNumber: "", licenseState: "", dob: "", expires: "", addressLine: "", city: "", state: "", zip: "" };
const LABELS: [keyof Fields, string][] = [
  ["licenseNumber", "License #"], ["licenseState", "Lic. state"], ["dob", "DOB (YYYY-MM-DD)"], ["expires", "Expires (YYYY-MM-DD)"],
  ["addressLine", "Street"], ["city", "City"], ["state", "State"], ["zip", "ZIP"],
];

let tesseractPromise: Promise<any> | null = null;
function loadTesseract(nonce?: string): Promise<any> {
  if ((window as any).Tesseract) return Promise.resolve((window as any).Tesseract);
  if (!tesseractPromise) {
    tesseractPromise = new Promise((resolve, reject) => {
      const s = document.createElement("script");
      s.src = TESSERACT_SRC;
      if (nonce) s.nonce = nonce;
      s.onload = () => resolve((window as any).Tesseract);
      s.onerror = () => { tesseractPromise = null; reject(new Error("Could not load the text reader")); };
      document.head.appendChild(s);
    });
  }
  return tesseractPromise;
}

/** Downscale and boost contrast so small print on a phone photo reads better. */
async function prepareImage(url: string): Promise<Blob> {
  const res = await fetch(url);
  if (!res.ok) throw new Error("Could not download the photo");
  const bitmap = await createImageBitmap(await res.blob());
  const scale = Math.min(2, 2200 / Math.max(bitmap.width, bitmap.height));
  const canvas = document.createElement("canvas");
  canvas.width = Math.round(bitmap.width * scale);
  canvas.height = Math.round(bitmap.height * scale);
  const ctx = canvas.getContext("2d")!;
  ctx.filter = "grayscale(1) contrast(1.35)";
  ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  return new Promise((resolve, reject) => canvas.toBlob((b) => (b ? resolve(b) : reject(new Error("encode"))), "image/png"));
}

export default function AdminIdScanPage() {
  const [rows, setRows] = useState<Row[] | null>(null);
  const [state, setState] = useState<Record<string, RowState>>({});
  const [loadError, setLoadError] = useState("");
  const [batchRunning, setBatchRunning] = useState(false);
  const workerRef = useRef<any>(null);
  const stopRef = useRef(false);

  useEffect(() => {
    adminFetch("/api/admin/id-scan")
      .then((r) => r.json())
      .then((j) => (j.success ? setRows(j.customers) : setLoadError(j.error || "Could not load")))
      .catch(() => setLoadError("Could not load"));
    return () => { void workerRef.current?.terminate?.(); };
  }, []);

  const patch = useCallback((id: string, p: Partial<RowState>) => {
    setState((s) => ({ ...s, [id]: { ...(s[id] ?? { fields: EMPTY, status: "idle" }), ...p } as RowState }));
  }, []);

  async function getWorker() {
    if (workerRef.current) return workerRef.current;
    const nonce = document.querySelector<HTMLScriptElement>("script[nonce]")?.nonce || undefined;
    const T = await loadTesseract(nonce);
    workerRef.current = await T.createWorker("eng", 1, { langPath: LANG_PATH });
    return workerRef.current;
  }

  async function scan(row: Row) {
    patch(row.id, { status: "scanning", message: undefined });
    try {
      const worker = await getWorker();
      const img = await prepareImage(row.frontUrl);
      // Two passes (block text, then sparse text) and merge: cards mix large and tiny print.
      const texts: string[] = [];
      for (const mode of ["6", "11"]) {
        await worker.setParameters({ tessedit_pageseg_mode: mode });
        const { data } = await worker.recognize(img);
        texts.push(String(data.text || ""));
      }
      const g = mergeGuesses(texts.map(parseFrontLicenseText));
      const all = texts.join("\n");
      patch(row.id, {
        status: "scanned",
        raw: all,
        nameOk: nameAppearsInText(row.name, all),
        fields: {
          licenseNumber: g.licenseNumber ?? "", licenseState: g.licenseState ?? "", dob: g.dob ?? row.dob ?? "",
          expires: g.expires ?? "", addressLine: g.addressLine ?? "", city: g.city ?? "", state: g.state ?? "", zip: g.zip ?? "",
        },
      });
    } catch (e) {
      patch(row.id, { status: "error", message: e instanceof Error ? e.message : "Scan failed" });
    }
  }

  async function scanAll() {
    if (!rows) return;
    stopRef.current = false;
    setBatchRunning(true);
    for (const r of rows) {
      if (stopRef.current) break;
      const st = state[r.id]?.status;
      if (st === "saved" || st === "scanned") continue;
      await scan(r);
    }
    setBatchRunning(false);
  }

  async function save(row: Row) {
    const f = state[row.id]?.fields ?? EMPTY;
    patch(row.id, { status: "saving", message: undefined });
    const res = await adminFetch("/api/admin/id-scan", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ customerId: row.id, frontUrl: row.frontUrl, ...f }),
    });
    const j = await res.json().catch(() => ({}));
    patch(row.id, j.success ? { status: "saved", message: "Saved to profile" } : { status: "scanned", message: j.error || "Could not save" });
  }

  function setField(id: string, key: keyof Fields, value: string) {
    setState((s) => {
      const cur = s[id] ?? { fields: EMPTY, status: "idle" as const };
      return { ...s, [id]: { ...cur, fields: { ...cur.fields, [key]: value } } };
    });
  }

  const remaining = rows?.filter((r) => state[r.id]?.status !== "saved").length ?? 0;

  return (
    <div className="mx-auto max-w-4xl space-y-5 p-6">
      <div>
        <h1 className="text-xl font-semibold text-gray-900">Scan front-of-license photos</h1>
        <p className="mt-1 text-sm text-gray-600">
          Reads each customer&apos;s front photo with a free text reader that runs in this browser tab. It makes
          suggestions only: compare each result to the photo, fix anything wrong, then press Save. Nothing is
          saved until you confirm it. Accuracy depends on photo quality, so check license numbers and dates carefully.
        </p>
      </div>
      {loadError && <p className="text-sm text-red-600">{loadError}</p>}
      {!rows && !loadError && <p className="text-sm text-gray-500">Loading…</p>}
      {rows && (
        <div className="flex flex-wrap items-center gap-3">
          <button type="button" disabled={batchRunning || remaining === 0} onClick={scanAll}
            className="rounded-lg bg-violet-700 px-4 py-2 text-sm font-semibold text-white disabled:opacity-50">
            {batchRunning ? "Scanning…" : "Scan all"}
          </button>
          {batchRunning && <button type="button" onClick={() => { stopRef.current = true; }} className="rounded-lg border border-gray-300 px-4 py-2 text-sm">Stop</button>}
          <span className="text-sm text-gray-600">{remaining} of {rows.length} still need details</span>
        </div>
      )}
      <ul className="space-y-4">
        {rows?.map((row) => {
          const st = state[row.id] ?? { fields: EMPTY, status: "idle" as const };
          const shown = st.status !== "idle" && st.status !== "scanning" && st.status !== "error";
          return (
            <li key={row.id} className="rounded-lg border border-gray-200 bg-white p-4">
              <div className="flex flex-wrap items-start gap-4">
                <a href={row.frontUrl} target="_blank" rel="noopener noreferrer">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img src={row.frontUrl} alt={`ID for ${row.name}`} className="h-28 w-44 rounded border border-gray-200 object-cover" loading="lazy" />
                </a>
                <div className="min-w-0 flex-1">
                  <p className="font-medium text-gray-900">{row.name}</p>
                  <p className="text-xs text-gray-500">{row.email}</p>
                  <div className="mt-2 flex items-center gap-3">
                    <button type="button" disabled={st.status === "scanning" || st.status === "saving" || st.status === "saved"} onClick={() => scan(row)}
                      className="rounded-lg border border-gray-300 px-3 py-1.5 text-sm disabled:opacity-50">
                      {st.status === "scanning" ? "Scanning…" : shown ? "Scan again" : "Scan"}
                    </button>
                    {st.message && <span className={`text-xs ${st.status === "saved" ? "text-green-700" : "text-red-600"}`}>{st.message}</span>}
                  </div>
                </div>
              </div>
              {shown && (
                <div className="mt-3 space-y-3">
                  {st.nameOk === false && (
                    <p className="rounded bg-amber-50 px-3 py-2 text-xs text-amber-800">
                      The customer&apos;s name was not found in the photo text. Check this is the right ID.
                    </p>
                  )}
                  {sanityWarnings(st.fields).map((w) => (
                    <p key={w} className="rounded bg-amber-50 px-3 py-2 text-xs text-amber-800">{w}</p>
                  ))}
                  <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                    {LABELS.map(([key, label]) => (
                      <label key={key} className="text-xs text-gray-600">
                        {label}
                        <input value={st.fields[key]} disabled={st.status === "saved"} onChange={(e) => setField(row.id, key, e.target.value)}
                          className={`mt-0.5 w-full rounded border px-2 py-1 text-sm text-gray-900 ${st.fields[key] ? "border-gray-300" : "border-amber-400 bg-amber-50"}`} />
                      </label>
                    ))}
                  </div>
                  {st.status !== "saved" && (
                    <button type="button" disabled={st.status === "saving"} onClick={() => save(row)}
                      className="rounded-lg bg-green-700 px-4 py-1.5 text-sm font-semibold text-white disabled:opacity-50">
                      {st.status === "saving" ? "Saving…" : "Confirm and save"}
                    </button>
                  )}
                </div>
              )}
            </li>
          );
        })}
      </ul>
    </div>
  );
}
