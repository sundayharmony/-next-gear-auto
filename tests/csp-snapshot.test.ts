import test from "node:test";
import assert from "node:assert/strict";
import { buildContentSecurityPolicy, pageNeedsOcrCsp } from "@/lib/security/build-csp";

const SNAPSHOT_NONCE = "test-nonce-abc123";

test("CSP directives match approved snapshot (prod)", () => {
  const csp = buildContentSecurityPolicy(SNAPSHOT_NONCE, false);
  const directives = csp.split("; ").sort();

  assert.ok(directives.includes("default-src 'self'"));
  assert.ok(directives.some((d) => d.startsWith("script-src ") && d.includes("'strict-dynamic'")));
  assert.ok(directives.some((d) => d.startsWith("script-src ") && d.includes(`'nonce-${SNAPSHOT_NONCE}'`)));
  assert.ok(directives.includes("object-src 'none'"));
  assert.ok(directives.includes("frame-ancestors 'none'"));
  assert.ok(directives.includes("upgrade-insecure-requests"));
  assert.ok(!directives.some((d) => d.includes("'unsafe-eval'")));
  // Inline style attributes must work: a nonce in style-src would disable 'unsafe-inline'.
  const styleSrc = directives.find((d) => d.startsWith("style-src "));
  assert.ok(styleSrc?.includes("'unsafe-inline'"));
  assert.ok(!styleSrc?.includes("'nonce-"));
});

test("CSP allows unsafe-eval only in development", () => {
  const devCsp = buildContentSecurityPolicy(SNAPSHOT_NONCE, true);
  assert.ok(devCsp.includes("'unsafe-eval'"));
  const prodCsp = buildContentSecurityPolicy(SNAPSHOT_NONCE, false);
  assert.ok(!prodCsp.includes("'unsafe-eval'"));
});

test("OCR CSP relaxations apply only when requested", () => {
  const normal = buildContentSecurityPolicy(SNAPSHOT_NONCE, false);
  assert.ok(!normal.includes("cdn.jsdelivr.net"));
  assert.ok(normal.includes("'strict-dynamic'"));
  const ocr = buildContentSecurityPolicy(SNAPSHOT_NONCE, false, { ocr: true });
  assert.ok(ocr.includes("https://cdn.jsdelivr.net"));
  assert.ok(ocr.includes("'wasm-unsafe-eval'"));
  assert.ok(!ocr.includes("'unsafe-eval'"));
  assert.ok(!ocr.includes("'strict-dynamic'"));
});

test("every admin page allows the OCR reader (sidebar navigation keeps the first page's CSP)", () => {
  for (const path of ["/admin", "/admin/tickets", "/admin/bookings", "/admin/id-scan"]) assert.ok(pageNeedsOcrCsp(path), path);
  for (const path of ["/", "/fleet", "/manager", "/administrator"]) assert.ok(!pageNeedsOcrCsp(path), path);
});
