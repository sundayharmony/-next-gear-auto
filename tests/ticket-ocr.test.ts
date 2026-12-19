import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { PDFDocument } from "pdf-lib";
import { accuracy } from "../scripts/ticket-ocr-accuracy";
import { normalizePrefix, parseNoticeText } from "../src/lib/tickets/notice-ocr";
import { addJpegPage, pageJpegBytes } from "../src/lib/tickets/pdf-page-image";

// OCR text of the real 28-page scan (Tesseract, same build as the browser), with the
// defendant's street address removed. Expected values were read by eye from the scan.
const { tally, unique } = accuracy();
const rate = (f: string) => tally[f][0] / tally[f][1];

test("free reader finds every ticket on the real scan and invents none", () => {
  assert.equal(rate("ticket found (court+prefix+number)"), 1);
  assert.equal(tally["no made-up tickets"], undefined);
  assert.equal(unique.length, 37);
  assert.equal(rate("crossed-out row kept out or flagged"), 1);
});

test("free reader gets dates and amounts right on the real scan", () => {
  for (const f of ["violation date", "amount", "noticeDate", "courtDate", "respondBy"]) assert.equal(rate(f), 1, f);
});

test("misread plates still land on the right fleet car", () => {
  assert.ok(rate("plate after matching to fleet") >= 0.95, String(rate("plate after matching to fleet")));
});

test("prefixes are cleaned of look-alike characters", () => {
  assert.equal(normalizePrefix("QO1"), "Q01");
  assert.equal(normalizePrefix("Qo2"), "Q02");
  assert.equal(normalizePrefix("E£26"), "E26");
  assert.equal(normalizePrefix("Cc"), "C");
  assert.equal(normalizePrefix("K"), "K");
});

test("page 2 of a notice is a continuation", () => {
  const p = parseNoticeText("0906-P52-263700 11/11/2026, 04:59:04 AM Pg 2 of 2 Trans ID: MCS1\nInstructions", 2);
  assert.equal(p.continuationOfPrevious, true);
  assert.equal(p.tickets.length, 0);
});

test("suspension notice photo (Jersey City, Qo02 misread) yields its one ticket", () => {
  const text = readFileSync("tests/fixtures/ticket-ocr/suspension-jersey-city.txt", "utf8");
  const p = parseNoticeText(text, 1);
  assert.equal(p.tickets.length, 1);
  const [t] = p.tickets;
  assert.deepEqual([t.courtId, t.prefix, t.ticketNumber, t.violationDate, t.plate, t.amountDue], ["0906", "Q02", "263661", "2026-08-31", "S83WGU", 88]);
  assert.equal(p.noticeDate, "2026-12-09");
  assert.equal(p.courtName, "Jersey City Municipal Court");
  assert.equal(normalizePrefix("Qo02"), "Q02");
});

test("an uploaded photo's page image can be found for the text reader", async () => {
  const doc = await PDFDocument.create();
  const jpeg = new Uint8Array(readFileSync("tests/fixtures/ticket-ocr/tiny-photo.jpg"));
  await addJpegPage(doc, jpeg);
  const found = pageJpegBytes(doc, 0);
  assert.ok(found);
  assert.equal(found.length, jpeg.length);
});
