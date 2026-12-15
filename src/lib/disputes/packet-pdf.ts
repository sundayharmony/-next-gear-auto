import fs from "fs/promises";
import path from "path";
import { PDFArray, PDFDocument, PDFRawStream, StandardFonts, decodePDFRawStream, rgb, type PDFFont, type PDFImage, type PDFPage } from "pdf-lib";
import { CONTACT_INFO } from "@/lib/constants";
import { pdfSafe } from "@/lib/agreement/agreement-pdf";
import { notarizationLabel } from "./municipal-guidance";
import { findCourtByCode } from "./court-codes";
import { CHECK_NOTICE_FOR_ADDRESS, courtMailingFor, type CourtMailing } from "./court-mailing";
import { PLEA_FORM_LABEL, buildPleaFormPdf, pleaFormValues } from "./plea-form";
import { logger } from "@/lib/utils/logger";
import { countersignAgreementCopy } from "./agreement-countersign";
import { defaultSigners } from "./signers";
import type { ChecklistItem, PacketData, PacketFile } from "./packet-data";

const W = 612, H = 792, M = 54, TOP = H - 92, BOTTOM = 60;
const NAVY = rgb(0, 31 / 255, 150 / 255);
const INK = rgb(0.13, 0.13, 0.13);
const MUTED = rgb(0.4, 0.4, 0.4);
const RULE = rgb(0.8, 0.8, 0.84);
const GREEN = rgb(0.1, 0.5, 0.25);
const RED = rgb(0.75, 0.15, 0.15);
const AMBER = rgb(0.7, 0.45, 0.05);

function sniffImage(b: Uint8Array): "png" | "jpg" | "webp" | null {
  if (b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47) return "png";
  if (b[0] === 0xff && b[1] === 0xd8) return "jpg";
  if (b[0] === 0x52 && b[1] === 0x49 && b[2] === 0x46 && b[3] === 0x46 && b[8] === 0x57 && b[9] === 0x45 && b[10] === 0x42 && b[11] === 0x50) return "webp";
  return null;
}

/** Hex of a Helvetica (WinAnsi) text run, as pdf-lib writes it into content streams. */
const hexOf = (t: string) => Array.from(t, (ch) => ch.charCodeAt(0).toString(16).toUpperCase().padStart(2, "0")).join("");
const SUMMARY_MARKER = hexOf("RENTAL SUMMARY (BOOKING DETAILS)");

/** Index of the agreement's "Rental Summary (Booking Details)" page (pricing, insurance status, signing log), if any. */
export function rentalSummaryPages(src: PDFDocument): number[] {
  const out: number[] = [];
  src.getPages().forEach((page, i) => {
    try {
      const c = page.node.Contents();
      const streams = c instanceof PDFArray ? c.asArray().map((r) => src.context.lookup(r)) : [c];
      const text = streams
        .filter((st): st is PDFRawStream => st instanceof PDFRawStream)
        .map((st) => Buffer.from(decodePDFRawStream(st).decode()).toString("latin1"))
        .join("");
      if (text.toUpperCase().includes(SUMMARY_MARKER) || text.includes("RENTAL SUMMARY (BOOKING DETAILS)")) out.push(i);
    } catch { /* unreadable stream: keep the page */ }
  });
  // Never strip a one-page document down to nothing.
  return out.length < src.getPageCount() ? out : [];
}

class Packet {
  doc!: PDFDocument;
  font!: PDFFont;
  bold!: PDFFont;
  logo!: PDFImage;
  page!: PDFPage;
  y = 0;
  generated = new Set<PDFPage>();
  sections: { label: string; page: number }[] = [];

  constructor(private d: PacketData, private headerLabel = "Ticket") {}

  async init() {
    this.doc = await PDFDocument.create();
    this.font = await this.doc.embedFont(StandardFonts.Helvetica);
    this.bold = await this.doc.embedFont(StandardFonts.HelveticaBold);
    const logoBytes = await fs.readFile(path.join(process.cwd(), "public/images/logo.png"));
    this.logo = await this.doc.embedPng(new Uint8Array(logoBytes));
  }

