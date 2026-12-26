/** Shared checks and lookups for saving a scanned ID (POST /api/admin/id-intake and its match route). */
import type { MatchClient } from "./id-match";

export interface IntakeDetails {
  firstName: string | null; middleName: string | null; lastName: string | null;
  licenseNumber: string | null; licenseState: string | null; dob: string | null; expires: string | null;
  addressLine: string | null; city: string | null; state: string | null; zip: string | null;
  source: "barcode" | "front_scan" | "manual";
}

const text = (v: unknown, max: number): string | null => {
  if (typeof v !== "string") return null;
  const t = v.replace(/\s+/g, " ").trim();
  return t ? t.slice(0, max) : null;
};

function realDate(v: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(v)) return false;
  const d = new Date(`${v}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === v;
}

export function readIntakeDetails(body: Record<string, unknown>): { details: IntakeDetails } | { error: string } {
  const details: IntakeDetails = {
    firstName: text(body.firstName, 50), middleName: text(body.middleName, 50), lastName: text(body.lastName, 50),
    licenseNumber: text(body.licenseNumber, 30), licenseState: text(body.licenseState, 2)?.toUpperCase() ?? null,
    dob: text(body.dob, 10), expires: text(body.expires, 10),
    addressLine: text(body.addressLine, 120), city: text(body.city, 60),
    state: text(body.state, 2)?.toUpperCase() ?? null, zip: text(body.zip, 10),
    source: body.source === "barcode" || body.source === "front_scan" ? body.source : "manual",
  };
  if (details.dob && !realDate(details.dob)) return { error: "Date of birth is not a real date" };
  if (details.expires && !realDate(details.expires)) return { error: "Expiration is not a real date" };
  for (const s of [details.licenseState, details.state]) if (s && !/^[A-Z]{2}$/.test(s)) return { error: "State must be a two-letter code" };
  if (details.zip && !/^[A-Za-z0-9 -]{3,10}$/.test(details.zip)) return { error: "ZIP code looks invalid" };
  if (!details.licenseNumber && !details.dob) return { error: "Enter at least a license number or date of birth" };
  return { details };
}

export const fullName = (d: Pick<IntakeDetails, "firstName" | "middleName" | "lastName">, withMiddle = true) =>
  [d.firstName, withMiddle ? d.middleName : null, d.lastName].filter(Boolean).join(" ");

/** The driver_license value to store: what was scanned, keeping saved values the scan did not have. */
export function licenseRecord(previous: unknown, d: IntakeDetails, by: string | undefined, now = new Date()): Record<string, unknown> {
  const prev = previous && typeof previous === "object" ? (previous as Record<string, unknown>) : {};
  const prevAddress = prev.address && typeof prev.address === "object" ? (prev.address as Record<string, unknown>) : {};
  // An address is replaced as a whole, so an old street never ends up beside a new city.
  const address = d.addressLine
    ? { line1: d.addressLine, city: d.city, state: d.state, zip: d.zip }
    : { line1: prevAddress.line1 ?? null, city: prevAddress.city ?? d.city, state: prevAddress.state ?? d.state, zip: prevAddress.zip ?? d.zip };
  return {
    ...prev,
    ...(fullName(d) ? { name: fullName(d) } : {}),
    number: d.licenseNumber ?? prev.number ?? null,
    state: d.licenseState ?? prev.state ?? null,
    expires: d.expires ?? prev.expires ?? null,
    address,
    confirmed_at: now.toISOString(),
    confirmed_by: by ?? null,
    source: d.source,
  };
}

/** Every client with the few fields matching needs, a page at a time so none are missed. */
export async function loadMatchClients(supabase: any): Promise<(MatchClient & { expires: string | null; profilePictureUrl: string | null })[]> {
  const out: (MatchClient & { expires: string | null; profilePictureUrl: string | null })[] = [];
  for (let from = 0; ; from += 1000) {
    const { data, error } = await supabase
      .from("customers")
      .select("id, name, email, phone, dob, driver_license, profile_picture_url")
      .order("id", { ascending: true })
      .range(from, from + 999);
    if (error) throw error;
    for (const c of data || []) {
      const dl = c.driver_license && typeof c.driver_license === "object" ? c.driver_license : {};
      const str = (v: unknown) => (typeof v === "string" && v.trim() ? v.trim() : null);
      out.push({
        id: c.id, name: c.name ?? null, email: c.email ?? null, phone: c.phone ?? null, dob: str(c.dob)?.slice(0, 10) ?? null,
        licenseNumber: str(dl.number), licenseState: str(dl.state), nameOnLicense: str(dl.name), expires: str(dl.expires),
        profilePictureUrl: c.profile_picture_url ?? null,
      });
    }
    if (!data || data.length < 1000) return out;
  }
}
