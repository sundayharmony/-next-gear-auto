/**
 * Front-of-license photo already on file for a customer: their profile first,
 * then the newest booking that has one (same fallback the admin profile page uses).
 * Returns the stored reference, or null when there is none.
 */
export async function findFrontIdOnFile(
  supabase: any,
  customerId: string | null | undefined,
): Promise<string | null> {
  if (!customerId) return null;
  const { data: profile } = await supabase
    .from("customers")
    .select("id_document_url")
    .eq("id", customerId)
    .maybeSingle();
  const fromProfile = typeof profile?.id_document_url === "string" ? profile.id_document_url.trim() : "";
  if (fromProfile) return fromProfile;

  const { data: rows } = await supabase
    .from("bookings")
    .select("id_document_url")
    .eq("customer_id", customerId)
    .not("id_document_url", "is", null)
    .order("created_at", { ascending: false })
    .limit(1);
  const fromBooking = typeof rows?.[0]?.id_document_url === "string" ? rows[0].id_document_url.trim() : "";
  return fromBooking || null;
}

/** Front and back license photos already on file (profile first, then newest booking that has one). */
export async function findIdPhotosOnFile(
  supabase: any,
  customerId: string | null | undefined,
): Promise<{ front: string | null; back: string | null }> {
  const front = await findFrontIdOnFile(supabase, customerId);
  if (!customerId) return { front, back: null };
  const clean = (v: unknown) => (typeof v === "string" && v.trim() ? v.trim() : null);
  const { data: profile } = await supabase
    .from("customers")
    .select("id_document_back_url")
    .eq("id", customerId)
    .maybeSingle();
  let back = clean(profile?.id_document_back_url);
  if (!back) {
    const { data: rows } = await supabase
      .from("bookings")
      .select("id_document_back_url")
      .eq("customer_id", customerId)
      .not("id_document_back_url", "is", null)
      .order("created_at", { ascending: false })
      .limit(1);
    back = clean(rows?.[0]?.id_document_back_url);
  }
  return { front, back };
}

/** Saves newly uploaded license photos to the customer's profile so they are never asked again. */
export async function saveIdPhotosToProfile(
  supabase: any,
  customerId: string,
  photos: { front?: string | null; back?: string | null },
): Promise<void> {
  const update: Record<string, string> = {};
  if (photos.front) update.id_document_url = photos.front;
  if (photos.back) update.id_document_back_url = photos.back;
  if (Object.keys(update).length === 0) return;
  await supabase.from("customers").update(update).eq("id", customerId);
}
