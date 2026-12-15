import { PDFArray, PDFDocument, PDFRawStream, StandardFonts, decodePDFRawStream, rgb, type PDFPage } from "pdf-lib";
import { pdfSafe } from "@/lib/agreement/agreement-pdf";
import { easternDateTime, isPng, type Signer } from "./signers";

/**
 * Stored signed agreements made before the automatic countersignature (or re-issued before it) have
 * an empty "Next Gear Auto representative" row. The packet stamps Next Gear Auto's signature and the
 * date it was signed onto that row so the court copy is signed by both parties. The stored file is
 * not changed; Admin > Agreements re-issue still rebuilds stored copies in the current format.
 */

interface TextRun { x: number; y: number; text: string }

const hex = (h: string) => Buffer.from(h, "hex").toString("latin1");

/** Text runs pdf-lib wrote with "1 0 0 1 x y Tm <hex> Tj" (how every agreement PDF is drawn). */
export function pageTextRuns(src: PDFDocument, page: PDFPage): TextRun[] {
  const c = page.node.Contents();
  if (!c) return [];
  const streams = c instanceof PDFArray ? c.asArray().map((r) => src.context.lookup(r)) : [c];
  const text = streams
    .filter((st): st is PDFRawStream => st instanceof PDFRawStream)
    .map((st) => {
      try { return Buffer.from(decodePDFRawStream(st).decode()).toString("latin1"); } catch { return ""; }
    })
    .join("\n");
  const out: TextRun[] = [];
  for (const m of text.matchAll(/1 0 0 1 (-?[\d.]+) (-?[\d.]+) Tm\s*<([0-9A-Fa-f]*)> Tj/g)) {
    out.push({ x: Number(m[1]), y: Number(m[2]), text: hex(m[3]) });
  }
  return out;
}

const REP_LABEL = "NEXT GEAR AUTO REPRESENTATIVE SIGNATURE";
const CELL_H = 58;

export interface CountersignRow {
  pageIndex: number;
  sig: { x: number; y: number; w: number; h: number };
  nameAt: { x: number; y: number } | null;
  dateAt: { x: number; y: number };
  timeAt: { x: number; y: number } | null;
  signed: boolean;
}

/** Finds the representative row on the agreement's signature page and whether it is already dated. */
export function findCountersignRow(src: PDFDocument): CountersignRow | null {
  const pages = src.getPages();
  for (let i = pages.length - 1; i >= 0; i--) {
    const runs = pageTextRuns(src, pages[i]);
    const rep = runs.find((r) => r.text === REP_LABEL);
    if (!rep) continue;
    const sameRow = (label: string) => runs.find((r) => r.text === label && Math.abs(r.y - rep.y) < 0.5 && r.x > rep.x);
    const printed = sameRow("PRINTED NAME");
    const date = sameRow("DATE");
    const time = sameRow("TIME");
    if (!printed || !date) return null;
    const valueIn = (label: TextRun | undefined) =>
      !!label && runs.some((r) => Math.abs(r.x - label.x) < 0.5 && r.y < label.y - 1 && r.y > label.y - 30 && r.text.trim());
    // The label sits 9.5pt under the cell top and 6pt in from its left edge.
    const top = rep.y + 9.5, cellX = rep.x - 6, cellW = printed.x - 6 - 6 - cellX;
    const valueY = top - 9.5 - 3 - 9.5;
    return {
      pageIndex: i,
      sig: { x: cellX + 8, y: top - CELL_H + 11, w: cellW - 16, h: CELL_H - 24 },
      nameAt: valueIn(printed) ? null : { x: printed.x, y: valueY },
      dateAt: { x: date.x, y: valueY },
      timeAt: time ? { x: time.x, y: valueY } : null,
      signed: valueIn(date),
    };
  }
  return null;
}

/**
 * Returns the agreement with Next Gear Auto's countersignature and the date and time it was signed
 * (signedAt) stamped on the representative row, or the original bytes when the row is already dated
 * or cannot be found.
 */
export async function countersignAgreementCopy(bytes: Uint8Array, signer: Signer, signedAt: Date): Promise<Uint8Array> {
  const doc = await PDFDocument.load(bytes, { ignoreEncryption: true });
  const row = findCountersignRow(doc);
  if (!row || row.signed) return bytes;
  const page = doc.getPage(row.pageIndex);
  const ink = rgb(0.13, 0.13, 0.15);
  const font = await doc.embedFont(StandardFonts.Helvetica);
  const { date, time } = easternDateTime(signedAt);

  const { x, y, w, h } = row.sig;
  if (isPng(signer.image)) {
    const img = await doc.embedPng(signer.image);
    const s = Math.min(w / img.width, h / img.height);
    page.drawImage(img, { x: x + (w - img.width * s) / 2, y: y + (h - img.height * s) / 2, width: img.width * s, height: img.height * s });
  } else {
    const script = await doc.embedFont(StandardFonts.TimesRomanBoldItalic);
    const text = pdfSafe(signer.name);
    let size = 20;
    while (size > 10 && script.widthOfTextAtSize(text, size) > w) size -= 1;
    page.drawText(text, { x: x + (w - script.widthOfTextAtSize(text, size)) / 2, y: y + 5, size, font: script, color: rgb(0, 31 / 255, 150 / 255) });
  }
  if (row.nameAt) page.drawText(pdfSafe(signer.name), { x: row.nameAt.x, y: row.nameAt.y, size: 9.5, font, color: ink });
  page.drawText(date, { x: row.dateAt.x, y: row.dateAt.y, size: 9.5, font, color: ink });
  if (row.timeAt) page.drawText(time, { x: row.timeAt.x, y: row.timeAt.y, size: 9.5, font, color: ink });
  return doc.save();
}
