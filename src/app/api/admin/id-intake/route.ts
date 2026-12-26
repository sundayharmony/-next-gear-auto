import { NextRequest, NextResponse } from "next/server";
import { getServiceSupabase } from "@/lib/db/supabase";
import { escapeLike } from "@/lib/db/escape-like";
import { verifyAdmin } from "@/lib/auth/admin-check";
import { fullName, licenseRecord, loadMatchClients, readIntakeDetails } from "@/lib/customers/id-intake";
import { matchClients } from "@/lib/customers/id-match";
import { refreshSignedAgreements } from "@/lib/customers/refresh-agreements";
import { validateImageOrPdfMagicBytes } from "@/lib/security/magic-bytes";
import { logger } from "@/lib/utils/logger";
import { isValidEmailFormat } from "@/lib/utils/validation";

/**
 * POST: saves an ID that staff scanned and confirmed. Multipart form:
 *  - data: JSON {action: "update" | "create", customerId?, email?, phone?, allowDuplicate?, ...license fields}
 *  - front, back: the flattened card photos; portrait: the square profile picture (all optional JPEGs)
 * Photos upload first and the client row is written once, so a failure never leaves half a client.
 */
export const maxDuration = 60;

const MAX_BYTES = 3 * 1024 * 1024;
const bad = (error: string, status = 400, extra: object = {}) => NextResponse.json({ success: false, error, ...extra }, { status });

export async function POST(request: NextRequest) {
  const auth = await verifyAdmin(request);
  if (!auth.authorized) return auth.response;

  let form: FormData;
  let body: Record<string, unknown>;
  try {
    form = await request.formData();
    const parsed: unknown = JSON.parse(String(form.get("data") ?? ""));
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return bad("Invalid request");
    body = parsed as Record<string, unknown>;
  } catch {
    return bad("Invalid request");
  }

  const read = readIntakeDetails(body);
  if ("error" in read) return bad(read.error);
  const { details } = read;
  const creating = body.action === "create";
  if (!creating && body.action !== "update") return bad("Choose whether to update a client or add a new one");
  const customerId = creating ? `c_${crypto.randomUUID()}` : typeof body.customerId === "string" ? body.customerId : "";
  if (!customerId) return bad("Choose the client to update");

  const images: { kind: "front" | "back" | "portrait"; bytes: Buffer }[] = [];
  for (const kind of ["front", "back", "portrait"] as const) {
    const file = form.get(kind);
    if (!(file instanceof File)) continue;
    if (file.type !== "image/jpeg" || file.size > MAX_BYTES) return bad("Photos must be JPEG, up to 3 MB each");
    const bytes = Buffer.from(await file.arrayBuffer());
    if (!validateImageOrPdfMagicBytes(bytes, file.type)) return bad("One of the photos is not a real JPEG");
    images.push({ kind, bytes });
  }

  try {
    const supabase = getServiceSupabase();
    const email = typeof body.email === "string" ? body.email.trim().toLowerCase() : "";
    const phone = typeof body.phone === "string" ? body.phone.trim() : "";
    let previousLicense: unknown = null;

    if (creating) {
      if (!details.firstName || !details.lastName) return bad("Enter the first and last name");
      if (!email) return bad("Enter the client's email. It is needed for bookings and sign-in.");
      if (email.length > 255 || !isValidEmailFormat(email)) return bad("That email address does not look right");
      if (phone.length > 20) return bad("Phone must be 20 characters or fewer");
      const { data: taken, error: takenError } = await supabase.from("customers").select("id, name").ilike("email", escapeLike(email)).limit(1);
      if (takenError) throw takenError;
      if (taken?.length) return bad(`${taken[0].name || "Another client"} already uses this email`, 409, { existingId: taken[0].id });
      if (body.allowDuplicate !== true) {
        const same = matchClients(details, await loadMatchClients(supabase)).find((m) => m.strength === "exact");
        if (same) return bad(`This looks like ${same.client.name}, who is already a client (${same.reason.toLowerCase()})`, 409, { existingId: same.client.id });
      }
    } else {
      const { data: existing, error } = await supabase.from("customers").select("id, driver_license").eq("id", customerId).maybeSingle();
      if (error) throw error;
      if (!existing) return bad("Client not found", 404);
      previousLicense = existing.driver_license;
    }

    const row: Record<string, unknown> = { driver_license: licenseRecord(previousLicense, details, auth.adminId) };
    if (details.dob) row.dob = details.dob;

    const uploaded: { bucket: string; path: string }[] = [];
    const undoUploads = async () => {
      for (const u of uploaded) await supabase.storage.from(u.bucket).remove([u.path]).catch(() => undefined);
    };
    for (const { kind, bytes } of images) {
      const bucket = kind === "portrait" ? "profile-pictures" : "booking-documents";
      const path =
        kind === "portrait"
          ? `profiles/${customerId}_${crypto.randomUUID()}.jpg`
          : `customers/${customerId}/${kind === "front" ? "id_document" : "id_document_back"}_${crypto.randomUUID()}.jpg`;
      const { error } = await supabase.storage.from(bucket).upload(path, bytes, { contentType: "image/jpeg" });
      if (error) {
        logger.error("ID intake upload error:", error);
        await undoUploads();
        return bad("Could not store the photos. Nothing was saved; try again.", 500);
      }
      uploaded.push({ bucket, path });
      const column = kind === "portrait" ? "profile_picture_url" : kind === "front" ? "id_document_url" : "id_document_back_url";
      row[column] = supabase.storage.from(bucket).getPublicUrl(path).data.publicUrl;
    }

    const { error: writeError } = creating
      ? await supabase.from("customers").insert({
          id: customerId, name: fullName(details, false).slice(0, 100), email, phone: phone || null, role: "customer", created_at: new Date().toISOString(), ...row,
        })
      : await supabase.from("customers").update(row).eq("id", customerId);
    if (writeError) {
      logger.error("ID intake save error:", writeError);
      await undoUploads();
      return bad("Could not save the client. Nothing was changed; try again.", 500);
    }

    const agreements = creating ? { agreementsUpdated: 0, agreementsFailed: 0 } : await refreshSignedAgreements(supabase, customerId);
    return NextResponse.json({ success: true, customerId, created: creating, ...agreements }, { status: creating ? 201 : 200 });
  } catch (error) {
    logger.error("ID intake error:", error);
    return bad("Could not save the client", 500);
  }
}
