import test from "node:test";
import assert from "node:assert/strict";

process.env.JWT_SECRET ||= "test-secret-test-secret-test-secret-123";

test("reset links are bound to the password they were issued for (quality review #7)", async () => {
  const t = await import("../src/lib/auth/password-token");
  const fp = t.passwordFingerprint("$2a$12$oldhash");
  const token = t.generateAccountLinkToken("Jo@X.com", fp);
  assert.deepEqual(t.validateAccountLinkTokenDetailed(token), { email: "jo@x.com", bind: fp });
  assert.equal(t.validateAccountLinkToken(token), "jo@x.com");
  assert.notEqual(t.passwordFingerprint("$2a$12$newhash"), fp, "changing the password invalidates the binding");
});

test("unbound (set-password / older) tokens still validate", async () => {
  const t = await import("../src/lib/auth/password-token");
  const token = t.generateAccountLinkToken("a@b.co");
  assert.deepEqual(t.validateAccountLinkTokenDetailed(token), { email: "a@b.co", bind: null });
});

test("tampering with the binding breaks the signature", async () => {
  const t = await import("../src/lib/auth/password-token");
  const token = t.generateAccountLinkToken("a@b.co", t.passwordFingerprint("h"));
  const decoded = Buffer.from(token, "base64url").toString("utf8");
  const forged = Buffer.from(decoded.replace(/\.([0-9a-f]+):/, ".0000000000000000:")).toString("base64url");
  assert.equal(t.validateAccountLinkTokenDetailed(forged), null);
});

test("reset route rejects a link whose binding no longer matches", async () => {
  const fs = await import("node:fs");
  const src = fs.readFileSync("src/app/api/auth/reset-password/route.ts", "utf8");
  assert.ok(src.includes("tokenClaims.bind !== passwordFingerprint(customer.password_hash)"));
});
