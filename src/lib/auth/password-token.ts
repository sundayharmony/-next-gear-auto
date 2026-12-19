/**
 * HMAC-based token generation and validation for the set-password flow.
 *
 * Tokens encode: email + timestamp + random bytes, signed with JWT_SECRET.
 * They expire after TOKEN_EXPIRY_HOURS (default: 48h).
 */
import { createHmac, timingSafeEqual, randomBytes, scryptSync } from "crypto";

const TOKEN_EXPIRY_HOURS = 48;

function getSecret(): string {
  const secret = process.env.JWT_SECRET;
  if (!secret || secret.length < 32) {
    throw new Error("JWT_SECRET must be set and at least 32 characters.");
  }
  return secret;
}

/**
 * Short keyed fingerprint of a password hash. Reset links carry it so a link stops
 * working once the password changes (single use), without storing anything.
 */
export function passwordFingerprint(passwordHash: string): string {
  // scrypt (not a plain HMAC) so the fingerprint is a slow, keyed derivation of the hash.
  return scryptSync(passwordHash, `pw:${getSecret()}`, 8).toString("hex");
}

/**
 * Generate a signed set-password token for the given email.
 * `bind` (from passwordFingerprint) ties a reset link to the current password.
 */
export function generateAccountLinkToken(email: string, bind?: string): string {
  const normalizedEmail = email.toLowerCase().trim();
  const timestamp = Date.now();
  // Add random bytes to make the token unpredictable even if attacker knows the generation time.
  // The optional binding rides inside the nonce ("<random>.<bind>") so the format stays 4 parts.
  const randomNonce = randomBytes(16).toString("hex") + (bind && /^[0-9a-f]+$/.test(bind) ? `.${bind}` : "");
  const payload = `${normalizedEmail}:${timestamp}:${randomNonce}`;
  const hmac = createHmac("sha256", getSecret()).update(payload).digest("hex");
  // Encode as base64url: payload.hmac
  const token = Buffer.from(`${payload}:${hmac}`).toString("base64url");
  return token;
}

/** Validate a set-password token. Returns the email if valid, null if invalid/expired. */
export function validateAccountLinkToken(token: string): string | null {
  return validateAccountLinkTokenDetailed(token)?.email ?? null;
}

/** Like validateAccountLinkToken, plus the password binding when the link carries one. */
export function validateAccountLinkTokenDetailed(token: string): { email: string; bind: string | null } | null {
  try {
    const decoded = Buffer.from(token, "base64url").toString("utf-8");
    if (!decoded || decoded.length === 0) return null;
    const parts = decoded.split(":");
    if (parts.length < 4) return null; // email:timestamp:nonce:hmac

    const hmac = parts.pop();
    const nonce = parts.pop();
    const timestampStr = parts.pop();
    if (!hmac || !timestampStr || !nonce) return null;
    const timestamp = parseInt(timestampStr, 10);
    const email = parts.join(":"); // handles emails with colons (rare but safe)

    if (!email || isNaN(timestamp)) return null;

    // Verify HMAC signature (now includes nonce)
    const expectedPayload = `${email}:${timestamp}:${nonce}`;
    const expectedHmac = createHmac("sha256", getSecret()).update(expectedPayload).digest("hex");

    // Timing-safe comparison using Node.js built-in
    if (hmac.length !== expectedHmac.length) return null;
    // Validate hex format before creating buffers
    if (!/^[0-9a-f]+$/i.test(hmac)) return null;
    const a = Buffer.from(hmac, "hex");
    const b = Buffer.from(expectedHmac, "hex");
    if (a.length !== b.length) return null;
    if (!timingSafeEqual(a, b)) return null;

    // Check expiry
    const expiryMs = TOKEN_EXPIRY_HOURS * 60 * 60 * 1000;
    if (Date.now() - timestamp > expiryMs) return null;

    const dot = nonce.indexOf(".");
    return { email, bind: dot >= 0 ? nonce.slice(dot + 1) : null };
  } catch {
    return null;
  }
}
