/**
 * The scanned picture inside a PDF page, for the free in-browser reader. Photos are turned into
 * one-page PDFs first (addJpegPage), so both uploads go through the same lookup.
 */
import { PDFDict, PDFName, PDFRawStream, type PDFDocument } from "pdf-lib";

/**
 * Adds a page holding one JPEG photo. pdf-lib only writes an embedded image into the document
 * when it is flushed, so flush right away: until then the page's image cannot be looked up and
 * the reader would see a blank page.
 */
export async function addJpegPage(doc: PDFDocument, jpeg: Uint8Array): Promise<void> {
  const img = await doc.embedJpg(jpeg);
  const width = 612;
  const height = (img.height / img.width) * width;
  doc.addPage([width, height]).drawImage(img, { x: 0, y: 0, width, height });
  await doc.flush();
}

/** The largest JPEG image on a page (0-based index), or null for pages without one. */
export function pageJpegBytes(doc: PDFDocument, index: number): Uint8Array | null {
  const page = doc.getPage(index);
  const xobjects = page.node.Resources()?.lookup(PDFName.of("XObject"), PDFDict);
  let best: Uint8Array | null = null;
  for (const [, ref] of xobjects?.entries() ?? []) {
    const obj = doc.context.lookup(ref);
    if (!(obj instanceof PDFRawStream)) continue;
    if (!String(obj.dict.get(PDFName.of("Filter")) ?? "").includes("DCTDecode")) continue;
    if (!best || obj.contents.length > best.length) best = obj.contents;
  }
  return best;
}
