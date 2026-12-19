/** OAuth token endpoint for the Life Board connector (authorization_code + PKCE, refresh_token). */
import { NextRequest, NextResponse } from "next/server";
import {
  ACCESS_TTL_SECONDS,
  getOrigin,
  isLifeboardEnabled,
  issueAccess,
  issueRefresh,
  pkceMatches,
  verifyTokenOfType,
} from "@/lib/lifeboard/oauth";
import { createRateLimiter } from "@/lib/security/rate-limit";
import { getServiceSupabase } from "@/lib/db/supabase";
import { logger } from "@/lib/utils/logger";

const limiter = createRateLimiter({ windowMs: 60_000, max: 30, prefix: "lifeboard-token" });

/**
 * Tokens are stateless, so a refresh token would otherwise keep working for an
 * admin who has since been removed. Re-check the admins table on every grant:
 * a removed admin loses Life Board access within one access-token lifetime.
 */
async function isActiveAdmin(sub: string): Promise<boolean | null> {
  const { data, error } = await getServiceSupabase().from("admins").select("id").eq("id", sub).maybeSingle();
  if (error) {
    logger.error("Life Board token: admin lookup failed", error);
    return null;
  }
  return Boolean(data);
}

const err = (error: string, status = 400, description?: string) =>
  NextResponse.json(
    { error, ...(description ? { error_description: description } : {}) },
    { status, headers: { "Cache-Control": "no-store" } }
  );

export async function POST(req: NextRequest) {
  if (!isLifeboardEnabled()) return err("server_error", 404, "not configured");
  const ip = req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || "unknown";
  if (!(await limiter.check(ip)).allowed) return err("slow_down", 429);

  let form: URLSearchParams;
  const type = req.headers.get("content-type") || "";
  try {
    form = type.includes("application/json")
      ? new URLSearchParams(Object.entries((await req.json()) as Record<string, string>))
      : new URLSearchParams(await req.text());
  } catch {
    return err("invalid_request");
  }

  const origin = getOrigin(req);
  const grant = form.get("grant_type");
  let sub: string;

  if (grant === "authorization_code") {
    const code = await verifyTokenOfType(form.get("code") || "", "code", origin);
    if (!code || !code.cc || !code.ru) return err("invalid_grant", 400, "code invalid or expired");
    if (form.get("redirect_uri") && form.get("redirect_uri") !== code.ru) return err("invalid_grant", 400, "redirect_uri mismatch");
    if (form.get("client_id") && code.cid && form.get("client_id") !== code.cid) return err("invalid_grant", 400, "client mismatch");
    if (!(await pkceMatches(form.get("code_verifier") || "", code.cc))) return err("invalid_grant", 400, "PKCE check failed");
    sub = code.sub;
  } else if (grant === "refresh_token") {
    const rt = await verifyTokenOfType(form.get("refresh_token") || "", "refresh", origin);
    if (!rt) return err("invalid_grant", 400, "refresh token invalid or expired");
    sub = rt.sub;
  } else {
    return err("unsupported_grant_type");
  }

  const active = await isActiveAdmin(sub);
  if (active === null) return err("temporarily_unavailable", 503);
  if (!active) return err("invalid_grant", 400, "account no longer has admin access");

  return NextResponse.json(
    {
      access_token: await issueAccess(origin, sub),
      token_type: "Bearer",
      expires_in: ACCESS_TTL_SECONDS,
      refresh_token: await issueRefresh(origin, sub),
      scope: "lifeboard",
    },
    { headers: { "Cache-Control": "no-store", Pragma: "no-cache" } }
  );
}
