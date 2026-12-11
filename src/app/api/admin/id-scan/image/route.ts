import { NextRequest, NextResponse } from "next/server";
import { getServiceSupabase } from "@/lib/db/supabase";
import { verifyAdminOrManager } from "@/lib/auth/admin-check";
import { findFrontIdOnFile } from "@/lib/customers/id-on-file";

/** Staff-only: streams a customer's front-of-license photo (used by the scanner if the browser can't fetch it directly). */
export async function GET(request: NextRequest) {
  const auth = await verifyAdminOrManager(request);
  if (!auth.authorized) return auth.response;
  const customerId = new URL(request.url).searchParams.get("customerId");
  if (!customerId) return NextResponse.json({ success: false, error: "customerId required" }, { status: 400 });
  const url = await findFrontIdOnFile(getServiceSupabase(), customerId);
  let host = "";
  try { host = url ? new URL(url).hostname : ""; } catch { host = ""; }
  if (!url || !url.startsWith("https://") || !host.endsWith(".supabase.co")) {
    return NextResponse.json({ success: false, error: "No photo on file" }, { status: 404 });
  }
  const upstream = await fetch(url);
  if (!upstream.ok) return NextResponse.json({ success: false, error: "Photo unavailable" }, { status: 502 });
  const type = upstream.headers.get("content-type") || "image/jpeg";
  if (!type.startsWith("image/")) return NextResponse.json({ success: false, error: "Not an image" }, { status: 415 });
  return new NextResponse(await upstream.arrayBuffer(), { headers: { "Content-Type": type, "Cache-Control": "private, no-store" } });
}
