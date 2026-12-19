import test from "node:test";
import assert from "node:assert/strict";
import { NextRequest } from "next/server";

process.env.LIFEBOARD_OAUTH_SECRET = "test-secret-test-secret-test-secret-123456";
process.env.JWT_SECRET = process.env.JWT_SECRET || "jwt-secret-jwt-secret-jwt-secret-1234567";
process.env.NEXT_PUBLIC_SUPABASE_URL ||= "https://example.supabase.co";
process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ||= "test-anon-key";
process.env.SUPABASE_SERVICE_KEY ||= "test-service-key";

// The token endpoint re-checks the admins table. Answer those Supabase calls
// locally: "admin-1" is an admin, anyone else has been removed.
const realFetch = globalThis.fetch;
globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
  const url = String(input instanceof Request ? input.url : input);
  if (url.includes("/rest/v1/admins")) {
    const rows = url.includes("eq.admin-1") ? [{ id: "admin-1" }] : [];
    return new Response(JSON.stringify(rows), { status: 200, headers: { "content-type": "application/json" } });
  }
  return realFetch(input, init);
}) as typeof fetch;

const ORIGIN = "https://www.rentnextgearauto.com";
const req = (path: string, init: { method?: string; headers?: Record<string, string>; body?: string } = {}) =>
  new NextRequest(ORIGIN + path, { method: init.method || "GET", headers: { host: "www.rentnextgearauto.com", "x-forwarded-proto": "https", ...(init.headers || {}) }, body: init.body });

async function pkcePair() {
  const verifier = "v".repeat(20) + crypto.randomUUID().replace(/-/g, "");
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(verifier));
  const challenge = Buffer.from(digest).toString("base64").replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
  return { verifier, challenge };
}

test("redirect allowlist accepts Claude callbacks only", async () => {
  const { isAllowedRedirectUri } = await import("@/lib/lifeboard/oauth");
  assert.equal(isAllowedRedirectUri("https://claude.ai/api/mcp/auth_callback"), true);
  assert.equal(isAllowedRedirectUri("http://localhost:3118/callback"), true);
  assert.equal(isAllowedRedirectUri("http://127.0.0.1:9/callback"), true);
  assert.equal(isAllowedRedirectUri("https://evil.example/api/mcp/auth_callback"), false);
  assert.equal(isAllowedRedirectUri("http://localhost.evil.com/callback"), false);
  assert.equal(isAllowedRedirectUri(""), false);
});

test("MCP endpoint demands a bearer token and points at discovery", async () => {
  const { POST } = await import("@/app/api/lifeboard/mcp/route");
  const res = await POST(req("/api/lifeboard/mcp", { method: "POST", body: "{}" }));
  assert.equal(res.status, 401);
  assert.match(res.headers.get("www-authenticate") || "", /resource_metadata="https:\/\/www\.rentnextgearauto\.com\/\.well-known\/oauth-protected-resource\/api\/lifeboard\/mcp"/);
});

