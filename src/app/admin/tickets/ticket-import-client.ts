/**
 * Browser side of the ticket notice import: splits uploads into pages (pdf-lib, loaded on
 * demand), sends a few pages at a time to be read, builds each ticket's own PDF, and saves.
 */
import type { PDFDocument as PDFDocumentType } from "pdf-lib";
import { adminFetch } from "@/lib/utils/admin-fetch";
import {
  buildImportNotes,
  groupNoticePages,
  type ExtractedPage,
  type GroupResult,
  type ImportedTicket,
} from "@/lib/tickets/notice-import";
import type { TripCandidate, TripMatch } from "@/lib/tickets/trip-match";

export interface StoredTicket {
  id: string;
  booking_id: string | null;
  blocked_date_id: string | null;
  vehicle_id: string | null;
  customer_id: string | null;
  license_plate: string | null;
  ticket_type?: string | null;
  violation_date: string | null;
  municipality: string | null;
  court_id: string | null;
  prefix: string | null;
  ticket_number: string | null;
  amount_due: number | null;
  notes: string | null;
}

export interface ImportRow {
  ticket: ImportedTicket;
  include: boolean;
  existing: StoredTicket | null;
  match: TripMatch;
  noticeFiles: string[];
  /** Trip the ticket will be linked to; null = none. */
  trip: TripCandidate | null;
  /** Trip came from the stored ticket (not changed by the import). */
  keepExistingTrip: boolean;
  result?: { ok: boolean; message: string; ticketId?: string };
}

/** Body limit on Vercel functions is 4.5 MB; stay well under it per request. */
const MAX_BATCH_BYTES = 3_400_000;
const MAX_BATCH_PAGES = 4;
const MAX_IMAGE_EDGE = 2200;

export interface LoadedUpload {
  doc: PDFDocumentType;
  pageCount: number;
}

async function imageToJpeg(file: File): Promise<Uint8Array> {
  const bitmap = await createImageBitmap(file);
  const scale = Math.min(1, MAX_IMAGE_EDGE / Math.max(bitmap.width, bitmap.height));
  const canvas = document.createElement("canvas");
  canvas.width = Math.round(bitmap.width * scale);
  canvas.height = Math.round(bitmap.height * scale);
  canvas.getContext("2d")!.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  const blob = await new Promise<Blob>((resolve, reject) =>
    canvas.toBlob((b) => (b ? resolve(b) : reject(new Error("Could not read the photo"))), "image/jpeg", 0.85),
  );
  return new Uint8Array(await blob.arrayBuffer());
}

/** Combines every uploaded PDF and photo into one document, in upload order. */
export async function loadUploads(files: File[]): Promise<LoadedUpload> {
  const { PDFDocument } = await import("pdf-lib");
  const doc = await PDFDocument.create();
  for (const file of files) {
    if (file.type === "application/pdf" || file.name.toLowerCase().endsWith(".pdf")) {
      const src = await PDFDocument.load(await file.arrayBuffer(), { ignoreEncryption: true });
      const copied = await doc.copyPages(src, src.getPageIndices());
      copied.forEach((p) => doc.addPage(p));
    } else if (file.type.startsWith("image/")) {
      const img = await doc.embedJpg(await imageToJpeg(file));
      const width = 612;
      const height = (img.height / img.width) * width;
      doc.addPage([width, height]).drawImage(img, { x: 0, y: 0, width, height });
    } else {
      throw new Error(`${file.name} is not a PDF or photo`);
    }
  }
  return { doc, pageCount: doc.getPageCount() };
}

/** A new PDF holding the given 1-based pages. */
export async function pagesToPdf(upload: LoadedUpload, pages: number[]): Promise<Uint8Array> {
  const { PDFDocument } = await import("pdf-lib");
  const out = await PDFDocument.create();
  const copied = await out.copyPages(upload.doc, pages.map((p) => p - 1));
  copied.forEach((p) => out.addPage(p));
  return out.save({ updateFieldAppearances: false });
}

export type ReaderMode = "claude" | "free";

/** Claude when ANTHROPIC_API_KEY is set on the server, otherwise the free in-browser reader. */
export async function readerMode(): Promise<ReaderMode> {
  const res = await adminFetch("/api/admin/tickets/import/extract");
  const j = await res.json().catch(() => null);
  return j?.configured ? "claude" : "free";
}

