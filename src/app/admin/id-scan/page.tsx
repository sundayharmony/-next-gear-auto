"use client";

import React, { useCallback, useEffect, useRef, useState } from "react";
import { adminFetch } from "@/lib/utils/admin-fetch";
import { AdminPageHeader, AdminPageBody } from "@/components/admin/admin-shell";
import { AdminEmptyState } from "@/components/admin/ui-feedback";
import { correctWithZip } from "@/lib/license/zip-lookup";
import { detectCardRect, type CropRect } from "@/lib/license/card-crop";
import { applyZipLookup, mergeGuesses, nameAppearsInText, parseFrontLicenseTextRaw, sanityWarnings } from "@/lib/license/front-ocr";

const TESSERACT_SRC = "https://cdn.jsdelivr.net/npm/tesseract.js@5.1.1/dist/tesseract.min.js";
const LANG_PATH = "https://cdn.jsdelivr.net/npm/@tesseract.js-data/eng/4.0.0_best_int";

interface Row { id: string; name: string; email: string; dob: string | null; frontUrl: string }
interface Fields { licenseNumber: string; licenseState: string; dob: string; expires: string; addressLine: string; city: string; state: string; zip: string }
type RowState = { fields: Fields; status: "idle" | "scanning" | "scanned" | "saving" | "saved" | "error"; message?: string; raw?: string; nameOk?: boolean; notes?: string[]; crop?: CropRect; cropping?: boolean };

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
function autoCrop(bitmap: ImageBitmap): CropRect | null {
  const w = 320, h = Math.max(20, Math.round((320 * bitmap.height) / bitmap.width));
  const c = document.createElement("canvas");
  c.width = w; c.height = h;
  const ctx = c.getContext("2d", { willReadFrequently: true })!;
  ctx.drawImage(bitmap, 0, 0, w, h);
  const px = ctx.getImageData(0, 0, w, h).data;
  const gray = new Uint8ClampedArray(w * h);
  for (let i = 0; i < gray.length; i++) gray[i] = (px[i * 4] * 299 + px[i * 4 + 1] * 587 + px[i * 4 + 2] * 114) / 1000;
  return detectCardRect(gray, w, h);
}

async function downloadPhoto(url: string, customerId: string): Promise<Blob> {
  try {
    const res = await fetch(url);
    if (res.ok) return await res.blob();
  } catch { /* fall through to the staff-only proxy */ }
  const res = await adminFetch(`/api/admin/id-scan/image?customerId=${encodeURIComponent(customerId)}`);
  if (!res.ok) throw new Error("Could not download the photo");
  return res.blob();
}

