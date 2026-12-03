import { missingRequiredSlots, slotLabel, type TripPhase } from "./slots";

export const TRIP_PHOTO_BUCKET = "trip-photos";

export interface PhaseStatus {
  uploaded: string[];
  missing: string[];
  complete: boolean;
  waived: boolean;
}
export interface TripPhotoStatus {
  before: PhaseStatus;
  after: PhaseStatus;
}

export async function getTripPhotoStatus(
  supabase: any,
  bookingId: string,
  waived: { before?: boolean | null; after?: boolean | null },
): Promise<TripPhotoStatus> {
  const { data } = await supabase.from("trip_photos").select("phase, slot").eq("booking_id", bookingId);
  const by: Record<TripPhase, string[]> = { before: [], after: [] };
  for (const r of data || []) if (r.phase === "before" || r.phase === "after") by[r.phase as TripPhase].push(r.slot);
  const build = (phase: TripPhase): PhaseStatus => {
    const missing = missingRequiredSlots(by[phase]);
    return { uploaded: by[phase], missing, complete: missing.length === 0, waived: Boolean(waived[phase]) };
  };
  return { before: build("before"), after: build("after") };
}

/**
 * Returns an error message when a status change must wait for photos, otherwise null.
 * Starting a trip needs "before" photos; completing it needs "after" photos. Staff can waive either.
 */
export async function tripPhotoGateError(
  supabase: any,
  booking: { id: string; status: string; trip_photos_before_waived?: boolean | null; trip_photos_after_waived?: boolean | null; occupancy_kind?: string | null },
  newStatus: string | undefined,
): Promise<string | null> {
  if (!newStatus || newStatus === booking.status) return null;
  const needsBefore = newStatus === "active";
  const needsAfter = newStatus === "completed";
  if (!needsBefore && !needsAfter) return null;
  const phase: TripPhase = needsBefore ? "before" : "after";
  const waived = needsBefore ? booking.trip_photos_before_waived : booking.trip_photos_after_waived;
  if (waived) return null;
  const status = await getTripPhotoStatus(supabase, booking.id, {});
  const ph = status[phase];
  if (ph.complete) return null;
  const list = ph.missing.map(slotLabel).slice(0, 4).join(", ");
  const more = ph.missing.length > 4 ? ` and ${ph.missing.length - 4} more` : "";
  return `${phase === "before" ? "Check-in" : "Check-out"} photos are incomplete (missing: ${list}${more}). Open the booking's Trip photos section to send the client the link, or waive the requirement.`;
}
