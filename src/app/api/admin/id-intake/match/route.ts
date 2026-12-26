import { NextRequest, NextResponse } from "next/server";
import { getServiceSupabase } from "@/lib/db/supabase";
import { verifyAdmin } from "@/lib/auth/admin-check";
import { loadMatchClients } from "@/lib/customers/id-intake";
import { matchClients, pickMatch } from "@/lib/customers/id-match";
import { logger } from "@/lib/utils/logger";
import { readJsonObject, invalidJsonResponse } from "@/lib/utils/read-json-body";

/** POST: which client a scanned ID belongs to. Reads only; nothing is saved here. */
export async function POST(request: NextRequest) {
  const auth = await verifyAdmin(request);
  if (!auth.authorized) return auth.response;
  const body = await readJsonObject(request);
  if (!body) return invalidJsonResponse();
  const str = (v: unknown) => (typeof v === "string" && v.trim() ? v.trim().slice(0, 100) : null);
  try {
    const clients = await loadMatchClients(getServiceSupabase());
    const matches = matchClients(
      { firstName: str(body.firstName), lastName: str(body.lastName), dob: str(body.dob), licenseNumber: str(body.licenseNumber), licenseState: str(body.licenseState) },
      clients,
    );
    return NextResponse.json(
      { success: true, matches: matches.slice(0, 6), pickedId: pickMatch(matches)?.client.id ?? null },
      { headers: { "Cache-Control": "no-store" } },
    );
  } catch (error) {
    logger.error("ID match error:", error);
    return NextResponse.json({ success: false, error: "Could not check existing clients" }, { status: 500 });
  }
}
