import { NextRequest, NextResponse } from "next/server";
import { verifyAdminOrManager } from "@/lib/auth/admin-check";
import { getServiceSupabase } from "@/lib/db/supabase";
import { logger } from "@/lib/utils/logger";
import { generateTripPhotoToken, tripPhotoUrl } from "@/lib/trip-photos/token";
import { isKnownSlot, isTripPhase, sniffImageType } from "@/lib/trip-photos/slots";
import { TRIP_PHOTO_BUCKET, getTripPhotoStatus } from "@/lib/trip-photos/status";
import { sendTripPhotosLinkEmail } from "@/lib/email/mailer";
import { getVehicleDisplayName } from "@/lib/types";

const MAX_BYTES = 6 * 1024 * 1024;

/** GET ?booking_id= : status, waivers, photos with 10-minute signed URLs, and a shareable upload link. */
export async function GET(req: NextRequest) {
  const auth = await verifyAdminOrManager(req);
  if (!auth.authorized) return auth.response;
  const bookingId = new URL(req.url).searchParams.get("booking_id");
  if (!bookingId) return NextResponse.json({ success: false, message: "booking_id required" }, { status: 400 });
  const supabase = getServiceSupabase();
  const { data: booking } = await supabase
    .from("bookings")
    .select("id, status, trip_photos_before_waived, trip_photos_after_waived")
    .eq("id", bookingId)
    .maybeSingle();
  if (!booking) return NextResponse.json({ success: false, message: "Booking not found" }, { status: 404 });

  const { data: rows } = await supabase
    .from("trip_photos")
    .select("phase, slot, storage_path, uploaded_by, created_at")
    .eq("booking_id", bookingId)
    .order("created_at", { ascending: true });
  const photos = await Promise.all(
    (rows || []).map(async (r: any) => {
      const { data } = await supabase.storage.from(TRIP_PHOTO_BUCKET).createSignedUrl(r.storage_path, 600);
      return { phase: r.phase, slot: r.slot, uploadedBy: r.uploaded_by, createdAt: r.created_at, url: data?.signedUrl ?? null };
    }),
  );
  const status = await getTripPhotoStatus(supabase, bookingId, { before: booking.trip_photos_before_waived, after: booking.trip_photos_after_waived });
  let link: string | null = null;
  try { link = tripPhotoUrl(generateTripPhotoToken(bookingId)); } catch { link = null; }
  return NextResponse.json({ success: true, status, photos, link }, { headers: { "Cache-Control": "no-store" } });
}

/** PATCH {bookingId, phase, waived} : waive or restore the photo requirement. */
export async function PATCH(req: NextRequest) {
  const auth = await verifyAdminOrManager(req);
  if (!auth.authorized) return auth.response;
  const body = await req.json().catch(() => ({}));
  if (!body.bookingId || !isTripPhase(body.phase) || typeof body.waived !== "boolean") {
    return NextResponse.json({ success: false, message: "bookingId, phase and waived are required" }, { status: 400 });
  }
  const supabase = getServiceSupabase();
  const col = body.phase === "before" ? "trip_photos_before_waived" : "trip_photos_after_waived";
  const { error } = await supabase.from("bookings").update({ [col]: body.waived }).eq("id", body.bookingId);
  if (error) return NextResponse.json({ success: false, message: "Could not update" }, { status: 500 });
  await supabase.from("booking_activity").insert({
    booking_id: body.bookingId,
    action: body.waived ? "trip_photos_waived" : "trip_photos_requirement_restored",
    details: { phase: body.phase, by: auth.userId },
  });
  return NextResponse.json({ success: true });
}

/**
 * POST JSON {bookingId, phase, sendEmail:true} : email the upload link to the renter.
 * POST multipart {bookingId, phase, slot, file} : staff uploads a photo on the renter's behalf.
 */
export async function POST(req: NextRequest) {
  const auth = await verifyAdminOrManager(req);
  if (!auth.authorized) return auth.response;
  const supabase = getServiceSupabase();
  try {
    if ((req.headers.get("content-type") || "").includes("application/json")) {
      const body = await req.json().catch(() => ({}));
      if (!body.bookingId || !isTripPhase(body.phase)) return NextResponse.json({ success: false, message: "bookingId and phase required" }, { status: 400 });
      const { data: b } = await supabase.from("bookings").select("id, customer_name, customer_email, vehicle_id, pickup_date, return_date, total_price, deposit").eq("id", body.bookingId).maybeSingle();
      if (!b?.customer_email) return NextResponse.json({ success: false, message: "This booking has no customer email" }, { status: 400 });
      const { data: v } = await supabase.from("vehicles").select("year, make, model").eq("id", b.vehicle_id).maybeSingle();
      await sendTripPhotosLinkEmail({
        bookingId: b.id, customerName: b.customer_name || "Customer", customerEmail: b.customer_email,
        vehicleName: v ? getVehicleDisplayName(v) : "Vehicle", pickupDate: b.pickup_date, returnDate: b.return_date,
        totalPrice: b.total_price ?? 0, deposit: b.deposit ?? 0, phase: body.phase,
      });
      return NextResponse.json({ success: true });
    }

    const form = await req.formData();
    const bookingId = String(form.get("bookingId") || "");
    const phase = form.get("phase");
    const slot = form.get("slot");
    const file = form.get("file") as File | null;
    if (!bookingId || !isTripPhase(phase) || !isKnownSlot(slot) || !file) return NextResponse.json({ success: false, message: "Missing details" }, { status: 400 });
    if (file.size > MAX_BYTES) return NextResponse.json({ success: false, message: "Photo too large" }, { status: 413 });
    const bytes = new Uint8Array(await file.arrayBuffer());
    const type = sniffImageType(bytes);
    if (!type) return NextResponse.json({ success: false, message: "Only JPG or PNG" }, { status: 400 });
    const path = `${bookingId}/${phase}/${slot}-${Date.now()}.${type === "image/png" ? "png" : "jpg"}`;
    const { error: upErr } = await supabase.storage.from(TRIP_PHOTO_BUCKET).upload(path, bytes, { contentType: type });
    if (upErr) return NextResponse.json({ success: false, message: "Upload failed" }, { status: 500 });
    const { data: old } = await supabase.from("trip_photos").select("storage_path").eq("booking_id", bookingId).eq("phase", phase).eq("slot", slot).maybeSingle();
    const { error } = await supabase.from("trip_photos").upsert(
      { booking_id: bookingId, phase, slot, storage_path: path, file_name: file.name.slice(0, 120), content_type: type, size_bytes: bytes.length, uploaded_by: "staff", created_at: new Date().toISOString() },
      { onConflict: "booking_id,phase,slot" },
    );
    if (error) { await supabase.storage.from(TRIP_PHOTO_BUCKET).remove([path]); return NextResponse.json({ success: false, message: "Upload failed" }, { status: 500 }); }
    if (old?.storage_path && old.storage_path !== path) await supabase.storage.from(TRIP_PHOTO_BUCKET).remove([old.storage_path]);
    return NextResponse.json({ success: true });
  } catch (err) {
    logger.error("Admin trip photos error:", err);
    return NextResponse.json({ success: false, message: "Request failed" }, { status: 500 });
  }
}
