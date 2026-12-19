import test from "node:test";
import assert from "node:assert/strict";
import { contactAutoReplyHtml, contactNotificationHtml, parseContactSubmission } from "@/lib/email/contact-emails";
import { CONTACT_INFO } from "@/lib/constants";

test("parseContactSubmission rejects missing, non-string and oversized fields", () => {
  assert.equal(parseContactSubmission(null).ok, false);
  assert.equal(parseContactSubmission({ name: "A", email: "a@b.co" }).ok, false);
  assert.equal(parseContactSubmission({ name: ["A"], email: "a@b.co", message: "hi" }).ok, false);
  assert.equal(parseContactSubmission({ name: "A", email: "a@b.co", message: "hi", phone: 5 }).ok, false);
  assert.equal(parseContactSubmission({ name: "A".repeat(101), email: "a@b.co", message: "hi" }).ok, false);
  assert.equal(parseContactSubmission({ name: " ", email: "a@b.co", message: "hi" }).ok, false);
  assert.deepEqual(parseContactSubmission({ name: "Ann", email: "a@b.co", message: "hi" }), {
    ok: true,
    value: { name: "Ann", email: "a@b.co", phone: undefined, message: "hi" },
  });
});

test("contact notification escapes HTML and keeps message line breaks", () => {
  const html = contactNotificationHtml({ name: "<b>Ann</b>", email: "a@b.co", message: "line 1\r\nline <2>\nline 3" });
  assert.ok(html.includes("&lt;b&gt;Ann&lt;/b&gt;"));
  assert.ok(!html.includes("<b>Ann</b>"));
  assert.ok(html.includes("line 1\nline &lt;2&gt;\nline 3"));
  assert.ok(html.includes("Not provided"));
});

test("contact auto-reply uses the shared phone, address and weekend hours", () => {
  const html = contactAutoReplyHtml({ name: "O'Neil", email: "a@b.co", message: "hi" });
  assert.ok(html.includes(CONTACT_INFO.phone));
  assert.ok(html.includes(CONTACT_INFO.hours.saturday));
  assert.ok(html.includes(CONTACT_INFO.hours.sunday));
  assert.ok(html.includes(CONTACT_INFO.zip));
  assert.ok(!html.includes("O'Neil"));
});
