import { NextRequest, NextResponse } from "next/server";
import { getServiceSupabase } from "@/lib/db/supabase";
import { verifyAdmin } from "@/lib/auth/admin-check";
import { logger } from "@/lib/utils/logger";
import {
  MAX_SIGNATURE_BYTES,
  SIGNER_KINDS,
  isPng,
  loadSigners,
  saveSignatureImage,
  saveSignerName,
  type SignerKind,
} from "@/lib/disputes/signers";

/**
 * Admin only. Saved signatures that sign court paperwork (plea form, agreement countersignature).
 * GET  -> { signers: [{ kind, name, image: data URL | null }] }
 * PUT  { kind: "business" | "owner", image?: PNG data URL | null, name?: string }
 */
export async function GET(request: NextRequest) {
  const auth = await verifyAdmin(request);
  if (!auth.authorized) return auth.response;
  try {
    const signers = await loadSigners(getServiceSupabase());
    return NextResponse.json({
      success: true,
      signers: SIGNER_KINDS.map((kind) => ({
        kind,
        name: signers[kind].name,
        image: signers[kind].image ? `data:image/png;base64,${Buffer.from(signers[kind].image!).toString("base64")}` : null,
      })),
    });
  } catch (error) {
    logger.error("Load signatures error:", error);
    return NextResponse.json({ success: false, error: "Could not load signatures" }, { status: 500 });
  }
}

export async function PUT(request: NextRequest) {
  const auth = await verifyAdmin(request);
  if (!auth.authorized) return auth.response;
  try {
    const body = (await request.json().catch(() => ({}))) as { kind?: string; image?: string | null; name?: string };
    const kind = body.kind as SignerKind;
    if (!SIGNER_KINDS.includes(kind)) {
      return NextResponse.json({ success: false, error: "Unknown signature" }, { status: 400 });
    }
    const supabase = getServiceSupabase();
    if (typeof body.name === "string") {
      if (!body.name.trim()) return NextResponse.json({ success: false, error: "Name is required" }, { status: 400 });
      await saveSignerName(supabase, kind, body.name);
    }
    if (body.image === null) {
      await saveSignatureImage(supabase, kind, null);
    } else if (typeof body.image === "string") {
      const m = /^data:image\/png;base64,([A-Za-z0-9+/=]+)$/.exec(body.image);
      const bytes = m ? new Uint8Array(Buffer.from(m[1], "base64")) : null;
      if (!isPng(bytes) || bytes.length > MAX_SIGNATURE_BYTES) {
        return NextResponse.json({ success: false, error: "Signature must be a PNG under 512 KB" }, { status: 400 });
      }
      await saveSignatureImage(supabase, kind, bytes);
    }
    logger.info(`Signature "${kind}" updated by ${auth.adminId}`);
    return NextResponse.json({ success: true });
  } catch (error) {
    logger.error("Save signature error:", error);
    return NextResponse.json({ success: false, error: "Could not save signature" }, { status: 500 });
  }
}