test("code + PKCE exchange yields a token that lists tools", async () => {
  const { issueCode } = await import("@/lib/lifeboard/oauth");
  const { POST: token } = await import("@/app/api/lifeboard/oauth/token/route");
  const { POST: mcp } = await import("@/app/api/lifeboard/mcp/route");
  const { verifier, challenge } = await pkcePair();
  const ru = "https://claude.ai/api/mcp/auth_callback";
  const code = await issueCode(ORIGIN, "admin-1", challenge, ru, "lb_x");

  const bad = await token(req("/api/lifeboard/oauth/token", { method: "POST", headers: { "content-type": "application/x-www-form-urlencoded" }, body: new URLSearchParams({ grant_type: "authorization_code", code, redirect_uri: ru, code_verifier: "x".repeat(50) }).toString() }));
  assert.equal(bad.status, 400);

  const good = await token(req("/api/lifeboard/oauth/token", { method: "POST", headers: { "content-type": "application/x-www-form-urlencoded" }, body: new URLSearchParams({ grant_type: "authorization_code", code, redirect_uri: ru, code_verifier: verifier, client_id: "lb_x" }).toString() }));
  assert.equal(good.status, 200);
  const tok = await good.json();
  assert.ok(tok.access_token && tok.refresh_token);

  const refreshed = await token(req("/api/lifeboard/oauth/token", { method: "POST", headers: { "content-type": "application/x-www-form-urlencoded" }, body: new URLSearchParams({ grant_type: "refresh_token", refresh_token: tok.refresh_token }).toString() }));
  assert.equal(refreshed.status, 200);

  // a refresh token is not an access token
  const wrong = await mcp(req("/api/lifeboard/mcp", { method: "POST", headers: { authorization: `Bearer ${tok.refresh_token}` }, body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/list" }) }));
  assert.equal(wrong.status, 401);

  const init = await mcp(req("/api/lifeboard/mcp", { method: "POST", headers: { authorization: `Bearer ${tok.access_token}` }, body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "initialize", params: { protocolVersion: "2025-06-18" } }) }));
  assert.equal((await init.json()).result.protocolVersion, "2025-06-18");

  const list = await mcp(req("/api/lifeboard/mcp", { method: "POST", headers: { authorization: `Bearer ${tok.access_token}` }, body: JSON.stringify({ jsonrpc: "2.0", id: 2, method: "tools/list" }) }));
  const names = (await list.json()).result.tools.map((t: { name: string }) => t.name);
  assert.deepEqual(names, ["upcoming_trips", "earnings", "fleet_status", "maintenance_due", "report_maintenance"]);

  const note = await mcp(req("/api/lifeboard/mcp", { method: "POST", headers: { authorization: `Bearer ${tok.access_token}` }, body: JSON.stringify({ jsonrpc: "2.0", method: "notifications/initialized" }) }));
  assert.equal(note.status, 202);
});

test("authorize refuses unknown redirect URIs and asks non-admins to sign in", async () => {
  const { GET } = await import("@/app/api/lifeboard/oauth/authorize/route");
  const { challenge } = await pkcePair();
  const evil = await GET(req(`/api/lifeboard/oauth/authorize?response_type=code&client_id=x&redirect_uri=${encodeURIComponent("https://evil.example/cb")}&code_challenge=${challenge}&code_challenge_method=S256`));
  assert.equal(evil.status, 400);
  const anon = await GET(req(`/api/lifeboard/oauth/authorize?response_type=code&client_id=x&redirect_uri=${encodeURIComponent("https://claude.ai/api/mcp/auth_callback")}&code_challenge=${challenge}&code_challenge_method=S256&state=s1`));
  assert.equal(anon.status, 200);
  assert.match(await anon.text(), /Sign in/);
});

test("registration rejects non-Claude redirect URIs", async () => {
  const { POST } = await import("@/app/api/lifeboard/oauth/register/route");
  const bad = await POST(req("/api/lifeboard/oauth/register", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ redirect_uris: ["https://evil.example/cb"] }) }));
  assert.equal(bad.status, 400);
  const ok = await POST(req("/api/lifeboard/oauth/register", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ redirect_uris: ["https://claude.ai/api/mcp/auth_callback"] }) }));
  assert.equal(ok.status, 201);
});

test("consent POST accepts this site's origin, a null origin, and rejects other sites", async () => {
  const { isSameSiteOrigin } = await import("@/lib/lifeboard/oauth");
  assert.equal(isSameSiteOrigin("https://www.rentnextgearauto.com", ORIGIN), true);
  assert.equal(isSameSiteOrigin("null", ORIGIN), true);
  assert.equal(isSameSiteOrigin(null, ORIGIN), true);
  assert.equal(isSameSiteOrigin("https://evil.example", ORIGIN), false);

  const { POST } = await import("@/app/api/lifeboard/oauth/authorize/route");
  const { signToken } = await import("@/lib/lifeboard/oauth");
  const { challenge } = await pkcePair();
  const consent = await signToken({ typ: "consent", sub: "admin-1", cc: challenge, ru: "https://claude.ai/api/mcp/auth_callback", cid: "x", st: "s" }, ORIGIN, "10m");
  const body = new URLSearchParams({ consent, decision: "allow" }).toString();
  const ct = { "content-type": "application/x-www-form-urlencoded" };
  const evil = await POST(req("/api/lifeboard/oauth/authorize", { method: "POST", headers: { ...ct, origin: "https://evil.example" }, body }));
  assert.equal(evil.status, 403);
  // Origin: null gets past the origin check and stops at the admin session check (no cookie here)
  const nul = await POST(req("/api/lifeboard/oauth/authorize", { method: "POST", headers: { ...ct, origin: "null" }, body }));
  assert.equal(nul.status, 401);
});

test("token endpoint refuses grants for a removed admin", async () => {
  const { issueRefresh } = await import("@/lib/lifeboard/oauth");
  const { POST: token } = await import("@/app/api/lifeboard/oauth/token/route");
  const refresh_token = await issueRefresh(ORIGIN, "former-admin");
  const res = await token(req("/api/lifeboard/oauth/token", { method: "POST", headers: { "content-type": "application/x-www-form-urlencoded" }, body: new URLSearchParams({ grant_type: "refresh_token", refresh_token }).toString() }));
  assert.equal(res.status, 400);
  assert.equal((await res.json()).error, "invalid_grant");
});