  newPage(): PDFPage {
    this.page = this.doc.addPage([W, H]);
    this.generated.add(this.page);
    const lw = 110;
    const lh = (this.logo.height / this.logo.width) * lw;
    this.page.drawImage(this.logo, { x: M, y: H - 30 - lh, width: lw, height: lh });
    const r = `${this.headerLabel} | ${pdfSafe(this.d.ticketLabel)}`;
    this.page.drawText(r, { x: W - M - this.font.widthOfTextAtSize(r, 9), y: H - 44, size: 9, font: this.font, color: MUTED });
    this.page.drawLine({ start: { x: M, y: H - 38 - lh }, end: { x: W - M, y: H - 38 - lh }, thickness: 1.2, color: NAVY });
    this.y = TOP;
    return this.page;
  }

  section(label: string) {
    this.newPage();
    this.sections.push({ label, page: this.doc.getPageCount() });
    this.heading(label);
  }

  /** True right after section() drew its heading, so the first file can share that page. */
  get freshSection() { return this.y === TOP - 30 && this.generated.has(this.page); }

  need(h: number) { if (this.y - h < BOTTOM) { this.newPage(); } }

  heading(text: string) {
    this.need(30);
    this.page.drawText(pdfSafe(text), { x: M, y: this.y - 14, size: 16, font: this.bold, color: NAVY });
    this.y -= 30;
  }
  sub(text: string) {
    this.need(24);
    this.page.drawText(pdfSafe(text), { x: M, y: this.y - 10, size: 11, font: this.bold, color: INK });
    this.y -= 20;
  }

  wrap(text: string, size: number, width: number, font = this.font): string[] {
    const out: string[] = [];
    for (const para of pdfSafe(text).split("\n")) {
      let line = "";
      for (const word of para.split(/\s+/)) {
        const t = line ? `${line} ${word}` : word;
        if (font.widthOfTextAtSize(t, size) > width && line) { out.push(line); line = word; } else line = t;
      }
      out.push(line);
    }
    return out;
  }

  para(text: string, size = 10, color = INK, indent = 0) {
    for (const ln of this.wrap(text, size, W - 2 * M - indent)) {
      this.need(size + 4);
      this.page.drawText(ln, { x: M + indent, y: this.y - size, size, font: this.font, color });
      this.y -= size + 4;
    }
    this.y -= 4;
  }

  /** Label/value row. With missingNote null (court copy), an empty value omits the row entirely. */
  kv(label: string, value: string | null | undefined, missingNote: string | null = "NOT ON FILE") {
    const v = (value ?? "").toString().trim();
    if (!v && missingNote === null) return;
    const lines = this.wrap(v || missingNote || "", 10, W - 2 * M - 160);
    this.need(lines.length * 14 + 4);
    this.page.drawText(pdfSafe(label), { x: M, y: this.y - 10, size: 9, font: this.bold, color: MUTED });
    lines.forEach((ln, i) => {
      this.page.drawText(ln, { x: M + 160, y: this.y - 10 - i * 14, size: 10, font: v ? this.font : this.bold, color: v ? INK : RED });
    });
    this.y -= lines.length * 14 + 4;
    this.page.drawLine({ start: { x: M, y: this.y + 1 }, end: { x: W - M, y: this.y + 1 }, thickness: 0.4, color: RULE });
  }

