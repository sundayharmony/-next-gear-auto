/**
 * Server-only: reads scanned court/ticket notice pages with Claude and returns structured
 * fields per page. Needs ANTHROPIC_API_KEY in the environment.
 */
import Anthropic from "@anthropic-ai/sdk";
import type { ExtractedPage } from "@/lib/tickets/notice-import";

export const NOTICE_READER_MODEL = "claude-opus-5-5";

export function noticeReaderConfigured(): boolean {
  return Boolean(process.env.ANTHROPIC_API_KEY);
}

const str = { type: "string" } as const;

const TICKET_SCHEMA = {
  type: "object",
  additionalProperties: false,
  required: [
    "courtId", "prefix", "ticketNumber", "violationDate", "violationTime", "plate", "plateState",
    "amountDue", "violationCode", "description", "ticketType", "crossedOut",
  ],
  properties: {
    courtId: str,
    prefix: str,
    ticketNumber: str,
    violationDate: str,
    violationTime: str,
    plate: str,
    plateState: str,
    amountDue: { type: ["number", "null"] },
    violationCode: str,
    description: str,
    ticketType: { type: "string", enum: ["parking", "traffic"] },
    crossedOut: { type: "boolean" },
  },
} as const;

const OUTPUT_SCHEMA = {
  type: "object",
  additionalProperties: false,
  required: ["pages"],
  properties: {
    pages: {
      type: "array",
      items: {
        type: "object",
        additionalProperties: false,
        required: [
          "page", "continuationOfPrevious", "noticeTitle", "courtName", "noticeDate", "courtDate",
          "courtTime", "respondBy", "addressedTo", "hearingDetails", "tickets",
        ],
        properties: {
          page: { type: "integer" },
          continuationOfPrevious: { type: "boolean" },
          noticeTitle: str,
          courtName: str,
          noticeDate: str,
          courtDate: str,
          courtTime: str,
          respondBy: str,
          addressedTo: str,
          hearingDetails: str,
          tickets: { type: "array", items: TICKET_SCHEMA },
        },
      },
    },
  },
} as const;

const INSTRUCTIONS = `You are reading scanned New Jersey municipal court notices and parking/traffic tickets for a small car rental company. Return one entry in "pages" for every page you were given, using the page number written just before that page.

For each page:
- continuationOfPrevious: true when the page belongs to the notice on the page before it (for example a header saying "Pg 2 of 2" for the same notice, the back side of a ticket, or an instructions page with no ticket of its own). False for the first page of a notice or ticket.
- noticeTitle: the notice heading, e.g. "Notice of Proposed License or Registration Suspension", "Virtual Hearing Change in Court Date", "Parking Ticket".
- courtName, noticeDate (YYYY-MM-DD), courtDate (YYYY-MM-DD) and courtTime (as printed) of any hearing, respondBy (YYYY-MM-DD; the pay/respond deadline if a date is printed, otherwise ""), addressedTo (the name the notice is mailed to), hearingDetails (short: virtual/in-person, meeting ID, passcode, room).
- tickets: every ticket/complaint listed on the page. NJ ticket numbers are written as court ID + prefix + number, e.g. "0906-P52-263700" or "0706 E26 012691" -> courtId "0906", prefix "P52", ticketNumber "263700". Keep leading zeros. If a column shows "Court ID", "Prefix" and "Ticket Number" separately, use them.
  - violationDate YYYY-MM-DD; violationTime HH:MM 24-hour only if a time of the violation is printed (not the notice print time), else "".
  - plate: license plate without spaces, "" if not printed. plateState: e.g. "NJ", "" if unknown.
  - amountDue: the total amount due for that ticket if printed, else null.
  - violationCode: the statute/ordinance (e.g. "39:4-138D", "20:2-10"), description: short words if printed.
  - ticketType: "parking" for parking tickets/ordinances and N.J.S.A. 39:4-135 to 39:4-138 parking sections; "traffic" for moving violations (speeding, red light, etc.).
  - crossedOut: true if that ticket row is struck through or crossed out by hand.
Use "" for anything not printed. Never guess digits you cannot read; if a digit is unreadable, still return what you can read and leave the rest out rather than inventing it.`;

/**
 * Reads up to a handful of one-page PDFs. `pages` are the page bytes with their 1-based
 * page numbers across the whole upload.
 */
export async function readNoticePages(pages: { page: number; pdf: Uint8Array }[]): Promise<ExtractedPage[]> {
  const client = new Anthropic();
  const content: Anthropic.Beta.Messages.BetaContentBlockParam[] = [];
  for (const p of pages) {
    content.push({ type: "text", text: `Page ${p.page}:` });
    content.push({
      type: "document",
      source: { type: "base64", media_type: "application/pdf", data: Buffer.from(p.pdf).toString("base64") },
    });
  }
  content.push({ type: "text", text: INSTRUCTIONS });

  const response = await client.beta.messages.create({
    model: NOTICE_READER_MODEL,
    max_tokens: 16000,
    betas: ["server-side-fallback-2026-07-01"],
    fallbacks: "default",
    output_config: { effort: "medium", format: { type: "json_schema", schema: OUTPUT_SCHEMA } },
    messages: [{ role: "user", content }],
  });

  if (response.stop_reason === "refusal") throw new Error("The notice reader declined these pages.");
  if (response.stop_reason === "max_tokens") throw new Error("The notice reader ran out of room; upload fewer pages at once.");
  const text = response.content.flatMap((b) => (b.type === "text" ? [b.text] : [])).join("");
  const parsed = JSON.parse(text) as { pages: ExtractedPage[] };
  const wanted = new Set(pages.map((p) => p.page));
  return (parsed.pages || []).filter((p) => wanted.has(p.page));
}
