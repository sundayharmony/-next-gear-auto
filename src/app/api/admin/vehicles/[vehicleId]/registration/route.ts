import { NextRequest, NextResponse } from "next/server";
import { getServiceSupabase } from "@/lib/db/supabase";
import { verifyAdmin } from "@/lib/auth/admin-check";
import { isValidVehicleId } from "@/lib/admin/vehicle-images";
import { EVIDENCE_BUCKET } from "@/lib/disputes/packet-data";
import { validateImageOrPdfMagicBytes } from "@/lib/security/magic-bytes";
import { isMissingColumnError } from "@/lib/utils/supabase-column-errors";
import { isIsoDate } from "@/lib/vehicles/registration-status";
import { logger } from "@/lib/utils/logger";

/**
 * Vehicle registration documents. Files live in the private ticket-evidence bucket and the
 * ticket_evidence_documents table (kind 'registration'), so court packets pick them up too.
 */
const MAX_BYTES = 10 * 1024 * 1024;
const TYPES: Record<string, string> = { "application/pdf": "pdf", "image/jpeg": "jpg", "image/png": "png" };
const SIGNED_URL_TTL_SEC = 600;
const MIGRATION_HINT = "Run supabase-vehicle-registration.sql in Supabase to save expiry dates.";

type Ctx = { params: Promise<{ vehicleId: string }> };

async function vehicleIdFrom(ctx: Ctx): Promise<string | null> {
  const { vehicleId } = await ctx.params;
  return isValidVehicleId(vehicleId) ? vehicleId.trim() : null;
}

function bad(message: string, status = 400) {
  return NextResponse.json({ success: false, message }, { status });
}

/** GET: registration documents for the vehicle, newest first, with short-lived view links. */
export async function GET(req: NextRequest, ctx: Ctx) {
  const auth = await verifyAdmin(req);
  if (!auth.authorized) return auth.response;
  const vehicleId = await vehicleIdFrom(ctx);
  if (!vehicleId) return bad("Invalid vehicle ID");
  const supabase = getServiceSupabase();
  const base = "id, file_name, content_type, size_bytes, created_at, storage_path";
  let expiryColumn = true;
  let { data, error } = await supabase
    .from("ticket_evidence_documents")
    .select(`${base}, expires_on`)
    .eq("vehicle_id", vehicleId)
    .eq("kind", "registration")
    .order("created_at", { ascending: false });
  if (error && isMissingColumnError(error)) {
    expiryColumn = false;
    ({ data, error } = await supabase
      .from("ticket_evidence_documents")
      .select(base)
      .eq("vehicle_id", vehicleId)
      .eq("kind", "registration")
      .order("created_at", { ascending: false }) as unknown as { data: typeof data; error: typeof error });
  }
  if (error) {
    logger.error("Registration GET error:", error);
    return bad("Could not load registrations", 500);
  }
  const rows = (data || []) as Array<Record<string, unknown>>;
  const documents = await Promise.all(
    rows.map(async (r) => {
      const { data: signed } = await supabase.storage
        .from(EVIDENCE_BUCKET)
        .createSignedUrl(String(r.storage_path), SIGNED_URL_TTL_SEC);
      return {
        id: r.id,
        fileName: r.file_name,
        contentType: r.content_type,
        sizeBytes: r.size_bytes ?? null,
        createdAt: r.created_at,
        expiresOn: (r.expires_on as string | null | undefined) ?? null,
        url: signed?.signedUrl ?? null,
      };
    })
  );
  return NextResponse.json(
    { success: true, documents, expiryColumn },
    { headers: { "Cache-Control": "no-store" } }
  );
}