  /** "Mail to" block: the court's verified mailing address, or a pointer to the notice when unverified. */
  mailTo(m: CourtMailing | null) {
    const lines = m ? [m.court, ...m.lines] : [];
    const h = m ? 12 + lines.length * 13 : 34;
    this.y -= 10;
    this.need(h + 6);
    const top = this.y;
    this.page.drawRectangle({ x: M, y: top - h, width: W - 2 * M, height: h, borderColor: NAVY, borderWidth: 0.8 });
    this.page.drawText("MAIL TO", { x: M + 10, y: top - 15, size: 9, font: this.bold, color: NAVY });
    if (m) {
      lines.forEach((ln, i) => this.page.drawText(pdfSafe(ln), { x: M + 160, y: top - 15 - i * 13, size: 10, font: i === 0 ? this.bold : this.font, color: INK }));
    } else {
      for (const [i, ln] of this.wrap(CHECK_NOTICE_FOR_ADDRESS, 9.5, W - 2 * M - 170).entries()) {
        this.page.drawText(ln, { x: M + 160, y: top - 15 - i * 12, size: 9.5, font: this.font, color: INK });
      }
    }
    this.y = top - h - 4;
  }

  /** Embeds a JPG/PNG (sniffed from the bytes, not the file name); WebP is converted to PNG when possible. */
  async embed(file: PacketFile): Promise<PDFImage | null> {
    const b = file.bytes;
    if (!b || b.length < 12) return null;
    const kind = sniffImage(b);
    try {
      if (kind === "png") return await this.doc.embedPng(b);
      if (kind === "jpg") return await this.doc.embedJpg(b);
      if (kind === "webp") {
        const sharp = (await import("sharp")).default;
        return await this.doc.embedPng(new Uint8Array(await sharp(Buffer.from(b)).png().toBuffer()));
      }
    } catch { /* unsupported or unreadable */ }
    return null;
  }

  /** Draws up to two images side by side on the current page (e.g. ID front and back). */
  async imagesInline(files: PacketFile[], maxH = 200): Promise<PacketFile[]> {
    const embedded: { img: PDFImage; label: string }[] = [];
    const failed: PacketFile[] = [];
    for (const f of files) {
      const img = await this.embed(f);
      if (img) embedded.push({ img, label: f.label }); else failed.push(f);
    }
    if (!embedded.length) return failed;
    const gap = 16, colW = (W - 2 * M - gap) / 2;
    const sized = embedded.map((e) => {
      const s = Math.min(colW / e.img.width, maxH / e.img.height);
      return { ...e, w: e.img.width * s, h: e.img.height * s };
    });
    const rowH = Math.max(...sized.map((e) => e.h)) + 22;
    this.need(rowH + 8);
    sized.forEach((e, i) => {
      const x = M + i * (colW + gap);
      this.page.drawText(pdfSafe(e.label), { x, y: this.y - 11, size: 9, font: this.bold, color: MUTED });
      this.page.drawImage(e.img, { x, y: this.y - 18 - e.h, width: e.w, height: e.h });
      this.page.drawRectangle({ x, y: this.y - 18 - e.h, width: e.w, height: e.h, borderColor: RULE, borderWidth: 0.6 });
    });
    this.y -= rowH + 8;
    return failed;
  }

  /** A lettered section that continues on the current page instead of starting a new one. */
  subsection(label: string) {
    this.need(80);
    this.y -= 10;
    this.sections.push({ label, page: this.doc.getPages().indexOf(this.page) + 1 });
    this.heading(label);
  }

  async image(file: PacketFile, caption: string): Promise<boolean> {
    const img = await this.embed(file);
    if (!img) return false;
    if (!this.freshSection) this.newPage();
    this.page.drawText(pdfSafe(caption), { x: M, y: this.y - 12, size: 11, font: this.bold, color: INK });
    const maxW = W - 2 * M, maxH = this.y - 30 - BOTTOM;
    const s = Math.min(maxW / img.width, maxH / img.height, 1.5);
    const w = img.width * s, h = img.height * s;
    this.page.drawImage(img, { x: M + (maxW - w) / 2, y: this.y - 30 - h, width: w, height: h });
    return true;
  }

  /** Copies the pages of an existing PDF as-is (no stamping). skip lists source page indices to leave out. */
  async mergePdf(bytes: Uint8Array, skip: (src: PDFDocument) => number[] = () => []): Promise<number> {
    const src = await PDFDocument.load(bytes, { ignoreEncryption: true });
    const leaveOut = new Set(skip(src));
    const pages = await this.doc.copyPages(src, src.getPageIndices().filter((i) => !leaveOut.has(i)));
    pages.forEach((p) => this.doc.addPage(p));
    return pages.length;
  }

