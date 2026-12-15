import { NextRequest, NextResponse } from "next/server";
import { verifyAdmin } from "@/lib/auth/admin-check";
import { noticeReaderConfigured, readNoticePages } from "@/lib/tickets/notice-reader";
import { logger } from "@/lib/utils/logger";

export const maxDuration = 300;

const MAX_PAGES = 6;

/** GET: whether the Claude reader is set up; without it the browser uses the free OCR reader. */
export async function GET(req: NextRequest) {
  const auth = await verifyAdmin(req);
  if (!auth.authorized) return auth.response;
  return NextResponse.json({ success: true, configured: noticeReaderConfigured() }, { headers: { "Cache-Control": "no-store" } });
}

/**
 * POST multipart: page_<n> = one-page PDF for page number n (1-based across the upload).
 * Returns what Claude read on each page. The browser splits the upload and sends a few
 * pages per request so each request stays under the hosting body limit.
 */
export async function POST(req: NextRequest) {
  const auth = await verifyAdmin(req);
  if (!auth.authorized) return auth.response;
  if (!noticeReaderConfigured()) {
    return NextResponse.json(
      { success: false, code: "not_configured", message: "Ticket reading is not set up yet: add ANTHROPIC_API_KEY in Vercel." },
      { status: 503 },
    );
  }
  try {
    const form = await req.formData();
    const pages: { page: number; pdf: Uint8Array }[] = [];
    for (const [name, value] of form.entries()) {
      const m = /^page_(\d{1,4})$/.exec(name);
      if (!m || typeof value === "string") continue;
      if (value.type !== "application/pdf") {
        return NextResponse.json({ success: false, message: "Pages must be PDF" }, { status: 400 });
      }
      pages.push({ page: Number(m[1]), pdf: new Uint8Array(await value.arrayBuffer()) });
    }
    if (pages.length === 0 || pages.length > MAX_PAGES) {
      return NextResponse.json({ success: false, message: `Send 1 to ${MAX_PAGES} pages` }, { status: 400 });
    }
    pages.sort((a, b) => a.page - b.page);
    const result = await readNoticePages(pages);
    return NextResponse.json({ success: true, pages: result }, { headers: { "Cache-Control": "no-store" } });
  } catch (err) {
    logger.error("Ticket notice extract error:", err);
    return NextResponse.json(
      { success: false, message: err instanceof Error ? err.message : "Could not read these pages" },
      { status: 502 },
    );
  }
}