/** POST multipart: file (PDF/JPG/PNG) and optional expiresOn (YYYY-MM-DD). */
export async function POST(req: NextRequest, ctx: Ctx) {
  const auth = await verifyAdmin(req);
  if (!auth.authorized) return auth.response;
  const vehicleId = await vehicleIdFrom(ctx);
  if (!vehicleId) return bad("Invalid vehicle ID");
  try {
    const form = await req.formData();
    const file = form.get("file") as File | null;
    const expiresRaw = String(form.get("expiresOn") || "").trim();
    if (!file) return bad("Choose a file to upload");
    const ext = TYPES[file.type];
    if (!ext) return bad("Only PDF, JPG or PNG files are accepted");
    if (file.size > MAX_BYTES) return bad("File must be 10 MB or smaller");
    if (expiresRaw && !isIsoDate(expiresRaw)) return bad("Expiry date must be a valid date");
    const buffer = Buffer.from(await file.arrayBuffer());
    if (!validateImageOrPdfMagicBytes(buffer, file.type)) return bad("File content does not match its type");

    const supabase = getServiceSupabase();
    const { data: vehicle } = await supabase.from("vehicles").select("id").eq("id", vehicleId).maybeSingle();
    if (!vehicle) return bad("Vehicle not found", 404);

    const storagePath = `vehicle/${vehicleId}/registration-${Date.now()}.${ext}`;
    const { error: upErr } = await supabase.storage
      .from(EVIDENCE_BUCKET)
      .upload(storagePath, new Uint8Array(buffer), { contentType: file.type, upsert: false });
    if (upErr) {
      logger.error("Registration upload error:", upErr);
      return bad("Upload failed", 500);
    }
    const row = {
      ticket_id: null,
      vehicle_id: vehicleId,
      kind: "registration",
      storage_path: storagePath,
      file_name: file.name.slice(0, 120) || `registration.${ext}`,
      content_type: file.type,
      size_bytes: file.size,
      uploaded_by: auth.adminId ?? null,
    };
    let warning: string | undefined;
    let { error } = await supabase
      .from("ticket_evidence_documents")
      .insert(expiresRaw ? { ...row, expires_on: expiresRaw } : row);
    if (error && expiresRaw && isMissingColumnError(error)) {
      warning = `File saved without the expiry date. ${MIGRATION_HINT}`;
      ({ error } = await supabase.from("ticket_evidence_documents").insert(row));
    }
    if (error) {
      await supabase.storage.from(EVIDENCE_BUCKET).remove([storagePath]);
      logger.error("Registration insert error:", error);
      return bad("Upload failed", 500);
    }
    return NextResponse.json({ success: true, warning });
  } catch (err) {
    logger.error("Registration POST error:", err);
    return bad("Upload failed", 500);
  }
}

/** PATCH { id, expiresOn }: set or clear a document's expiry date. */
export async function PATCH(req: NextRequest, ctx: Ctx) {
  const auth = await verifyAdmin(req);
  if (!auth.authorized) return auth.response;
  const vehicleId = await vehicleIdFrom(ctx);
  if (!vehicleId) return bad("Invalid vehicle ID");
  const body = await req.json().catch(() => ({}));
  const id = typeof body?.id === "string" ? body.id : "";
  const expiresOn = body?.expiresOn ? String(body.expiresOn) : null;
  if (!id) return bad("Document id required");
  if (expiresOn && !isIsoDate(expiresOn)) return bad("Expiry date must be a valid date");
  const { data, error } = await getServiceSupabase()
    .from("ticket_evidence_documents")
    .update({ expires_on: expiresOn })
    .eq("id", id)
    .eq("vehicle_id", vehicleId)
    .eq("kind", "registration")
    .select("id");
  if (error) {
    if (isMissingColumnError(error)) return bad(MIGRATION_HINT, 409);
    logger.error("Registration PATCH error:", error);
    return bad("Could not save the expiry date", 500);
  }
  if (!data?.length) return bad("Registration not found", 404);
  return NextResponse.json({ success: true });
}

/** DELETE ?id= : remove one registration document of this vehicle. */
export async function DELETE(req: NextRequest, ctx: Ctx) {
  const auth = await verifyAdmin(req);
  if (!auth.authorized) return auth.response;
  const vehicleId = await vehicleIdFrom(ctx);
  if (!vehicleId) return bad("Invalid vehicle ID");
  const id = new URL(req.url).searchParams.get("id");
  if (!id) return bad("Document id required");
  const supabase = getServiceSupabase();
  const { data: row } = await supabase
    .from("ticket_evidence_documents")
    .select("storage_path")
    .eq("id", id)
    .eq("vehicle_id", vehicleId)
    .eq("kind", "registration")
    .maybeSingle();
  if (!row) return bad("Registration not found", 404);
  await supabase.storage.from(EVIDENCE_BUCKET).remove([row.storage_path]);
  const { error } = await supabase.from("ticket_evidence_documents").delete().eq("id", id);
  if (error) {
    logger.error("Registration DELETE error:", error);
    return bad("Could not remove the registration", 500);
  }
  return NextResponse.json({ success: true });
}
