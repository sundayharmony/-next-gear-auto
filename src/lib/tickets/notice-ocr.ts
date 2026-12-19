/**
 * Free notice reader: turns OCR text of one New Jersey municipal court notice page (the
 * statewide "MCS" layout: header "0906-P52-263700 … Pg 1 of 2", a Court ID / Prefix /
 * Ticket Number table, "License Plate Number:", "Total Amount Due:") into the same
 * per-page shape the Claude reader returns. Pure functions, unit-tested on real scans.
 */
import type { ExtractedPage, ExtractedTicket } from "@/lib/tickets/notice-import";

const MONTHS = ["january", "february", "march", "april", "may", "june", "july", "august", "september", "october", "november", "december"];

function iso(y: number, m: number, d: number): string | null {
  if (m < 1 || m > 12 || d < 1 || d > 31 || y < 2000 || y > 2100) return null;
  return `${y}-${String(m).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
}

/** "November 11, 2026" -> 2026-11-11. */
function longDate(s: string | undefined): string {
  const m = /([A-Za-z]{3,9})\.?\s+(\d{1,2}),?\s+(\d{4})/.exec(s ?? "");
  if (!m) return "";
  const month = MONTHS.findIndex((n) => n.startsWith(m[1].toLowerCase().slice(0, 3))) + 1;
  return month ? iso(Number(m[3]), month, Number(m[2])) ?? "" : "";
}

/** Digits OCR often reads as letters. Only used inside fields that must be numeric. */
const digitFix = (s: string) => s.replace(/[Oo]/g, "0").replace(/[Il|]/g, "1");

/** One-character difference (same length). */
function oneOff(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let d = 0;
  for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) d++;
  return d === 1;
}

/** MM/DD/YYYY anywhere in s. A misread year (2626) is fixed to the notice year when one digit off. */
function shortDate(s: string, year: number | null): string {
  const m = /([0-9OoIl]{2})\s*\/\s*([0-9OoIl]{2})\s*\/\s*([0-9OoIl]{4})/.exec(s);
  if (!m) return "";
  let y = Number(digitFix(m[3]));
  if ((y < 2000 || y > 2100) && year && oneOff(String(y), String(year))) y = year;
  return iso(y, Number(digitFix(m[1])), Number(digitFix(m[2]))) ?? "";
}

/** "QO1" -> Q01, "PO1" -> P01, "E£26" -> E26, "Cc" -> C. NJ prefixes are a letter plus 0-2 digits. */
export function normalizePrefix(raw: string): string {
  const s = raw.toUpperCase().replace(/[^A-Z0-9]/g, "");
  const letter = /[A-Z]/.exec(s);
  if (!letter) return "";
  const rest = digitFix(s.slice(letter.index + 1)).replace(/[^0-9]/g, "");
  // "Qo02": OCR read the zero twice (once as a letter). The real digits are the last two.
  return letter[0] + (rest.length > 2 ? rest.slice(-2) : rest);
}

const ROW = /^\W*(\S{3,5})\s+(?:[A-Za-z]{1,2}\s+(?=[A-Za-z]))?([A-Za-z][A-Za-z0-9£€]{0,3})[\s\-—–\]\[|:;.,~_]+([0-9OoIl|]{6})(?![0-9])(.*)$/;
const CODE = /\b(\d{1,2}:\d{1,2}(?:\.\d+)?-[0-9A-Za-z.]+(?:\([A-Za-z0-9]+\))?)/;
const AMOUNT = /\$\s?(\d{1,4}[.,]\d{2})/;

function parseRow(
  line: string,
  ctx: { courtId: string; year: number | null; hasPlateColumn: boolean },
): { ticket: ExtractedTicket; dateOk: boolean; prefixGarbled: boolean } | null {
  const m = ROW.exec(line);
  if (!m) return null;
  const number = digitFix(m[3]);
  if (!/^\d{6}$/.test(number)) return null;
  const prefix = normalizePrefix(m[2]);
  if (!prefix) return null;
  let courtId = digitFix(m[1]).replace(/[^0-9]/g, "");
  if (courtId.length !== 4) {
    // "09086" or a garbled court: use the court the notice header names.
    const c = ctx.courtId;
    courtId = c;
  }
  if (!/^\d{4}$/.test(courtId)) return null;

  const rest = m[4];
  const violationDate = shortDate(rest, ctx.year);
  const code = CODE.exec(rest)?.[1] ?? "";
  const amount = AMOUNT.exec(rest);
  let plate = "";
  if (ctx.hasPlateColumn) {
    const beforeDate = rest.split(/[0-9OoIl]{2}\s*\/\s*[0-9OoIl]{2}\s*\//)[0];
    const tok = beforeDate.split(/\s+/).map((t) => t.replace(/[^A-Za-z0-9!|]/g, "")).filter((t) => t.length >= 5 && t.length <= 8);
    plate = (tok[0] ?? "").toUpperCase();
  }
  return {
    dateOk: Boolean(violationDate),
    // Letters after the prefix letter ("PR", "Cc") mean the digits were misread.
    prefixGarbled: /^[A-Za-z][A-Za-z]/.test(m[2].replace(/[^A-Za-z0-9]/g, "")) && !/^[A-Za-z][OoIl]/.test(m[2]),
    ticket: {
      courtId,
      prefix,
      ticketNumber: number,
      violationDate,
      violationTime: "",
      plate,
      plateState: "",
      amountDue: amount ? Number(amount[1].replace(",", ".")) : null,
      violationCode: code,
      description: "",
      ticketType: "parking",
      crossedOut: false,
    },
  };
}

function titleCase(s: string): string {
  return s.toLowerCase().replace(/\b([a-z])/g, (c) => c.toUpperCase()).replace(/\bOr\b/g, "or").replace(/\bIn\b/g, "in");
}

export interface OcrPageResult extends ExtractedPage {
  /** Table rows that could not be read (usually crossed out by hand). */
  unreadableRows: number;
}

export function parseNoticeText(raw: string, page: number): OcrPageResult {
  const text = raw.replace(/\r/g, "");
  const lines = text.split("\n").map((l) => l.trim()).filter(Boolean);

  // Header: "0906-P52-263700 11/11/2026, 04:59:04 AM Pg 1 of 2 Trans ID: MCS…"
  let header: { courtId: string; prefix: string; ticketNumber: string } | null = null;
  let pageOf: number | null = null;
  for (const l of lines.slice(0, 3)) {
    const h = /(\d{4})\s*-\s*([A-Za-z][A-Za-z0-9£€]{0,3})\s*-\s*([0-9OoIl]{6})/.exec(l);
    if (h && !header) header = { courtId: h[1], prefix: normalizePrefix(h[2]), ticketNumber: digitFix(h[3]) };
    const p = /P\s*g\s*([0-9ITl])\s*(?:0\s*)?[o0O]\s*f\s*(\d)/.exec(l);
    if (p && pageOf == null) pageOf = Number(p[1].replace(/[ITl]/, "1"));
  }

  const noticeDate = longDate(/Notice\s+Date:?\s*([A-Za-z]+\.?\s+\d{1,2},?\s+\d{4})/i.exec(text)?.[1]);
  const year = noticeDate ? Number(noticeDate.slice(0, 4)) : null;
  const courtM = /Court\s+Date:?\s*([A-Za-z]+\.?\s+\d{1,2},?\s+\d{4})(?:\s*(?:-|at)\s*(\d{1,2}:\d{2}\s*[ap]\.?\s*m\.?))?/i.exec(text);
  const respondBy = longDate(/(?:paid|address|pay(?:ment)?)\s+by\s+([A-Za-z]+\.?\s+\d{1,2},?\s+\d{4})/i.exec(text)?.[1]);

  // Court: the right-hand letterhead prints the town on the line before "Municipal Court".
  let courtName = "";
  const muniIdx = lines.slice(0, 14).findIndex((l) => /^\W*Municipal\s+Court\W*$/i.test(l));
  if (muniIdx > 0) courtName = lines[muniIdx - 1].replace(/[^A-Za-z .'-]/g, "").trim();
  if (!courtName) courtName = /([A-Z][A-Za-z.' ]+?)\s+Municipal\b/.exec(lines.slice(0, 8).join("\n"))?.[1]?.trim() ?? "";
  if (courtName) courtName = `${courtName} Municipal Court`;

  const titleLine = lines.find((l) => /failure\s+to\s+appear\s+notice/i.test(l))
    ?? lines.find((l) => {
      const letters = l.replace(/[^A-Za-z]/g, "");
      return letters.length > 15 && /NOTICE|HEARING|COURT\s+DATE/.test(l) && letters.replace(/[^A-Z]/g, "").length / letters.length > 0.8;
    });
  const noticeTitle = titleLine ? titleCase(titleLine.replace(/[^A-Za-z' ]/g, " ").replace(/\s+/g, " ").trim()) : "";

  const vs = /State\s+of\s+NJ\s+vs\.?\s+([A-Za-z][A-Za-z .]+?)\s*$/m.exec(text)?.[1];
  const addrLine = lines.find((l) => /Notice\s+Date/i.test(l));
  const addressedTo = (vs ?? (addrLine ? addrLine.split(/Notice\s+Date/i)[0] : ""))
    .replace(/[^A-Za-z .]/g, " ").trim().split(/\s+/)
    .filter((w, i, a) => !(i === a.length - 1 && w.length <= 3 && /[a-z]/.test(w) && i > 1))
    .join(" ");

  const hearing: string[] = [];
  if (/Virtual\s+Court\s+Hearing/i.test(text)) hearing.push("Virtual hearing");
  const platform = /Platform:\s*([A-Za-z]+)/i.exec(text)?.[1];
  if (platform) hearing.push(platform.toUpperCase());
  const meeting = /Meeting\s+ID:?\s*(\d{6,})/i.exec(text)?.[1];
  if (meeting) hearing.push(`Meeting ID ${meeting}`);
  const passcode = /Passcode:?\s*(\w+)/i.exec(text)?.[1];
  if (passcode) hearing.push(`Passcode ${passcode}`);

  // Ticket table.
  const hasPlateColumn = /License\s+Plate\s+Number\s+Violation/i.test(text);
  const ctx = { courtId: header?.courtId ?? "", year, hasPlateColumn };
  const tickets: ExtractedTicket[] = [];
  const garbled = new Set<ExtractedTicket>();
  let unreadableRows = 0;
  const headIdx = lines.findIndex((l) => /Ticket\s+Number/i.test(l));
  if (headIdx >= 0) {
    for (const l of lines.slice(headIdx + 1, headIdx + 30)) {
      if (/License\s+Plate\s+Number:|Total\s+(Amount\s+)?Due|By\s+Order|Translate/i.test(l)) break;
      const row = parseRow(l, ctx);
      if (!row) {
        // A line that starts like a ticket row (court ID or prefix) but could not be read.
        if (/^\W*\d{4}\s+[A-Za-z]/.test(l)) unreadableRows++;
        continue;
      }
      if (!row.dateOk) {
        unreadableRows++;
        continue;
      }
      // The printed header is the cleanest copy of the first ticket's prefix.
      if (header && header.prefix && row.ticket.ticketNumber === header.ticketNumber && row.ticket.courtId === header.courtId) {
        row.ticket.prefix = header.prefix;
        row.prefixGarbled = false;
      }
      if (!tickets.some((t) => t.prefix === row.ticket.prefix && t.ticketNumber === row.ticket.ticketNumber)) {
        tickets.push(row.ticket);
        if (row.prefixGarbled) garbled.add(row.ticket);
      }
    }
  }
  // A misread prefix ("PR") takes the prefix other rows on this notice use with the same letter.
  for (const t of garbled) {
    const counts = new Map<string, number>();
    for (const o of tickets) if (!garbled.has(o) && o.prefix[0] === t.prefix[0] && o.prefix.length > 1) counts.set(o.prefix, (counts.get(o.prefix) ?? 0) + 1);
    const best = [...counts.entries()].sort((a, b) => b[1] - a[1])[0];
    if (best) t.prefix = best[0];
  }
  // The header always names the first ticket on the notice; if its row was unreadable it was
  // usually crossed out by hand.
  if (header && /^\d{6}$/.test(header.ticketNumber) && header.prefix && (pageOf ?? 1) === 1
    && !tickets.some((t) => t.ticketNumber === header!.ticketNumber && t.prefix === header!.prefix)) {
    tickets.unshift({
      courtId: header.courtId, prefix: header.prefix, ticketNumber: header.ticketNumber, violationDate: "", violationTime: "",
      plate: "", plateState: "", amountDue: null, violationCode: "", description: "Row unreadable on the scan (often crossed out)",
      ticketType: "parking", crossedOut: unreadableRows > 0,
    });
  }

  const pagePlate = /License\s+Plate\s+Number:\s*([A-Za-z0-9!|]{4,8})/i.exec(text)?.[1]?.toUpperCase() ?? "";
  const total = /Total\s+(?:Amount\s+)?Due:?\s*\$\s?(\d{1,5}[.,]\d{2})/i.exec(text)?.[1];
  const totalNum = total ? Number(total.replace(",", ".")) : null;
  const traffic = !/parking\s+ticket/i.test(text);
  for (const t of tickets) {
    if (!t.plate && pagePlate) t.plate = pagePlate;
    if (t.amountDue == null && totalNum != null && tickets.length === 1) t.amountDue = totalNum;
    // Parking: ordinances and N.J.S.A. 39:4-135..138; other Title 39 codes are moving/registration.
    if (traffic && /^39:(?!4-13[5-9])/.test(t.violationCode)) t.ticketType = "traffic";
  }
  if (totalNum != null && tickets.length > 1) hearing.push(`Total due for the ${tickets.length} tickets on this notice: $${totalNum.toFixed(2)}`);

  return {
    page,
    continuationOfPrevious: (pageOf ?? 1) >= 2 || (tickets.length === 0 && !noticeDate && page > 1),
    noticeTitle,
    courtName,
    noticeDate,
    courtDate: longDate(courtM?.[1]),
    courtTime: courtM?.[2]?.replace(/\s+/g, " ") ?? "",
    respondBy,
    addressedTo,
    hearingDetails: hearing.join(", "),
    tickets,
    unreadableRows,
  };
}