  /** Adds each file; returns names that could not be embedded. */
  async addFiles(files: PacketFile[], title: string): Promise<string[]> {
    const failed: string[] = [];
    for (const f of files) {
      let ok = false;
      if (f.bytes && f.bytes.length) {
        try {
          if (f.contentType === "application/pdf") {
            if (!this.freshSection) this.newPage();
            this.sub(`${title}: ${f.fileName}`);
            this.para("The original document follows on the next page(s), unmodified.", 9, MUTED);
            ok = (await this.mergePdf(f.bytes)) > 0;
          } else ok = await this.image(f, `${title}: ${f.fileName}`);
        } catch { ok = false; }
      }
      if (!ok) failed.push(f.fileName);
    }
    return failed;
  }

  /** Adds each file as its own page(s) with no title page: PDFs as-is, images full page. Returns pages added. */
  async addOriginals(files: PacketFile[], title: string): Promise<number> {
    const before = this.doc.getPageCount();
    for (const f of files) {
      if (!f.bytes || !f.bytes.length) continue;
      try {
        if (f.contentType === "application/pdf") await this.mergePdf(f.bytes);
        else {
          this.y = 0; // never share a page with what came before
          await this.image(f, `${title}: ${f.fileName}`);
        }
      } catch { /* listed on the staff checklist as not embeddable */ }
    }
    return this.doc.getPageCount() - before;
  }

  statusColor(s: ChecklistItem["status"]) { return s === "included" ? GREEN : s === "manual" ? AMBER : RED; }
  statusText(s: ChecklistItem["status"]) { return s === "included" ? "INCLUDED" : s === "manual" ? "MANUAL UPLOAD" : "MISSING"; }

  checklist(items: ChecklistItem[]) {
    for (const it of items) {
      const note = it.status === "included" ? "" : it.note || "";
      const lines = this.wrap(`${it.label}${note ? ` - ${note}` : ""}`, 9.5, W - 2 * M - 110);
      this.need(lines.length * 13 + 6);
      this.page.drawText(this.statusText(it.status), { x: M, y: this.y - 10, size: 8.5, font: this.bold, color: this.statusColor(it.status) });
      lines.forEach((ln, i) => this.page.drawText(ln, { x: M + 100, y: this.y - 10 - i * 13, size: 9.5, font: this.font, color: INK }));
      this.y -= lines.length * 13 + 6;
    }
  }

  fmtDate(v: unknown) { return v ? String(v).slice(0, 10) : ""; }
}

const rentalWindow = (d: PacketData) => {
  const b = d.booking;
  const vd = String(d.ticket.violation_date || "").slice(0, 10);
  if (!vd || !b?.pickup_date || !b?.return_date) return { known: false, inside: false, vd };
  const inside = vd >= String(b.pickup_date).slice(0, 10) && vd <= String(b.return_date).slice(0, 10);
  return { known: true, inside, vd };
};

const renterNameOf = (d: PacketData) => d.booking?.customer_name || d.customer?.name || "";
const utc = (v: unknown) => (v ? String(v).replace("T", " ").slice(0, 16) + " UTC" : "");

/** Files staff attached that the court copy cannot embed (missing bytes or unsupported type). */
export function unembeddableFiles(d: PacketData): string[] {
  const isPdf = (b: Uint8Array) => b[0] === 0x25 && b[1] === 0x50 && b[2] === 0x44 && b[3] === 0x46;
  const ok = (f: PacketFile) => !!f.bytes && f.bytes.length > 12 && (isPdf(f.bytes) || sniffImage(f.bytes) !== null);
  const all = [d.idFront, d.idBack, ...d.citationFiles, ...d.registrationFiles, ...d.supportingFiles].filter(Boolean) as PacketFile[];
  return all.filter((f) => !ok(f)).map((f) => f.fileName);
}

