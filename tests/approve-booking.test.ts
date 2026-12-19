import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";

const src = fs.readFileSync("src/app/api/admin/bookings/approve/route.ts", "utf8");

test("approved-booking Stripe cancel returns to a page that exists", () => {
  const m = /cancel_url: `\$\{siteUrl\}(\/[^?`]+)/.exec(src);
  assert.ok(m, "cancel_url found");
  const route = m![1];
  assert.ok(fs.existsSync(`src/app${route}/page.tsx`), `${route} has a page`);
});

test("approval is single-shot: a lost race expires the extra Stripe session", () => {
  assert.ok(src.includes('.eq("status", "pending_approval")\n      .select("id")'));
  assert.ok(src.includes("checkout.sessions.expire(session.id)"));
  assert.ok(src.includes("status: 409"));
});
