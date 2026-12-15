/**
 * Ticket notice import: the shapes Claude returns for each scanned page, and the pure
 * logic that turns pages into one row per ticket (grouping continuation pages, merging a
 * ticket seen on several notices, building notes). No I/O here, so it is unit-tested.
 */
import { findCourtByCode } from "@/lib/disputes/court-codes";

export interface ExtractedTicket {
  courtId: string;
  prefix: string;
  ticketNumber: string;
  /** YYYY-MM-DD, or "" when the notice does not show it. */
  violationDate: string;
  /** HH:MM (24h), or "" when the notice does not show it. */
  violationTime: string;
  plate: string;
  plateState: string;
  amountDue: number | null;
  violationCode: string;
  description: string;
  ticketType: "parking" | "traffic";
  /** The row is crossed out / struck through on this notice. */
  crossedOut: boolean;
}

export interface ExtractedPage {
  /** 1-based page number across everything uploaded in this import. */
  page: number;
  /** True when this page continues the notice on the page before it (page 2 of 2, back side). */
  continuationOfPrevious: boolean;
  noticeTitle: string;
  courtName: string;
  /** YYYY-MM-DD or "". */
  noticeDate: string;
  /** YYYY-MM-DD or "". */
  courtDate: string;
  courtTime: string;
  /** YYYY-MM-DD or "": the date the notice says to respond or pay by. */
  respondBy: string;
  addressedTo: string;
  hearingDetails: string;
  tickets: ExtractedTicket[];
}

export interface NoticeInfo {
  pages: number[];
  title: string;
  courtName: string;
  noticeDate: string;
  courtDate: string;
  courtTime: string;
  respondBy: string;
  addressedTo: string;
  hearingDetails: string;
}

export interface ImportedTicket {
  key: string;
  courtId: string;
  municipality: string;
  state: string;
  prefix: string;
  ticketNumber: string;
  violationDate: string;
  violationTime: string;
  plate: string;
  amountDue: number | null;
  violationCode: string;
  description: string;
  ticketType: "parking" | "traffic";
  /** Crossed out on every notice it appears on. */
  crossedOut: boolean;
  /** Pages (1-based, sorted) that make up this ticket's court notice file. */
  pages: number[];
  notices: NoticeInfo[];
}

export interface GroupResult {
  tickets: ImportedTicket[];
  /** Pages that held no ticket and did not continue a notice. */
  unrecognizedPages: number[];
}

const clean = (s: string | null | undefined) => (s ?? "").trim();
export const normalizeToken = (s: string | null | undefined) => clean(s).toUpperCase().replace(/[^A-Z0-9]/g, "");
export const normalizePlate = normalizeToken;
/** Ticket numbers compare without leading zeros ("012691" and "12691" are the same ticket). */
const numberKey = (s: string | null | undefined) => normalizeToken(s).replace(/^0+(?=.)/, "");

/** Dedupe key: court + prefix + number, ignoring spaces, dashes and case. */
export function ticketKey(t: { courtId?: string; prefix?: string; ticketNumber: string }): string {
  return [normalizeToken(t.courtId), normalizeToken(t.prefix), numberKey(t.ticketNumber)].join("|");
}

/** True when a stored ticket is the same ticket as an extracted one (court/prefix may be blank on either side). */
export function isSameTicket(
  a: { courtId?: string | null; prefix?: string | null; ticketNumber?: string | null },
  b: { courtId?: string | null; prefix?: string | null; ticketNumber?: string | null },
): boolean {
  const na = numberKey(a.ticketNumber);
  if (!na || na !== numberKey(b.ticketNumber)) return false;
  const pa = normalizeToken(a.prefix), pb = normalizeToken(b.prefix);
  if (pa && pb && pa !== pb) return false;
  const ca = normalizeToken(a.courtId), cb = normalizeToken(b.courtId);
  if (ca && cb && ca !== cb) return false;
  return true;
}

/** "East Orange Municipal Court" -> "East Orange". The notice letterhead wins over the court-code table. */
export function municipalityFromCourtName(courtName: string | null | undefined): string {
  const m = /^\s*(?:city of\s+|township of\s+|borough of\s+)?(.+?)\s+(?:joint\s+|central\s+)?municipal\s+court\b/i.exec(courtName ?? "");
  return m ? m[1].trim() : "";
}

function noticeFromPage(p: ExtractedPage): NoticeInfo {
  return {
    pages: [p.page],
    title: clean(p.noticeTitle),
    courtName: clean(p.courtName),
    noticeDate: clean(p.noticeDate),
    courtDate: clean(p.courtDate),
    courtTime: clean(p.courtTime),
    respondBy: clean(p.respondBy),
    addressedTo: clean(p.addressedTo),
    hearingDetails: clean(p.hearingDetails),
  };
}

function fillBlank(target: NoticeInfo, from: NoticeInfo) {
  for (const k of ["title", "courtName", "noticeDate", "courtDate", "courtTime", "respondBy", "addressedTo", "hearingDetails"] as const) {
    if (!target[k] && from[k]) target[k] = from[k];
  }
}

/**
 * Groups extracted pages into notices (a continuation page joins the notice before it), then
 * returns one row per distinct ticket. A ticket listed on several notices gets all their pages.
 */