/**
 * Court-facing packet. Contains only what the court needs to identify the lessee:
 * lessor statement, renter identification, the signed agreement, the citation,
 * registration, rental dates and any supporting evidence. Internal checklists,
 * municipality guidance and staff warnings live in buildStaffChecklistPdf.
 */
export async function buildDisputePacketPdf(d: PacketData, generatedAt = new Date()): Promise<Uint8Array> {
  const p = new Packet(d, "Ticket");
  await p.init();
  const t = d.ticket, b = d.booking, c = d.customer, id = d.identity, v = d.vehicle;
  const renterName = renterNameOf(d);
  const vehicleDesc = [v?.year, v?.make, v?.model].filter(Boolean).join(" ");
  const plate = t.license_plate || v?.license_plate;
  const address = [id?.addressLine, id?.cityStateZip].filter(Boolean).join(", ");
  const pickup = [p.fmtDate(b?.pickup_date), b?.pickup_time].filter(Boolean).join(" ");
  const ret = [p.fmtDate(b?.return_date), b?.return_time].filter(Boolean).join(" ");
  const win = rentalWindow(d);
  let n = 0;
  const letter = () => String.fromCharCode(64 + ++n);

  // Cover
  p.newPage();
  p.page.drawText("Lessor Statement and Supporting Evidence", { x: M, y: p.y - 18, size: 20, font: p.bold, color: NAVY });
  p.y -= 36;
  p.para(`Next Gear Auto LLC  |  ${CONTACT_INFO.address}, ${CONTACT_INFO.city}, ${CONTACT_INFO.state} ${CONTACT_INFO.zip}  |  ${CONTACT_INFO.phone}  |  ${CONTACT_INFO.email}`, 9, MUTED);
  p.kv("Ticket / citation no.", d.ticketLabel, null);
  p.kv("Issuing municipality", t.municipality, null);
  const code = findCourtByCode(t.court_id);
  const courtTown = String(t.municipality || "").replace(/\s+municipal court$/i, "").trim() || code?.municipality;
  p.kv("Court", d.municipal?.court?.name || (courtTown ? `${courtTown} Municipal Court${t.court_id ? ` (${t.court_id})` : ""}` : t.court_id), null);
  p.kv("Violation", t.ticket_type === "traffic" ? "Traffic / moving violation" : t.ticket_type === "parking" ? "Parking violation" : t.ticket_type, null);
  p.kv("Violation date", p.fmtDate(t.violation_date), null);
  p.kv("Vehicle", vehicleDesc, null);
  p.kv("License plate", plate, null);
  p.kv("VIN", v?.vin, null);
  p.kv("Lessee (renter)", renterName, null);
  p.kv("Rental agreement no.", b?.id || t.booking_id, null);
  p.kv("Rental period", pickup && ret ? `${pickup} to ${ret}` : "", null);
  p.mailTo(courtMailingFor(t.municipality, t.court_id));
  const contentsY = p.y;

  // Official NJ plea-by-mail form, prefilled from this ticket and placed right after the cover.
  try {
    const first = p.doc.getPageCount() + 1;
    if ((await p.mergePdf(await buildPleaFormPdf(d, { flatten: true, signedAt: generatedAt }))) > 0) p.sections.push({ label: PLEA_FORM_LABEL, page: first });
  } catch (err) {
    logger.error("Plea by mail form could not be added to the packet:", err);
  }

  // Lessor statement: only when the violation is confirmed inside the rental period.
  if (win.inside && renterName) {
    p.section(`${letter()}. Statement of Lessor`);
    p.para(`Next Gear Auto LLC is the owner and lessor of the vehicle described below. On ${win.vd}, the date of the violation identified below, the vehicle was leased to and in the possession of the lessee named below under the written rental agreement included in this packet.`, 10.5);
    p.y -= 4;
    p.sub("Lessee");
    p.kv("Name", renterName, null);
    p.kv("Address", address, null);
    p.kv("Driver's license", id?.licenseNumber ? `${id.licenseNumber}${id.licenseState ? ` (${id.licenseState})` : ""}` : "", null);
    p.sub("Vehicle");
    p.kv("Year / make / model", vehicleDesc, null);
    p.kv("License plate", plate, null);
    p.kv("VIN", v?.vin, null);
    p.sub("Rental");
    p.kv("Rental agreement no.", b?.id, null);
    p.kv("Vehicle picked up", pickup, null);
    p.kv("Vehicle returned / due", ret, null);
    p.sub("Violation");
    p.kv("Ticket / citation no.", d.ticketLabel, null);
    p.kv("Date", win.vd, null);
    p.kv("Municipality", t.municipality, null);
    p.y -= 6;
    p.para("I certify that the foregoing statements made by me are true. I am aware that if any of the foregoing statements made by me are willfully false, I am subject to punishment.", 10);
    p.need(170);
    p.y -= 18;
    const line = (label: string, x: number, w: number) => {
      p.page.drawLine({ start: { x, y: p.y }, end: { x: x + w, y: p.y }, thickness: 0.6, color: INK });
      p.page.drawText(label, { x, y: p.y - 11, size: 8.5, font: p.font, color: MUTED });
    };
    line("Signature of authorized representative", M, 250);
    line("Date", M + 290, 120);
    p.y -= 40;
    line("Printed name and title", M, 250);
    p.y -= 40;
    p.sub("Notary (if required by the court)");
    p.para("Sworn and subscribed before me this ______ day of ____________________, 20____.", 9.5);
    p.y -= 22;
    line("Notary Public", M, 250);
    line("Commission expires", M + 290, 120);
    p.y -= 20;
  }

  // Renter identification + rental record share one page
  p.section(`${letter()}. Renter Identification`);
  p.kv("Legal name", renterName, null);
  p.kv("Address", address, null);
  p.kv("Date of birth", id?.dob, null);
  p.kv("Driver's license no.", id?.licenseNumber, null);
  p.kv("License state", id?.licenseState, null);
  p.kv("License expires", id?.licenseExpires, null);
  const ids = [d.idFront, d.idBack].filter((f): f is PacketFile => !!f && !!f.bytes && f.bytes.length > 0);
  if (ids.length) { p.y -= 8; await p.imagesInline(ids); }

  p.subsection(`${letter()}. Rental Record`);
  p.kv("Rental agreement no.", b?.id, null);
  p.kv("Vehicle", [vehicleDesc, plate].filter(Boolean).join(", "), null);
  p.kv("Pickup", pickup, null);
  p.kv("Return", ret, null);
  p.kv("Agreement signed by renter", utc(b?.agreement_signed_at), null);
  if (win.inside) p.para(`The violation date (${win.vd}) falls within this rental period.`, 10);

  // Signed agreement: original pages, unmodified, with no divider page in front
  if (d.agreement.bytes) {
    const first = p.doc.getPageCount() + 1;
    // Copies signed or re-issued before the automatic countersignature get Next Gear Auto's
    // signature and the packet date on the representative row; already-dated copies are unchanged.
    let agreement = d.agreement.bytes;
    try {
      agreement = await countersignAgreementCopy(agreement, (d.signers ?? defaultSigners()).business, generatedAt);
    } catch (err) {
      logger.error("Agreement countersignature could not be added to the packet:", err);
    }
    // The Rental Summary page (prices, payment, insurance status) is left out of the court copy.
    if ((await p.mergePdf(agreement, rentalSummaryPages)) > 0) p.sections.push({ label: "Signed Rental Agreement", page: first });
  }

  // The ticket itself, with no title page in front of it.
  if (d.citationFiles.length) {
    const label = `${letter()}. Ticket / Citation`;
    const first = p.doc.getPageCount() + 1;
    if ((await p.addOriginals(d.citationFiles, "Citation")) > 0) p.sections.push({ label, page: first });
  }
  if (d.registrationFiles.length) {
    p.section(`${letter()}. Vehicle Registration`);
    await p.addFiles(d.registrationFiles, "Registration");
  }
  if (d.supportingFiles.length) {
    p.section(`${letter()}. Supporting Evidence`);
    await p.addFiles(d.supportingFiles, "Exhibit");
  }

  // Contents table on cover
  p.page = p.doc.getPage(0);
  let y = contentsY - 14;
  p.page.drawText("Contents", { x: M, y: y - 12, size: 12, font: p.bold, color: NAVY });
  y -= 24;
  for (const r of p.sections) {
    p.page.drawText(pdfSafe(r.label), { x: M, y: y - 9, size: 9.5, font: p.font, color: INK });
    const pg = `p. ${r.page}`;
    p.page.drawText(pg, { x: W - M - p.font.widthOfTextAtSize(pg, 9.5), y: y - 9, size: 9.5, font: p.font, color: INK });
    y -= 13;
  }

  // Page numbers on generated pages only (merged originals stay untouched)
  const total = p.doc.getPageCount();
  p.doc.getPages().forEach((pg, i) => {
    if (!p.generated.has(pg)) return;
    const s1 = `Next Gear Auto LLC | Prepared ${generatedAt.toISOString().slice(0, 10)}`;
    pg.drawText(s1, { x: M, y: 34, size: 7.5, font: p.font, color: MUTED });
    const s2 = `Page ${i + 1} of ${total}`;
    pg.drawText(s2, { x: W - M - p.font.widthOfTextAtSize(s2, 8), y: 34, size: 8, font: p.font, color: MUTED });
  });
  return p.doc.save();
}

