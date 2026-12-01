import { NextRequest, NextResponse } from "next/server";
import { getServiceSupabase } from "@/lib/db/supabase";
import { generalLimiter, getClientIp, rateLimitResponse } from "@/lib/security/rate-limit";
import { getVehicleDisplayName } from "@/lib/types";
import { logger } from "@/lib/utils/logger";
import { validateTripPhotoToken } from "@/lib/trip-photos/token";
import {
  TRIP_PHOTO_SLOTS,
  isKnownSlot,
  isTripPhase,
  phaseAcceptsUploads,
  sniffImageType,
} from "@/lib/trip-photos/slots";
import { TRIP_PHOTO_BUCKET, getTripPhotoStatus } from "@/lib/trip-photos/status";

const MAX_BYTES = 6 * 1024 * 1024;

async function loadBooking(supabase: any, token: string | null) {
  const claims = token ? validateTripPhotoToken(token) : null;
  if (!claims) return null;
  const { data } = await supabase
    .from("bookings")
    .select("id, status, customer_name, vehicle_id, pickup_date, return_date, trip_photos_before_waived, trip_photos_after_waived")
    .eq("id", claims.bookingId)
    .maybeSingle();
  return data ?? null;
}

/** GET ?token= : booking summary + which photos are done. Token-gated; returns no photo URLs. */
export async function GET(request: NextRequest) {
  const limited = await generalLimiter.check(getClientIp(request));
  if (!limited.allowed) return rateLimitResponse(limited.resetAt);
  const supabase = getServiceSupabase();
  const booking = await loadBooking(supabase, new URL(request.url).searchParams.get("token"));
  if (!booking) return NextResponse.json({ success: false, message: "This link is invalid or has expired. Please contact Next Gear Auto for a new one." }, { status: 404 });

  let vehicleName = "Your rental";
  if (booking.vehicle_id) {
    const { data: v } = await supabase.from("vehicles").select("year, make, model").eq("id", booking.vehicle_id).maybeSingle();
    if (v) vehicleName = getVehicleDisplayName(v);
  }
  const status = await getTripPhotoStatus(supabase, booking.id, {
    before: booking.trip_photos_before_waived,
    after: booking.trip_photos_after_waived,
  });
  return NextResponse.json(
    {
      success: true,
      booking: {
        firstName: String(booking.customer_name || "").split(" ")[0] || "there",
        vehicleName,
        pickupDate: booking.pickup_date,
        returnDate: booking.return_date,
        status: booking.status,
      },
      slots: TRIP_PHOTO_SLOTS,
      phases: {
        before: { ...status.before, open: phaseAcceptsUploads("before", booking.status) },
        after: { ...status.after, open: phaseAcceptsUploads("after", booking.status) },
      },
    },
    { headers: { "Cache-Control": "no-store" } },
  );
}

/** POST multipart: token, phase, slot, file (JPEG/PNG). Replaces any earlier photo for the slot. */
export async function POST(request: NextRequest) {
  const limited = await generalLimiter.check(getClientIp(request));
  if (!limited.allowed) return rateLimitResponse(limited.resetAt);
  try {
    const form = await request.formData();
    const supabase = getServiceSupabase();
    const booking = await loadBooking(supabase, String(form.get("token") || ""));
    if (!booking) return NextResponse.json({ success: false, message: "This link is invalid or has expired." }, { status: 404 });

    const phase = form.get("phase");
    const slot = form.get("slot");
    const file = form.get("file") as File | null;
    if (!isTripPhase(phase) || !isKnownSlot(slot) || !file) {
      return NextResponse.json({ success: false, message: "Missing photo details." }, { status: 400 });
    }
    if (!phaseAcceptsUploads(phase, booking.status)) {
      return NextResponse.json(
        { success: false, message: phase === "before" ? "Check-in photos are closed for this booking." : "Check-out photos open once your trip has started." },
        { status: 409 },
      );
    }
    if (file.size > MAX_BYTES) return NextResponse.json({ success: false, message: "Photo is too large. Please try again." }, { status: 413 });

    const bytes = new Uint8Array(await file.arrayBuffer());
    const type = sniffImageType(bytes);
    if (!type) return NextResponse.json({ success: false, message: "Please upload a JPG or PNG photo." }, { status: 400 });

    const path = `${booking.id}/${phase}/${slot}-${Date.now()}.${type === "image/png" ? "png" : "jpg"}`;
    const { error: upErr } = await supabase.storage.from(TRIP_PHOTO_BUCKET).upload(path, bytes, { contentType: type, upsert: false });
    if (upErr) {
      logger.error("Trip photo upload error:", upErr);
      return NextResponse.json({ success: false, message: "Upload failed. Please try again." }, { status: 500 });
    }

    const { data: old } = await supabase.from("trip_photos").select("storage_path").eq("booking_id", booking.id).eq("phase", phase).eq("slot", slot).maybeSingle();
    const { error: dbErr } = await supabase.from("trip_photos").upsert(
      { booking_id: booking.id, phase, slot, storage_path: path, file_name: file.name.slice(0, 120), content_type: type, size_bytes: bytes.length, uploaded_by: "client", created_at: new Date().toISOString() },
      { onConflict: "booking_id,phase,slot" },
    );
    if (dbErr) {
      await supabase.storage.from(TRIP_PHOTO_BUCKET).remove([path]);
      logger.error("Trip photo record error:", dbErr);
      return NextResponse.json({ success: false, message: "Upload failed. Please try again." }, { status: 500 });
    }
    if (old?.storage_path && old.storage_path !== path) await supabase.storage.from(TRIP_PHOTO_BUCKET).remove([old.storage_path]);

    const status = await getTripPhotoStatus(supabase, booking.id, { before: booking.trip_photos_before_waived, after: booking.trip_photos_after_waived });
    return NextResponse.json({ success: true, phase: status[phase] });
  } catch (err) {
    logger.error("Trip photo POST error:", err);
    return NextResponse.json({ success: false, message: "Upload failed. Please try again." }, { status: 500 });
  }
}
