import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { readStoredReviewText } from "../src/lib/reviews/review-text";

test("readStoredReviewText turns old escaped reviews back into plain text", () => {
  assert.equal(readStoredReviewText("Car &amp; driver, it&#39;s &quot;great&quot; &lt;3"), `Car & driver, it's "great" <3`);
  assert.equal(readStoredReviewText("&amp;lt;b&amp;gt;"), "&lt;b&gt;");
  assert.equal(readStoredReviewText("Plain review"), "Plain review");
  assert.equal(readStoredReviewText(null), "");
});

test("review POST saves text as typed, not HTML-escaped", () => {
  const src = readFileSync("src/app/api/reviews/route.ts", "utf8");
  assert.ok(!src.includes("escapeHtml("), "React escapes on render; escaping on save double-escapes");
  assert.match(src, /typeof customerName !== "string"/);
});