/** Staff-only sheet: what is missing, what to fix, and how to file. Never given to the court. */
export async function buildStaffChecklistPdf(d: PacketData, generatedAt = new Date()): Promise<Uint8Array> {
  const p = new Packet(d, "STAFF ONLY - do not file");
  await p.init();
  const t = d.ticket;
  p.newPage();
  p.page.drawText("Dispute Packet: Staff Checklist", { x: M, y: p.y - 18, size: 20, font: p.bold, color: NAVY });
  p.y -= 34;
  p.para("Internal use only. Do not send this sheet to the court. The court packet is the separate Dispute Packet download.", 10, RED);
  p.kv("Ticket", d.ticketLabel);
  p.kv("Municipality", t.municipality);
  p.kv("Renter", renterNameOf(d));
  p.kv("Renter phone", d.customer?.phone || d.booking?.customer_phone);
  p.kv("Renter email", d.customer?.email || d.booking?.customer_email);
  p.kv("Booking status", d.booking?.status);

  const win = rentalWindow(d);
  if (win.known && !win.inside) {
    p.para(`WARNING: the violation date (${win.vd}) is OUTSIDE the linked rental period. The court packet leaves out the lessor statement until this is fixed. Check the ticket date and the linked booking.`, 10, RED);
  } else if (!win.known) {
    p.para("The lessor statement is left out of the court packet until the ticket has a violation date and a linked booking with pickup and return dates.", 10, AMBER);
  }

  p.sub("Documentation checklist");
  p.checklist(d.checklist);
  const failed = unembeddableFiles(d);
  if (failed.length) {
    p.sub("Files that cannot be embedded (add manually)");
    p.para(failed.join(", ") + ". Supported formats are PDF, JPG and PNG.", 9.5, RED);
  }

  const m = d.municipal;
  p.sub(`Municipality guidance: ${t.municipality || "unknown"}`);
  if (!m) p.para("No guidance is configured for this municipality. Contact its municipal court clerk to learn the lessor/rental procedure.", 10, AMBER);
  else {
    p.para(`${m.court.name || m.municipality}${m.court.address ? ", " + m.court.address : ""}${m.court.phone ? ", " + m.court.phone : ""}`, 10);
    p.para(notarizationLabel(m.notarization) + (m.deadlines ? `. Deadline: ${m.deadlines}` : ". Deadline: unverified."), 10);
    for (const f of m.forms) p.para(`Form to obtain: ${f.name}${f.url ? ` (${f.url})` : " (no official link found)"}`, 9.5, INK, 8);
    for (const i of m.instructions) p.para(`- ${i}`, 9.5, INK, 8);
    p.para(`Last verified ${m.last_verified}. ${m.verified_fields_note || ""}`, 8.5, MUTED);
  }
  if (t.ticket_type === "traffic") {
    p.para("MOVING VIOLATION: the notarized lessor statement in N.J.S.A. 39:4-139.5 applies to parking offenses only. For a moving violation the summons is addressed to the driver; ask the court clerk (or an attorney) how to document who was driving. Camera-based tickets follow the rules of the issuing state.", 9.5, AMBER);
  }
  p.sub("Plea by Mail form (CN 10715)");
  const plea = pleaFormValues(d);
  if (plea.defendant === "renter") {
    p.para("Moving violation: the form is prefilled with the RENTER as defendant and the plea is left blank. Only the renter can choose the plea and sign it; send it to them rather than filing it for them.", 9.5, AMBER);
  } else {
    const who = plea.defendant === "owner" ? `${(d.signers ?? defaultSigners()).owner.name} (the notice is addressed to them personally)` : "Next Gear Auto LLC";
    const charge = plea.text.charge ? `Charge: ${plea.text.charge}.` : "No violation was found in the ticket notes: write the Charge from the ticket.";
    if (plea.plea) {
      const drawn = plea.signer && (d.signers ?? defaultSigners())[plea.signer].image;
      p.para(`Parking: the form is prefilled with ${who} as defendant, "Not Guilty" checked, the lessor facts in Section 3, and Section 4 signed and dated ${drawn ? "with the saved signature" : "with a typed signature (draw one in Admin > Agreements)"}. ${charge}`, 9.5);
    } else {
      p.para(`Parking: the form is prefilled with ${who} as defendant, but no plea or facts were added and Section 4 is left unsigned because the violation is not confirmed inside a linked rental. Choose the plea, then date and sign Section 4. ${charge}`, 9.5, AMBER);
    }
  }
  p.para("An editable copy is available from the Plea Form button on the ticket.", 9, MUTED);

  p.sub("Mailing the packet");
  const mail = courtMailingFor(t.municipality, t.court_id);
  if (mail) {
    p.para(`Mail to: ${[mail.court, ...mail.lines].join(", ")}.`, 10);
    p.para(`Address source: ${mail.source}, checked ${mail.verified}. If the notice shows a different address, use the notice.`, 8.5, MUTED);
  } else {
    p.para(`No verified mailing address is on file for this court. ${CHECK_NOTICE_FOR_ADDRESS}`, 10, AMBER);
  }
  p.para("Call the court (or check its website) first: some NJ courts want plea-by-mail approved before you send it. Send it by certified mail with return receipt requested, and keep the receipt as proof it arrived on time.", 9.5);

  p.sub("Before filing");
  p.para("Sign the Statement of Lessor in the court packet. If the court requires notarization (N.J.S.A. 39:4-139.5), sign it in front of a notary. Any other municipal forms are not included and must be obtained from the court.", 9.5);
  p.para("The packet is supporting evidence prepared from Next Gear Auto records. It does not guarantee that liability will be transferred to the renter, and nothing has been submitted to any court or agency.", 9.5, MUTED);

  const total = p.doc.getPageCount();
  p.doc.getPages().forEach((pg, i) => {
    const s1 = `STAFF ONLY | Generated ${generatedAt.toISOString().slice(0, 16).replace("T", " ")} UTC`;
    pg.drawText(s1, { x: M, y: 34, size: 7.5, font: p.font, color: RED });
    const s2 = `Page ${i + 1} of ${total}`;
    pg.drawText(s2, { x: W - M - p.font.widthOfTextAtSize(s2, 8), y: 34, size: 8, font: p.font, color: MUTED });
  });
  return p.doc.save();
}