async function prepareImage(blob: Blob, manual?: CropRect, rotate: 0 | 90 | 270 = 0): Promise<Blob> {
  const bitmap = await createImageBitmap(blob, { imageOrientation: "from-image" });
  // Manual crop wins; otherwise try to find the card; otherwise use the whole photo.
  const rect = manual ?? autoCrop(bitmap) ?? { x: 0, y: 0, w: 1, h: 1 };
  const sx = rect.x * bitmap.width, sy = rect.y * bitmap.height, sw = rect.w * bitmap.width, sh = rect.h * bitmap.height;
  const scale = Math.min(2.5, 2200 / Math.max(sw, sh));
  const canvas = document.createElement("canvas");
  const outW = Math.round(sw * scale), outH = Math.round(sh * scale);
  canvas.width = rotate === 0 ? outW : outH;
  canvas.height = rotate === 0 ? outH : outW;
  const ctx = canvas.getContext("2d")!;
  ctx.filter = "grayscale(1) contrast(1.35)";
  if (rotate !== 0) {
    ctx.translate(canvas.width / 2, canvas.height / 2);
    ctx.rotate((rotate * Math.PI) / 180);
    ctx.translate(-outW / 2, -outH / 2);
  }
  ctx.drawImage(bitmap, sx, sy, sw, sh, 0, 0, outW, outH);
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
      const photo = await downloadPhoto(row.frontUrl, row.id);
      const crop = state[row.id]?.crop;
      const read = async (rotate: 0 | 90 | 270, modes: string[]) => {
        const img = await prepareImage(photo, crop, rotate);
        const out: string[] = [];
        for (const mode of modes) {
          await worker.setParameters({ tessedit_pageseg_mode: mode });
          const { data } = await worker.recognize(img);
          out.push(String(data.text || ""));
        }
        return out;
      };
      // Two passes (block text, then sparse text) and merge: cards mix large and tiny print.
      const texts = await read(0, ["6", "11"]);
      let g = mergeGuesses(texts.map(parseFrontLicenseTextRaw));
      // Sideways phone photos: if nothing useful was found, try the card turned each way.
      for (const turn of [90, 270] as const) {
        if (g.licenseNumber || g.dob) break;
        const extra = await read(turn, ["6"]);
        texts.push(...extra);
        g = mergeGuesses([g, ...extra.map(parseFrontLicenseTextRaw)]);
      }
      // The ZIP is read far more reliably than city/state, so it decides both.
      const zipped = applyZipLookup(g);
      g = zipped.guess;
      const all = texts.join("\n");
      patch(row.id, {
        status: "scanned",
        raw: all,
        nameOk: nameAppearsInText(row.name, all),
        notes: zipped.notes,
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
      body: JSON.stringify({ customerId: row.id, ...f }),
    });
    const j = await res.json().catch(() => ({}));
    patch(row.id, j.success ? { status: "saved", message: "Saved to profile" } : { status: "scanned", message: j.error || "Could not save" });
  }

  function setField(id: string, key: keyof Fields, value: string) {
    setState((s) => {
      const cur = s[id] ?? { fields: EMPTY, status: "idle" as const };
      const fields = { ...cur.fields, [key]: value };
      // Typing a full ZIP fills in the state and city it belongs to.
      if (key === "zip" && /^\d{5}$/.test(value.trim())) {
        const { parts } = correctWithZip({ city: fields.city || null, state: fields.state || null, zip: value.trim() });
        fields.state = parts.state ?? fields.state;
        fields.city = parts.city ?? fields.city;
      }
      return { ...s, [id]: { ...cur, fields } };
    });
  }

  const remaining = rows?.filter((r) => state[r.id]?.status !== "saved").length ?? 0;

  return (
    <>
    <AdminPageHeader
      title="ID scan"
      subtitle="Read license details from customers' front-of-license photos."
      backHref="/admin/customers"
      backLabel="Back to customers"
    />
    <AdminPageBody narrow>
      <p className="rounded-xl border border-gray-200/80 bg-white p-4 text-sm text-gray-600 shadow-sm">
        Reads each customer&apos;s front photo with a free text reader that runs in this browser tab. It makes
        suggestions only: compare each result to the photo, fix anything wrong, then press Save. Nothing is
        saved until you confirm it. Accuracy depends on photo quality, so check license numbers and dates carefully.
      </p>
      {loadError && <p role="alert" className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700">{loadError}</p>}
      {!rows && !loadError && (
        <div className="space-y-3" role="status" aria-label="Loading customers to scan">
          {[0, 1].map((i) => <div key={i} className="h-36 animate-pulse rounded-xl border border-gray-200/80 bg-white" />)}
        </div>
      )}
      {rows && rows.length === 0 && (
        <AdminEmptyState
          title="Nothing to scan"
          description="Every customer with a front-of-license photo already has their license details saved."
        />
      )}
      {rows && rows.length > 0 && (
        <div className="flex flex-wrap items-center gap-3">
          <button type="button" disabled={batchRunning || remaining === 0} onClick={scanAll}
            className="rounded-lg bg-purple-600 px-4 py-2 text-sm font-semibold text-white hover:bg-purple-700 disabled:opacity-50">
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
            <li key={row.id} className="rounded-xl border border-gray-200/80 bg-white p-4 shadow-sm">
              <div className="flex flex-wrap items-start gap-4">
                {st.cropping ? (
                  <CropBox url={row.frontUrl} initial={st.crop} onDone={(crop) => patch(row.id, { crop, cropping: false })} onCancel={() => patch(row.id, { cropping: false })} />
                ) : (
                  <a href={row.frontUrl} target="_blank" rel="noopener noreferrer">
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img src={row.frontUrl} alt={`ID for ${row.name}`} className="h-28 w-44 rounded border border-gray-200 object-cover" loading="lazy" />
                  </a>
                )}
                <div className="min-w-0 flex-1">
                  <p className="font-medium text-gray-900">{row.name}</p>
                  <p className="text-xs text-gray-500">{row.email}</p>
                  <div className="mt-2 flex items-center gap-3">
                    <button type="button" disabled={st.status === "scanning" || st.status === "saving" || st.status === "saved"} onClick={() => scan(row)}
                      className="rounded-lg border border-gray-300 px-3 py-1.5 text-sm disabled:opacity-50">
                      {st.status === "scanning" ? "Scanning…" : shown ? "Scan again" : "Scan"}
                    </button>
                    {!st.cropping && st.status !== "saved" && (
                      <button type="button" onClick={() => patch(row.id, { cropping: true })} className="rounded-lg border border-gray-300 px-3 py-1.5 text-sm">
                        {st.crop ? "Re-crop" : "Crop"}
                      </button>
                    )}
                    {st.crop && !st.cropping && <span className="text-xs text-gray-500">Custom crop set</span>}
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
                  {st.notes?.map((n) => (
                    <p key={n} className="rounded bg-blue-50 px-3 py-2 text-xs text-blue-800">{n}</p>
                  ))}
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
                  {st.raw && (
                    <details className="text-xs text-gray-500">
                      <summary className="cursor-pointer">Text the scanner read</summary>
                      <pre className="mt-1 max-h-40 overflow-auto whitespace-pre-wrap rounded bg-gray-50 p-2">{st.raw}</pre>
                    </details>
                  )}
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
    </AdminPageBody>
    </>
  );
}

/** Drag a rectangle over the photo; the next scan reads only that area. */
function CropBox({ url, initial, onDone, onCancel }: { url: string; initial?: CropRect; onDone: (r: CropRect) => void; onCancel: () => void }) {
  const box = useRef<HTMLDivElement>(null);
  const [rect, setRect] = useState<CropRect | null>(initial ?? null);
  const start = useRef<{ x: number; y: number } | null>(null);
  const pos = (e: React.PointerEvent) => {
    const b = box.current!.getBoundingClientRect();
    return { x: Math.min(1, Math.max(0, (e.clientX - b.left) / b.width)), y: Math.min(1, Math.max(0, (e.clientY - b.top) / b.height)) };
  };
  return (
    <div className="w-72">
      <div ref={box} className="relative touch-none select-none overflow-hidden rounded border border-gray-300"
        onPointerDown={(e) => { (e.target as Element).setPointerCapture?.(e.pointerId); start.current = pos(e); setRect(null); }}
        onPointerMove={(e) => {
          if (!start.current) return;
          const p = pos(e), s0 = start.current;
          setRect({ x: Math.min(p.x, s0.x), y: Math.min(p.y, s0.y), w: Math.abs(p.x - s0.x), h: Math.abs(p.y - s0.y) });
        }}
        onPointerUp={() => { start.current = null; }}>
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src={url} alt="Drag to select the card" className="block w-full" draggable={false} />
        {rect && <div className="pointer-events-none absolute border-2 border-violet-600 bg-violet-500/10" style={{ left: `${rect.x * 100}%`, top: `${rect.y * 100}%`, width: `${rect.w * 100}%`, height: `${rect.h * 100}%` }} />}
      </div>
      <p className="mt-1 text-xs text-gray-500">Drag a box around the card.</p>
      <div className="mt-1 flex gap-2">
        <button type="button" disabled={!rect || rect.w < 0.1 || rect.h < 0.1} onClick={() => rect && onDone(rect)} className="rounded bg-violet-700 px-3 py-1 text-xs font-semibold text-white disabled:opacity-50">Use crop</button>
        <button type="button" onClick={onCancel} className="rounded border border-gray-300 px-3 py-1 text-xs">Cancel</button>
      </div>
    </div>
  );
}
