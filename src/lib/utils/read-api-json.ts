/** JSON body shape returned by this app's API routes. */
export type ApiJson = { success?: boolean; message?: string; error?: string; data?: any; [key: string]: any };

/**
 * Read an API response without discarding the server's error message.
 * A non-2xx JSON response comes back with success: false, so a caller's
 * `else setError(data.message || ...)` branch shows the real reason (for
 * example "This promo code already exists") instead of a generic network
 * error. `message` falls back to `error` (some routes use that key).
 * Throws only when the body is not JSON, like a network failure.
 */
export async function readApiJson(res: Response): Promise<ApiJson> {
  let body: unknown;
  try {
    body = await res.json();
  } catch {
    throw new Error(`HTTP ${res.status}`);
  }
  if (!body || typeof body !== "object" || Array.isArray(body)) {
    throw new Error(`HTTP ${res.status}`);
  }
  const data = body as ApiJson;
  const message =
    typeof data.message === "string" && data.message
      ? data.message
      : typeof data.error === "string" && data.error
        ? data.error
        : undefined;
  if (!res.ok) return { ...data, success: false, message };
  return message === undefined ? data : { ...data, message };
}
