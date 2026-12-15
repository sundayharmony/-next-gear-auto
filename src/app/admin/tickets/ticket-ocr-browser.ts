/**
 * Free, in-browser notice reading (no API key): pulls the scanned image out of each PDF page,
 * reads it with Tesseract (same pinned build the ID-scan page uses), and parses the NJ notice
 * layout. Nothing leaves the browser except the final ticket rows.
 */
import { PDFDict, PDFName, PDFRawStream } from "pdf-lib";
import type { ExtractedPage } from "@/lib/tickets/notice-import";
import { parseNoticeText } from "@/lib/tickets/notice-ocr";
import type { LoadedUpload } from "./ticket-import-client";

const TESSERACT_SRC = "https://cdn.jsdelivr.net/npm/tesseract.js@5.1.1/dist/tesseract.min.js";
const LANG_PATH = "https://cdn.jsdelivr.net/npm/@tesseract.js-data/eng/4.0.0_best_int";

interface TesseractWorker {
  recognize(image: Blob): Promise<{ data: { text: string } }>;
  terminate(): Promise<void>;
}
interface TesseractGlobal {
  createWorker(lang: string, oem: number, opts: { langPath: string }): Promise<TesseractWorker>;
}

let loader: Promise<TesseractGlobal> | null = null;
function loadTesseract(): Promise<TesseractGlobal> {
  const w = window as unknown as { Tesseract?: TesseractGlobal };
  if (w.Tesseract) return Promise.resolve(w.Tesseract);
  loader ??= new Promise((resolve, reject) => {
    const s = document.createElement("script");
    s.src = TESSERACT_SRC;
    const nonce = document.querySelector<HTMLScriptElement>("script[nonce]")?.nonce;
    if (nonce) s.nonce = nonce;
    s.onload = () => resolve(w.Tesseract!);
    s.onerror = () => {
      loader = null;
      reject(new Error("Could not load the text reader. Check the connection and try again."));
    };
    document.head.appendChild(s);
  });
  return loader;
}

/** The scanned picture on a PDF page (largest JPEG image), or null for pages without one. */
function pageJpeg(upload: LoadedUpload, index: number): Blob | null {
  const page = upload.doc.getPage(index);
  const xobjects = page.node.Resources()?.lookup(PDFName.of("XObject"), PDFDict);
  let best: Uint8Array | null = null;
  for (const [, ref] of xobjects?.entries() ?? []) {
    const obj = upload.doc.context.lookup(ref);
    if (!(obj instanceof PDFRawStream)) continue;
    if (!String(obj.dict.get(PDFName.of("Filter")) ?? "").includes("DCTDecode")) continue;
    if (!best || obj.contents.length > best.length) best = obj.contents;
  }
  return best ? new Blob([best as BlobPart], { type: "image/jpeg" }) : null;
}

/** Reads every page with OCR, two pages at a time. */
export async function readPagesFree(
  upload: LoadedUpload,
  onProgress: (done: number, total: number) => void,
): Promise<{ pages: ExtractedPage[]; failedPages: number[]; unreadableRows: number }> {
  const T = await loadTesseract();
  const pages: ExtractedPage[] = [];
  const failedPages: number[] = [];
  let unreadableRows = 0;
  let done = 0;
  onProgress(0, upload.pageCount);
  const queue = Array.from({ length: upload.pageCount }, (_, i) => i + 1);
  const run = async () => {
    const worker = await T.createWorker("eng", 1, { langPath: LANG_PATH });
    try {
      for (let p = queue.shift(); p; p = queue.shift()) {
        const img = pageJpeg(upload, p - 1);
        if (!img) failedPages.push(p);
        else {
          try {
            const { data } = await worker.recognize(img);
            const parsed = parseNoticeText(data.text, p);
            unreadableRows += parsed.unreadableRows;
            pages.push(parsed);
          } catch {
            failedPages.push(p);
          }
        }
        onProgress(++done, upload.pageCount);
      }
    } finally {
      await worker.terminate();
    }
  };
  await Promise.all([run(), run()]);
  return { pages, failedPages: failedPages.sort((a, b) => a - b), unreadableRows };
}
