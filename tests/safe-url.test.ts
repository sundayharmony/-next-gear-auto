import assert from "node:assert/strict";
import { describe, it, test } from "node:test";
import {
  bookingCustomerOrFilter,
  isSameSiteHost,
  customerSearchOrFilter,
  isAllowedExternalHref,
  sanitizePostgrestSearch,
  validateInstagramPostUrl,
} from "../src/lib/utils/safe-url";
import {
  decodeHtmlEntities,
  escapeHtml,
  isValidEmailFormat,
  parseDisplayPrice,
  safeDataImageSrc,
  stripHtmlAngleBrackets,
} from "../src/lib/utils/validation";

test("validateInstagramPostUrl accepts canonical post and reel URLs", () => {
  assert.equal(
    validateInstagramPostUrl("https://www.instagram.com/p/ABC123/"),
    "https://www.instagram.com/p/ABC123/"
  );
  assert.equal(
    validateInstagramPostUrl("https://instagram.com/reel/xyz/"),
    "https://instagram.com/reel/xyz/"
  );
});

test("validateInstagramPostUrl rejects SSRF bypass hosts", () => {
  assert.equal(validateInstagramPostUrl("https://evil.com/?instagram.com"), null);
  assert.equal(validateInstagramPostUrl("http://www.instagram.com/p/x/"), null);
  assert.equal(validateInstagramPostUrl("https://www.instagram.com/user/foo/"), null);
});

test("sanitizePostgrestSearch strips filter metacharacters without regex", () => {
  assert.equal(sanitizePostgrestSearch("john%_()"), "john");
  assert.equal(sanitizePostgrestSearch("a".repeat(200), 10).length, 10);
});

test("sanitizePostgrestSearch preserves dots for email searches", () => {
  assert.equal(sanitizePostgrestSearch("user@example.com"), "user@example.com");
  assert.equal(sanitizePostgrestSearch("john.doe@gmail.com"), "john.doe@gmail.com");
});

test("isAllowedExternalHref requires https and blocks javascript", () => {
  assert.equal(isAllowedExternalHref("https://example.com/doc.pdf"), "https://example.com/doc.pdf");
  assert.equal(isAllowedExternalHref("javascript:alert(1)"), undefined);
  assert.equal(isAllowedExternalHref("http://example.com/x"), undefined);
  assert.equal(isAllowedExternalHref("https://127.0.0.1/internal"), undefined);
});

test("escapeHtml and decodeHtmlEntities round-trip named entities", () => {
  assert.equal(escapeHtml("<a & b>"), "&lt;a &amp; b&gt;");
  assert.equal(decodeHtmlEntities("&lt;test&gt;"), "<test>");
});

test("isValidEmailFormat accepts common addresses", () => {
  assert.equal(isValidEmailFormat("user@example.com"), true);
  assert.equal(isValidEmailFormat("not-an-email"), false);
});

test("stripHtmlAngleBrackets removes tags", () => {
  assert.equal(stripHtmlAngleBrackets("<b>hi</b>"), "hi");
});

test("parseDisplayPrice parses currency display", () => {
  assert.equal(parseDisplayPrice("$1,234.50"), 1234.5);
});

test("safeDataImageSrc allows only image data URLs", () => {
  assert.equal(safeDataImageSrc("data:image/png;base64,abc"), "data:image/png;base64,abc");
  assert.equal(safeDataImageSrc("javascript:alert(1)"), undefined);
  assert.equal(safeDataImageSrc("data:text/html;base64,abc"), undefined);
});

test("bookings search filter keeps spaces and @ intact on the wire (quality review #6)", async () => {
  const { PostgrestClient } = await import("@supabase/postgrest-js");
  const { bookingSearchOrFilter } = await import("../src/lib/utils/safe-url");
  const q = new PostgrestClient("https://x/rest/v1")
    .from("bookings")
    .select("id")
    .or(bookingSearchOrFilter(sanitizePostgrestSearch('John "Smith" john@gmail.com')));
  const sent = new URL(q["url"].toString()).searchParams.get("or");
  assert.equal(
    sent,
    '(customer_name.ilike."%John Smith john@gmail.com%",customer_email.ilike."%John Smith john@gmail.com%",id.eq."John Smith john@gmail.com")',
  );
});

test("bookingCustomerOrFilter quotes values and escapes LIKE wildcards", () => {
  assert.equal(
    bookingCustomerOrFilter("c123", "john_doe+x@gmail.com"),
    'customer_id.eq."c123",customer_email.ilike."john\\\\_doe+x@gmail.com"'
  );
  assert.equal(
    bookingCustomerOrFilter('c"1', "a*b@x.com"),
    'customer_id.eq."c\\"1",customer_email.eq."a*b@x.com"'
  );
});

test("customerSearchOrFilter quotes values with dots, spaces and quotes", () => {
  assert.equal(
    customerSearchOrFilter("john.smith"),
    'name.ilike."%john.smith%",email.ilike."%john.smith%",phone.ilike."%john.smith%"'
  );
  assert.equal(
    customerSearchOrFilter(' Jo "J" '),
    'name.ilike."%Jo \\"J\\"%",email.ilike."%Jo \\"J\\"%",phone.ilike."%Jo \\"J\\"%"'
  );
});

describe("isSameSiteHost", () => {
  it("treats apex and www as the same site", () => {
    assert.equal(isSameSiteHost("rentnextgearauto.com", "www.rentnextgearauto.com"), true);
    assert.equal(isSameSiteHost("WWW.rentnextgearauto.com", "rentnextgearauto.com"), true);
    assert.equal(isSameSiteHost("localhost", "localhost"), true);
  });
  it("rejects other hosts", () => {
    assert.equal(isSameSiteHost("evil.com", "rentnextgearauto.com"), false);
    assert.equal(isSameSiteHost("rentnextgearauto.com.evil.com", "rentnextgearauto.com"), false);
    assert.equal(isSameSiteHost("", ""), false);
  });
});
