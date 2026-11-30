/**
 * Life Board connector — OAuth 2.1 helpers (stateless, signed with LIFEBOARD_OAUTH_SECRET).
 *
 * Claude (claude.ai custom connector) signs in with authorization code + PKCE (S256).
 * Only an admin who is logged in to this site can approve the connection.
 * To revoke every Life Board connection at once, rotate LIFEBOARD_OAUTH_SECRET in Vercel.
 */
import { SignJWT, jwtVerify, type JWTPayload } from "jose";
import type { NextRequest } from "next/server";

export const LIFEBOARD_MCP_PATH = "/api/lifeboard/mcp";
export const ACCESS_TTL_SECONDS = 60 * 60; // 1 hour
const REFRESH_TTL = "30d";
const CODE_TTL = "2m";

/** Redirect URIs Claude uses (hosted apps + Claude Code loopback, any port). */
const HOSTED_REDIRECTS = new Set([
  "https://claude.ai/api/mcp/auth_callback",
  "https://claude.com/api/mcp/auth_callback",
]);

export function isAllowedRedirectUri(raw: string | null | undefined): boolean {
  if (!raw) return false;
  if (HOSTED_REDIRECTS.has(raw)) return true;
  try {
    const u = new URL(raw);
    return (
      u.protocol === "http:" &&
      (u.hostname === "localhost" || u.hostname === "127.0.0.1") &&
      u.pathname === "/callback" &&
      !u.username &&
      !u.password
    );
  } catch {
    return false;
  }
}

export function isLifeboardEnabled(): boolean {
  const s = process.env.LIFEBOARD_OAUTH_SECRET;
  return Boolean(s && s.length >= 32);
}

function getSecret(): Uint8Array {
  const s = process.env.LIFEBOARD_OAUTH_SECRET;
  if (!s || s.length < 32) throw new Error("LIFEBOARD_OAUTH_SECRET must be set (32+ characters).");
  return new TextEncoder().encode(s);
}

/** Public origin of this request, e.g. https://www.rentnextgearauto.com */
export function getOrigin(req: NextRequest): string {
  const host = req.headers.get("x-forwarded-host") || req.headers.get("host") || req.nextUrl.host;
  const proto = req.headers.get("x-forwarded-proto") || req.nextUrl.protocol.replace(":", "") || "https";
  return `${proto}://${host}`;
}

export function resourceUrl(origin: string): string {
  return `${origin}${LIFEBOARD_MCP_PATH}`;
}

export function protectedResourceMetadataUrl(origin: string): string {
  return `${origin}/.well-known/oauth-protected-resource${LIFEBOARD_MCP_PATH}`;
}

export function protectedResourceMetadata(origin: string) {
  return {
    resource: resourceUrl(origin),
    authorization_servers: [origin],
    scopes_supported: ["lifeboard"],
    bearer_methods_supported: ["header"],
    resource_name: "NextGear Life Board",
  };
}

export function authorizationServerMetadata(origin: string) {
  return {
    issuer: origin,
    authorization_endpoint: `${origin}/api/lifeboard/oauth/authorize`,
    token_endpoint: `${origin}/api/lifeboard/oauth/token`,
    registration_endpoint: `${origin}/api/lifeboard/oauth/register`,
    response_types_supported: ["code"],
    grant_types_supported: ["authorization_code", "refresh_token"],
    code_challenge_methods_supported: ["S256"],
    token_endpoint_auth_methods_supported: ["none"],
    client_id_metadata_document_supported: true,
    scopes_supported: ["lifeboard"],
  };
}

type TokenKind = "code" | "access" | "refresh" | "consent";

export interface LifeboardClaims extends JWTPayload {
  typ: TokenKind;
  sub: string;
  cc?: string; // PKCE code_challenge (code)
  ru?: string; // redirect_uri (code, consent)
  cid?: string; // client_id
  st?: string; // state (consent)
}

export async function signToken(
  claims: Omit<LifeboardClaims, "iat" | "exp">,
  origin: string,
  ttl: string | number
): Promise<string> {
  return new SignJWT({ ...claims })
    .setProtectedHeader({ alg: "HS256" })
    .setIssuer(origin)
    .setAudience(claims.typ === "access" ? resourceUrl(origin) : origin)
    .setIssuedAt()
    .setJti(crypto.randomUUID())
    .setExpirationTime(typeof ttl === "number" ? Math.floor(Date.now() / 1000) + ttl : ttl)
    .sign(getSecret());
}

export async function verifyTokenOfType(
  token: string,
  typ: TokenKind,
  origin: string
): Promise<LifeboardClaims | null> {
  try {
    const { payload } = await jwtVerify(token, getSecret(), {
      issuer: origin,
      audience: typ === "access" ? resourceUrl(origin) : origin,
      algorithms: ["HS256"],
    });
    const claims = payload as LifeboardClaims;
    if (claims.typ !== typ || typeof claims.sub !== "string" || !claims.sub) return null;
    return claims;
  } catch {
    return null;
  }
}

export const issueCode = (o: string, sub: string, cc: string, ru: string, cid: string) =>
  signToken({ typ: "code", sub, cc, ru, cid }, o, CODE_TTL);
export const issueAccess = (o: string, sub: string) => signToken({ typ: "access", sub }, o, ACCESS_TTL_SECONDS);
export const issueRefresh = (o: string, sub: string) => signToken({ typ: "refresh", sub }, o, REFRESH_TTL);

/** base64url(SHA-256(verifier)) === challenge */
export async function pkceMatches(verifier: string, challenge: string): Promise<boolean> {
  if (!/^[A-Za-z0-9\-._~]{43,128}$/.test(verifier)) return false;
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(verifier));
  const b64 = Buffer.from(digest).toString("base64").replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
  return b64 === challenge;
}

/** Verify `Authorization: Bearer <access token>` on an MCP request. */
export async function verifyLifeboardBearer(req: NextRequest): Promise<LifeboardClaims | null> {
  if (!isLifeboardEnabled()) return null;
  const h = req.headers.get("authorization");
  if (!h || !h.startsWith("Bearer ")) return null;
  return verifyTokenOfType(h.slice(7).trim(), "access", getOrigin(req));
}

/** Allow the consent POST from this site (any scheme/port proxy differences ignored), or with no / "null" Origin.
 * The SameSite=Strict admin cookie and the signed consent token are the real protection. */
export function isSameSiteOrigin(from: string | null, origin: string): boolean {
  if (!from || from === "null") return true;
  try {
    return new URL(from).hostname === new URL(origin).hostname;
  } catch {
    return false;
  }
}
