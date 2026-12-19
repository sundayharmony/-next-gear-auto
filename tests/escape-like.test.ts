import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { escapeLike } from "../src/lib/db/escape-like";

test("escapeLike neutralises LIKE wildcards", () => {
  assert.equal(escapeLike("j_hn@x.com"), "j\\_hn@x.com");
  assert.equal(escapeLike("100%@x.com"), "100\\%@x.com");
  assert.equal(escapeLike("a\\b"), "a\\\\b");
  assert.equal(escapeLike("plain@x.com"), "plain@x.com");
});

test("customers only list bookings for their exact email (no wildcard match)", () => {
  const src = fs.readFileSync("src/app/api/bookings/route.ts", "utf8");
  assert.ok(src.includes('query.ilike("customer_email", escapeLike(callerEmail))'));
  assert.ok(!/ilike\("customer_email", (callerEmail|customerEmail)\)/.test(src));
});

test("emails with PostgREST wildcard or filter characters are rejected", async () => {
  const { isValidEmailFormat } = await import("../src/lib/utils/validation");
  for (const bad of ["*@*.com", "%@gmail.com", "a,b@x.com", "a(b)@x.com"]) {
    assert.equal(isValidEmailFormat(bad), false, bad);
  }
  for (const ok of ["john_doe@gmail.com", "a.b+tag@x.co", "o'neil@x.com"]) {
    assert.equal(isValidEmailFormat(ok), true, ok);
  }
});
