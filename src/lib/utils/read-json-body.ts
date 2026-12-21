import { NextResponse } from "next/server";

/**
 * Parse a request body that must be a JSON object. Returns null for malformed JSON, an empty
 * body, or a non-object (`null`, an array, a string) so the route can answer 400. Without this,
 * `await req.json()` inside a route's outer try/catch turned a bad request into a 500, and
 * destructuring a JSON `null` threw a TypeError that did the same.
 */
export async function readJsonObject(req: Request): Promise<Record<string, any> | null> {
  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return null;
  }
  if (!body || typeof body !== "object" || Array.isArray(body)) return null;
  return body as Record<string, unknown>;
}

/** Standard 400 for a body readJsonObject rejected. */
export function invalidJsonResponse() {
  return NextResponse.json({ success: false, message: "Request body must be a JSON object" }, { status: 400 });
}
