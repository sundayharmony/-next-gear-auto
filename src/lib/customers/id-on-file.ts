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