/** Reads every page: with Claude (a few pages per request) or the free OCR reader. */
export async function readAllPages(
  upload: LoadedUpload,
  mode: ReaderMode,
  onProgress: (done: number, total: number) => void,
): Promise<{ group: GroupResult; failedPages: number[]; unreadableRows: number }> {
  if (mode === "free") {
    const { readPagesFree } = await import("./ticket-ocr-browser");
    const r = await readPagesFree(upload, onProgress);
    return { group: groupNoticePages(r.pages), failedPages: r.failedPages, unreadableRows: r.unreadableRows };
  }
  const single: { page: number; bytes: Uint8Array }[] = [];
  for (let p = 1; p <= upload.pageCount; p++) single.push({ page: p, bytes: await pagesToPdf(upload, [p]) });

  const batches: (typeof single)[] = [];
  let current: typeof single = [];
  let size = 0;
  for (const s of single) {
    if (s.bytes.length > MAX_BATCH_BYTES) throw new Error(`Page ${s.page} is too large to send (over 3 MB). Rescan it at a lower resolution.`);
    if (current.length && (size + s.bytes.length > MAX_BATCH_BYTES || current.length >= MAX_BATCH_PAGES)) {
      batches.push(current);
      current = [];
      size = 0;
    }
    current.push(s);
    size += s.bytes.length;
  }
  if (current.length) batches.push(current);

  const pages: ExtractedPage[] = [];
  const failedPages: number[] = [];
  let done = 0;
  let notConfigured: string | null = null;
  onProgress(0, upload.pageCount);
  const queue = [...batches];
  const worker = async () => {
    for (let batch = queue.shift(); batch; batch = queue.shift()) {
      const fd = new FormData();
      for (const s of batch) fd.append(`page_${s.page}`, new Blob([s.bytes as BlobPart], { type: "application/pdf" }), `page-${s.page}.pdf`);
      try {
        const res = await adminFetch("/api/admin/tickets/import/extract", { method: "POST", body: fd, timeoutMs: 290_000 });
        const j = await res.json().catch(() => null);
        if (j?.code === "not_configured") notConfigured = j.message;
        if (!res.ok || !j?.success) throw new Error(j?.message || "read failed");
        pages.push(...(j.pages as ExtractedPage[]));
      } catch {
        failedPages.push(...batch.map((s) => s.page));
      }
      done += batch.length;
      onProgress(done, upload.pageCount);
    }
  };
  await Promise.all([worker(), worker(), worker(), worker()]);
  if (notConfigured) throw new Error(notConfigured);
  return { group: groupNoticePages(pages), failedPages: failedPages.sort((a, b) => a - b), unreadableRows: 0 };
}

export interface MatchResult {
  key: string;
  existing: StoredTicket | null;
  match: TripMatch;
  noticeFiles: string[];
}

export async function matchTickets(tickets: ImportedTicket[]): Promise<MatchResult[]> {
  const res = await adminFetch("/api/admin/tickets/import/match", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      tickets: tickets.map((t) => ({
        key: t.key,
        courtId: t.courtId,
        prefix: t.prefix,
        ticketNumber: t.ticketNumber,
        violationDate: t.violationDate,
        violationTime: t.violationTime,
        plate: t.plate,
      })),
    }),
  });
  const j = await res.json().catch(() => null);
  if (!res.ok || !j?.success) throw new Error(j?.message || "Could not match trips");
  return j.results as MatchResult[];
}

export function rowFromMatch(ticket: ImportedTicket, m: MatchResult): ImportRow {
  // A misread plate that matched a fleet car is replaced by that car's real plate.
  if (m.match.vehiclePlate && m.match.vehiclePlate !== ticket.plate) ticket = { ...ticket, plate: m.match.vehiclePlate };
  const linked = Boolean(m.existing?.booking_id || m.existing?.blocked_date_id);
  return {
    ticket,
    include: !ticket.crossedOut || Boolean(m.existing),
    existing: m.existing,
    match: m.match,
    noticeFiles: m.noticeFiles,
    trip: linked ? null : m.match.match,
    keepExistingTrip: linked,
  };
}

async function sha8(bytes: Uint8Array): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", bytes as BufferSource);
  return [...new Uint8Array(digest)].slice(0, 4).map((b) => b.toString(16).padStart(2, "0")).join("");
}

