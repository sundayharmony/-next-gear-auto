/**
 * OAuth authorize + consent page for the Life Board connector.
 * Only a logged-in NextGear admin (nga_token cookie, verified with getAuthFromRequest) can approve.
 * The admin cookie is SameSite=Strict, so the cross-site hop from claude.ai shows a
 * "Continue" link first; following it is a same-site request that carries the cookie.
 */
import { NextRequest, NextResponse } from "next/server";
import { getAuthFromRequest } from "@/lib/auth/jwt";
import { isAdminRole, tokenHasRole } from "@/lib/auth/roles";
import {
  getOrigin,
  isAllowedRedirectUri,
  isLifeboardEnabled,
  isSameSiteOrigin,
  issueCode,
  signToken,
  verifyTokenOfType,
} from "@/lib/lifeboard/oauth";

export const dynamic = "force-dynamic";

const esc = (s: string) =>
  s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c] as string);

function page(title: string, body: string, status = 200) {
  const html = `<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${esc(title)}</title>
<style>body{margin:0;font:16px/1.5 system-ui,-apple-system,sans-serif;background:#0b0b10;color:#eee;display:grid;place-items:center;min-height:100vh;padding:20px}
main{max-width:460px;background:#16161f;border:1px solid #2c2c3a;border-radius:16px;padding:28px}h1{font-size:22px;margin:0 0 12px}
ul{padding-left:20px;color:#c9c9d6}a,button{display:inline-block;min-height:44px;padding:10px 18px;border-radius:10px;font:600 16px system-ui;text-decoration:none;cursor:pointer;border:1px solid #6b4cff}
.pri{background:#6b4cff;color:#fff}.sec{background:transparent;color:#cfc6ff}.row{display:flex;gap:10px;flex-wrap:wrap;margin-top:18px}p.s{color:#9a9aab;font-size:14px}</style></head>
<body><main>${body}</main></body></html>`;
  return new NextResponse(html, {
    status,
    headers: {
      "Content-Type": "text/html; charset=utf-8",
      "Cache-Control": "no-store",
      "Content-Security-Policy": "default-src 'none'; style-src 'unsafe-inline'; form-action 'self' https://claude.ai https://claude.com http://localhost:* http://127.0.0.1:*; frame-ancestors 'none'; base-uri 'none'",
      // same-origin keeps a real Origin header on the Allow/Deny POST (no-referrer makes browsers send "Origin: null")
      "Referrer-Policy": "same-origin",
    },
  });
}

async function adminSub(req: NextRequest): Promise<string | null> {
  const p = await getAuthFromRequest(req);
  if (!p) return null;
  return isAdminRole(p.role) || tokenHasRole(p, "admin") ? p.sub : null;
}

export async function GET(req: NextRequest) {
  if (!isLifeboardEnabled()) return page("Not available", "<h1>Life Board connector is not set up</h1>", 404);
  const q = req.nextUrl.searchParams;
  const redirectUri = q.get("redirect_uri") || "";
  const clientId = q.get("client_id") || "";
  const challenge = q.get("code_challenge") || "";
  const state = q.get("state") || "";
  if (!isAllowedRedirectUri(redirectUri) || !clientId) {
    return page("Invalid request", "<h1>This sign-in link isn't valid</h1><p>Start again from Claude's connector settings.</p>", 400);
  }
  if (q.get("response_type") !== "code" || q.get("code_challenge_method") !== "S256" || !/^[A-Za-z0-9_-]{43,128}$/.test(challenge)) {
    const back = new URL(redirectUri);
    back.searchParams.set("error", "invalid_request");
    if (state) back.searchParams.set("state", state);
    return NextResponse.redirect(back, 303);
  }

  const sub = await adminSub(req);
  const self = req.nextUrl.pathname + req.nextUrl.search;
  if (!sub) {
    return page(
      "Sign in to NextGear",
      `<h1>Connect Claude to NextGear Life Board</h1>
<p>Sign in to your NextGear admin account first.</p>
<div class="row"><a class="pri" href="/login?staff=1" target="_blank" rel="noopener">Sign in (opens a new tab)</a><a class="sec" href="${esc(self)}">I'm signed in, continue</a></div>
<p class="s">After signing in, come back to this tab and press Continue.</p>`
    );
  }

  const origin = getOrigin(req);
  const consent = await signToken({ typ: "consent", sub, cc: challenge, ru: redirectUri, cid: clientId, st: state }, origin, "10m");
  return page(
    "Allow Life Board access",
    `<h1>Allow Claude Life Board to connect to NextGear?</h1>
<p>It will be able to:</p>
<ul><li>Read upcoming trips (car, renter first name, times, totals)</li><li>Read earnings per car</li><li>Read fleet and maintenance status</li><li>Add maintenance reports</li></ul>
<p class="s">It can't see customer contact details, documents or payment data, and can't change bookings. Sends you back to ${esc(new URL(redirectUri).host)}.</p>
<form method="post" action="/api/lifeboard/oauth/authorize"><input type="hidden" name="consent" value="${esc(consent)}">
<div class="row"><button class="pri" name="decision" value="allow">Allow</button><button class="sec" name="decision" value="deny">Deny</button></div></form>`
  );
}

export async function POST(req: NextRequest) {
  if (!isLifeboardEnabled()) return page("Not available", "<h1>Not set up</h1>", 404);
  const origin = getOrigin(req);
  if (!isSameSiteOrigin(req.headers.get("origin"), origin)) return page("Blocked", "<h1>Request blocked</h1>", 403);

  const form = new URLSearchParams(await req.text());
  const consent = await verifyTokenOfType(form.get("consent") || "", "consent", origin);
  if (!consent || !consent.ru || !consent.cc || !isAllowedRedirectUri(consent.ru)) {
    return page("Expired", "<h1>This approval expired</h1><p>Start again from Claude's connector settings.</p>", 400);
  }
  const sub = await adminSub(req);
  if (!sub || sub !== consent.sub) return page("Sign in again", "<h1>Your NextGear session ended</h1><p>Sign in and start again from Claude.</p>", 401);

  const back = new URL(consent.ru);
  if (consent.st) back.searchParams.set("state", consent.st);
  back.searchParams.set("iss", origin);
  if (form.get("decision") !== "allow") {
    back.searchParams.set("error", "access_denied");
    return NextResponse.redirect(back, 303);
  }
  back.searchParams.set("code", await issueCode(origin, sub, consent.cc, consent.ru, consent.cid || ""));
  return NextResponse.redirect(back, 303);
}
