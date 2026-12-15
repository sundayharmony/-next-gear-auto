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

export type IdPhotos = { front: string | null; back: string | null };

const cleanRef = (v: unknown): string | null => (typeof v === "string" && v.trim() ? v.trim() : null);

/**
 * Picks the ID photos to show for one booking. The customer's stored ID (profile, then their newest
 * booking that has one) is the source of truth; a photo uploaded to this booking only fills a side
 * the customer has nothing for.
 */
export function pickIdPhotos(
  booking: { id_document_url?: string | null; id_document_back_url?: string | null } | null | undefined,
  onFile: IdPhotos | null | undefined,
): IdPhotos {
  return {
    front: cleanRef(onFile?.front) ?? cleanRef(booking?.id_document_url),
    back: cleanRef(onFile?.back) ?? cleanRef(booking?.id_document_back_url),
  };
}

/** {@link findIdPhotosOnFile} for many customers at once (profile first, then newest booking). */
export async function findIdPhotosForCustomers(
  supabase: any,
  customerIds: string[],
): Promise<Map<string, IdPhotos>> {
  const out = new Map<string, IdPhotos>();
  const ids = Array.from(new Set(customerIds.filter(Boolean)));
  for (let i = 0; i < ids.length; i += 100) {
    const slice = ids.slice(i, i + 100);
    const [{ data: profiles }, { data: rows }] = await Promise.all([
      supabase.from("customers").select("id, id_document_url, id_document_back_url").in("id", slice),
      supabase
        .from("bookings")
        .select("customer_id, id_document_url, id_document_back_url, created_at")
        .in("customer_id", slice)
        .or("id_document_url.not.is.null,id_document_back_url.not.is.null")
        .order("created_at", { ascending: false }),
    ]);
    for (const p of profiles || []) {
      if (!p?.id) continue;
      out.set(p.id, { front: cleanRef(p.id_document_url), back: cleanRef(p.id_document_back_url) });
    }
    for (const r of rows || []) {
      const id = r?.customer_id as string | undefined;
      if (!id) continue;
      const cur = out.get(id) ?? { front: null, back: null };
      out.set(id, { front: cur.front ?? cleanRef(r.id_document_url), back: cur.back ?? cleanRef(r.id_document_back_url) });
    }
  }
  return out;
}

/**
 * The customer a booking belongs to: its customer_id, else the customer whose email matches.
 */
export async function customerIdForBooking(
  supabase: any,
  booking: { customer_id?: string | null; customer_email?: string | null } | null | undefined,
): Promise<string | null> {
  if (booking?.customer_id) return booking.customer_id;
  const email = booking?.customer_email?.trim();
  if (!email) return null;
  const escaped = email.replace(/[\\%_]/g, (c) => `\\${c}`);
  const { data } = await supabase.from("customers").select("id").ilike("email", escaped).limit(1);
  return (data?.[0]?.id as string | undefined) ?? null;
}

type BookingIdRow = {
  customer_id?: string | null;
  customer_email?: string | null;
  id_document_url?: string | null;
  id_document_back_url?: string | null;
};

/**
 * Adds the customer's stored ID to each booking row (customer_id_on_file, customer_id_front_url,
 * customer_id_back_url) so staff screens never ask for a license the customer already has on file.
 * Bookings without a customer_id are matched to a customer by email.
 */
export async function withCustomerIdPhotos<T extends object>(
  supabase: any,
  input: T[],
): Promise<Array<T & { customer_id_on_file: boolean; customer_id_front_url: string | null; customer_id_back_url: string | null }>> {
  const rows = input as Array<T & BookingIdRow>;
  const byEmail = new Map<string, string>();
  const emails = Array.from(
    new Set(
      rows
        .filter((r) => !r.customer_id && r.customer_email)
        .flatMap((r) => {
          const raw = String(r.customer_email).trim();
          return [raw, raw.toLowerCase()];
        })
        .filter(Boolean),
    ),
  );
  for (let i = 0; i < emails.length; i += 100) {
    const slice = emails.slice(i, i + 100);
    const { data } = await supabase.from("customers").select("id, email").in("email", slice);
    for (const c of data || []) {
      if (c?.id && c?.email) byEmail.set(String(c.email).trim().toLowerCase(), c.id);
    }
  }
  const customerOf = (r: BookingIdRow) =>
    r.customer_id || (r.customer_email ? byEmail.get(String(r.customer_email).trim().toLowerCase()) : undefined) || null;
  const ids = rows.map(customerOf).filter((id): id is string => Boolean(id));
  const photos = ids.length > 0 ? await findIdPhotosForCustomers(supabase, ids) : new Map<string, IdPhotos>();
  return rows.map((r) => {
    const id = customerOf(r);
    const picked = pickIdPhotos(r, id ? photos.get(id) : null);
    return {
      ...r,
      customer_id_on_file: Boolean(picked.front),
      customer_id_front_url: picked.front,
      customer_id_back_url: picked.back,
    };
  });
}