function tripFields(trip: TripCandidate | null) {
  if (!trip) return { bookingId: "", blockedDateId: "" };
  return trip.kind === "booking" ? { bookingId: trip.id, blockedDateId: "" } : { bookingId: "", blockedDateId: trip.id };
}

/** Creates or updates one ticket, then attaches its notice PDF unless that exact file is already there. */
export async function saveRow(upload: LoadedUpload, row: ImportRow): Promise<{ ok: boolean; message: string; ticketId?: string }> {
  const t = row.ticket;
  const ex = row.existing;
  let ticketId = ex?.id;
  if (!ex) {
    const res = await adminFetch("/api/admin/tickets", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        ...tripFields(row.trip),
        customerId: row.trip?.customerId ?? null,
        vehicleId: row.trip?.vehicleId ?? row.match.vehicleId ?? "",
        licensePlate: t.plate,
        ticketType: t.ticketType,
        violationDate: t.violationDate,
        state: t.state || "NJ",
        municipality: t.municipality,
        courtId: t.courtId,
        prefix: t.prefix,
        ticketNumber: t.ticketNumber,
        amountDue: t.amountDue ?? 0,
        status: "unpaid",
        notes: buildImportNotes(t),
      }),
    });
    const j = await res.json().catch(() => null);
    if (!res.ok || !j?.data?.id) return { ok: false, message: j?.message || "Could not create the ticket" };
    ticketId = j.data.id as string;
  } else {
    // Existing ticket: fill blanks, take a newer amount, add the notice lines; never undo staff edits.
    const updates: Record<string, unknown> = { id: ex.id };
    if (!row.keepExistingTrip && row.trip) {
      Object.assign(updates, tripFields(row.trip));
      if (row.trip.customerId) updates.customerId = row.trip.customerId;
      if (!ex.vehicle_id && row.trip.vehicleId) updates.vehicleId = row.trip.vehicleId;
    }
    if (!ex.license_plate && t.plate) updates.licensePlate = t.plate;
    // Tickets entered before the import existed were saved as "traffic" by default; a court notice
    // that reads the ticket as parking corrects that.
    if (ex.ticket_type === "traffic" && t.ticketType === "parking") updates.ticketType = "parking";
    if (!ex.violation_date && t.violationDate) updates.violationDate = t.violationDate;
    if (!ex.municipality && t.municipality) updates.municipality = t.municipality;
    if (!ex.court_id && t.courtId) updates.courtId = t.courtId;
    if (!ex.prefix && t.prefix) updates.prefix = t.prefix;
    if (t.amountDue != null && t.amountDue > 0 && Number(ex.amount_due || 0) !== t.amountDue) updates.amountDue = t.amountDue;
    const notes = buildImportNotes(t, ex.notes || "");
    if (notes !== (ex.notes || "")) updates.notes = notes;
    if (Object.keys(updates).length > 1) {
      const res = await adminFetch("/api/admin/tickets", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(updates),
      });
      if (!res.ok) {
        const j = await res.json().catch(() => null);
        return { ok: false, message: j?.message || j?.error || "Could not update the ticket" };
      }
    }
  }

  const pdf = await pagesToPdf(upload, t.pages);
  const label = [t.courtId, t.prefix, t.ticketNumber].filter(Boolean).join("-");
  const fileName = `notice-${label}-${await sha8(pdf)}.pdf`;
  if (row.noticeFiles.includes(fileName)) return { ok: true, message: ex ? "Updated (notice already attached)" : "Created", ticketId };
  const fd = new FormData();
  fd.append("file", new File([pdf as BlobPart], fileName, { type: "application/pdf" }));
  fd.append("kind", "citation");
  fd.append("ticketId", ticketId!);
  const up = await adminFetch("/api/admin/tickets/evidence", { method: "POST", body: fd, timeoutMs: 60_000 });
  const uj = await up.json().catch(() => null);
  if (!up.ok || !uj?.success) {
    return { ok: false, message: `${ex ? "Updated" : "Created"}, but the notice PDF did not attach: ${uj?.message || "upload failed"}`, ticketId };
  }
  return { ok: true, message: ex ? "Updated + notice attached" : "Created + notice attached", ticketId };
}
