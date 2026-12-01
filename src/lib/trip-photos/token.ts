/** HMAC-signed, expiring link token for the client trip-photo page (bookingId only). */
import { createHmac, timingSafeEqual, randomBytes } from "crypto";

const EXPIRY_DAYS = 21;

function getSecret(): string {
  const secret = process.env.JWT_SECRET;
  if (!secret || secret.length < 32) throw new Error("JWT_SECRET must be set and at least 32 characters.");
  return secret;
}

export function generateTripPhotoToken(bookingId: string): string {
  const payload = `tp:${bookingId}:${Date.now()}:${randomBytes(12).toString("hex")}`;
  const hmac = createHmac("sha256", getSecret()).update(payload).digest("hex");
  return Buffer.from(`${payload}:${hmac}`).toString("base64url");
}

export function validateTripPhotoToken(token: string, now = Date.now()): { bookingId: string } | null {
  try {
    const decoded = Buffer.from(token, "base64url").toString("utf-8");
    const parts = decoded.split(":");
    if (parts.length < 5 || parts[0] !== "tp") return null;
    const hmac = parts.pop();
    const nonce = parts.pop();
    const ts = parts.pop();
    const bookingId = parts.slice(1).join(":");
    if (!hmac || !nonce || !ts || !bookingId || !/^[0-9a-f]+$/i.test(hmac)) return null;
    const timestamp = parseInt(ts, 10);
    if (Number.isNaN(timestamp)) return null;
    const expected = createHmac("sha256", getSecret()).update(`tp:${bookingId}:${timestamp}:${nonce}`).digest("hex");
    const a = Buffer.from(hmac, "hex");
    const b = Buffer.from(expected, "hex");
    if (a.length !== b.length || !timingSafeEqual(a, b)) return null;
    if (now - timestamp > EXPIRY_DAYS * 24 * 60 * 60 * 1000) return null;
    return { bookingId };
  } catch {
    return null;
  }
}

export function tripPhotoUrl(token: string, siteOrigin?: string): string {
  const origin = (siteOrigin || process.env.NEXT_PUBLIC_SITE_URL || "https://rentnextgearauto.com").replace(/\/+$/, "");
  return `${origin}/trip-photos/${token}`;
}
