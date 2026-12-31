import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { NextRequest } from "next/server";
import { proxy } from "@/proxy";

const root = process.cwd();

test("proxy denies panel routes when JWT_SECRET is missing", () => {
  const source = fs.readFileSync(path.join(root, "src/proxy.ts"), "utf8");
  assert.ok(
    source.includes("secret.length === 0"),
    "proxy must fail closed when JWT_SECRET is missing"
  );
  assert.ok(
    source.includes("Authentication service unavailable"),
    "proxy should return 503 when secret missing"
  );
  assert.ok(
    !source.includes("ALLOW_LEGACY_ADMIN_HEADER"),
    "legacy x-admin-id bypass must be removed from proxy"
  );
});

test("verifyAdmin is JWT-only", () => {
  const source = fs.readFileSync(path.join(root, "src/lib/auth/admin-check.ts"), "utf8");
  assert.ok(!source.includes("x-admin-id"), "admin-check must not reference x-admin-id");
  assert.ok(!source.includes("ALLOW_LEGACY_ADMIN_HEADER"));
});

test("setup-admin gated in production", () => {
  const source = fs.readFileSync(
    path.join(root, "src/app/api/auth/setup-admin/route.ts"),
    "utf8"
  );
  assert.ok(source.includes("ALLOW_SETUP_ADMIN"));
  assert.ok(source.includes('status: 404'));
});

test("proxy forwards the CSP on the request so Next.js can put the nonce on its scripts", async () => {
  // Next.js reads the nonce from the request's Content-Security-Policy header. Without it every
  // script tag ships without a nonce and the browser blocks all JavaScript on the site.
  for (const pathname of ["/", "/booking", "/admin"]) {
    const res = await proxy(new NextRequest(`https://www.rentnextgearauto.com${pathname}`));
    const csp = res.headers.get("content-security-policy");
    assert.ok(csp, `${pathname} should have a CSP`);
    assert.equal(res.headers.get("x-middleware-request-content-security-policy"), csp);
    const nonce = res.headers.get("x-middleware-request-x-nonce");
    assert.ok(nonce && csp.includes(`'nonce-${nonce}'`));
  }
});