export function groupNoticePages(pages: ExtractedPage[]): GroupResult {
  const sorted = [...pages].sort((a, b) => a.page - b.page);
  const notices: { info: NoticeInfo; tickets: ExtractedTicket[] }[] = [];
  const unrecognizedPages: number[] = [];

  for (const p of sorted) {
    const current = notices[notices.length - 1];
    const tickets = (p.tickets || []).filter((t) => normalizeToken(t.ticketNumber));
    if (p.continuationOfPrevious && current) {
      current.info.pages.push(p.page);
      fillBlank(current.info, noticeFromPage(p));
      current.tickets.push(...tickets);
    } else if (tickets.length > 0) {
      notices.push({ info: noticeFromPage(p), tickets: [...tickets] });
    } else {
      unrecognizedPages.push(p.page);
    }
  }

  const byKey = new Map<string, ImportedTicket>();
  for (const n of notices) {
    for (const t of n.tickets) {
      const courtId = normalizeToken(t.courtId);
      const court = findCourtByCode(courtId);
      const existing = [...byKey.values()].find((x) => isSameTicket(x, t));
      if (!existing) {
        byKey.set(ticketKey(t), {
          key: ticketKey(t),
          courtId,
          municipality: municipalityFromCourtName(n.info.courtName) || court?.municipality || "",
          state: court?.state ?? (clean(t.plateState) || "NJ"),
          prefix: normalizeToken(t.prefix),
          ticketNumber: normalizeToken(t.ticketNumber),
          violationDate: clean(t.violationDate),
          violationTime: clean(t.violationTime),
          plate: normalizePlate(t.plate),
          amountDue: t.amountDue ?? null,
          violationCode: clean(t.violationCode),
          description: clean(t.description),
          ticketType: t.ticketType === "traffic" ? "traffic" : "parking",
          crossedOut: Boolean(t.crossedOut),
          pages: [...n.info.pages],
          notices: [n.info],
        });
        continue;
      }
      // Same ticket on another notice: keep the first non-blank value, newest amount, all pages.
      if (!existing.courtId && courtId) {
        existing.courtId = courtId;
        existing.municipality = court?.municipality ?? existing.municipality;
      }
      if (!existing.prefix) existing.prefix = normalizeToken(t.prefix);
      if (!existing.violationDate) existing.violationDate = clean(t.violationDate);
      if (!existing.violationTime) existing.violationTime = clean(t.violationTime);
      if (!existing.plate) existing.plate = normalizePlate(t.plate);
      if (!existing.violationCode) existing.violationCode = clean(t.violationCode);
      if (!existing.description) existing.description = clean(t.description);
      if (t.amountDue != null && t.amountDue > 0) existing.amountDue = t.amountDue;
      existing.crossedOut = existing.crossedOut && Boolean(t.crossedOut);
      if (!existing.notices.includes(n.info)) existing.notices.push(n.info);
      existing.pages = [...new Set([...existing.pages, ...n.info.pages])].sort((a, b) => a - b);
    }
  }
  return { tickets: [...byKey.values()], unrecognizedPages };
}

function fmtDate(ymd: string): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(ymd);
  if (!m) return ymd;
  const d = new Date(Date.UTC(+m[1], +m[2] - 1, +m[3]));
  return d.toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric", timeZone: "UTC" });
}

/** Human time from HH:MM (24h). */
export function fmtTime(hhmm: string): string {
  const m = /^(\d{1,2}):(\d{2})/.exec(hhmm);
  if (!m) return hhmm;
  const h = +m[1];
  return `${((h + 11) % 12) + 1}:${m[2]} ${h < 12 ? "AM" : "PM"}`;
}

/** One line per notice, so re-importing the same notice never repeats a line. */
export function noticeNoteLine(n: NoticeInfo): string {
  const parts = [`Notice${n.noticeDate ? ` dated ${fmtDate(n.noticeDate)}` : ""}${n.title ? `: ${n.title}` : ""}${n.courtName ? ` (${n.courtName})` : ""}.`];
  if (n.courtDate) parts.push(`Court date ${fmtDate(n.courtDate)}${n.courtTime ? ` ${n.courtTime}` : ""}.`);
  if (n.respondBy) parts.push(`Respond by ${fmtDate(n.respondBy)}.`);
  if (n.hearingDetails) parts.push(n.hearingDetails.replace(/\s+/g, " ").slice(0, 200));
  if (n.addressedTo) parts.push(`Addressed to ${n.addressedTo}.`);
  return parts.join(" ");
}

/** Notes for an imported ticket; existing notes are kept and only new lines are added. */
export function buildImportNotes(t: ImportedTicket, existingNotes = ""): string {
  const lines: string[] = [];
  const add = (line: string) => {
    if (line && !existingNotes.includes(line) && !lines.includes(line)) lines.push(line);
  };
  const violation = [t.violationCode, t.description].filter(Boolean).join(" ");
  if (violation) add(`Violation: ${violation}${t.violationTime ? ` at ${fmtTime(t.violationTime)}` : ""}.`);
  else if (t.violationTime) add(`Violation time: ${fmtTime(t.violationTime)}.`);
  for (const n of t.notices) add(noticeNoteLine(n));
  if (t.crossedOut) add("Crossed out on the uploaded notice.");
  return [existingNotes.trim(), ...lines].filter(Boolean).join("\n");
}
