/**
 * Driver's license details saved on a customer profile (customers.dob + customers.driver_license),
 * read into one flat shape for the admin Customers page.
 *
 * Plain TypeScript with no server imports, so the list API and the browser share it.
 * This is sensitive identity data: only admin responses carry it.
 */

export interface CustomerLicenseSummary {
  /** Name as printed on the license, when it was read from the barcode or typed in. */
  nameOnLicense: string | null;
  number: string | null;
  /** Two-letter state that issued the license. */
  issuingState: string | null;
  /** YYYY-MM-DD */
  expires: string | null;
  /** YYYY-MM-DD */
  dob: string | null;
  addressLine: string | null;
  city: string | null;
  addressState: string | null;
  zip: string | null;
  /** ISO timestamp of when staff confirmed the details. */
  confirmedAt: string | null;
  /** How the details got there: front photo scan, barcode, or typed in by staff. */
  source: "front_scan" | "barcode" | "manual" | null;
}

export type LicenseStatus = "verified" | "expiring" | "expired" | "photo_only" | "missing";

/** Days before expiry when a license starts showing as "Expires soon". */
export const EXPIRING_SOON_DAYS = 30;

const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;

function str(v: unknown): string | null {
  return typeof v === "string" && v.trim() ? v.trim() : null;
}

function isoDate(v: unknown): string | null {
  const s = str(v);
  if (!s) return null;
  const head = s.slice(0, 10);
  return ISO_DATE.test(head) ? head : null;
}

/** Reads customers.dob and customers.driver_license. Returns null when nothing is saved. */
export function readLicenseSummary(dob: unknown, driverLicense: unknown): CustomerLicenseSummary | null {
  const dl = (driverLicense && typeof driverLicense === "object" ? driverLicense : {}) as Record<string, unknown>;
  const address = (dl.address && typeof dl.address === "object" ? dl.address : {}) as Record<string, unknown>;
  const source = dl.source === "front_scan" || dl.source === "barcode" || dl.source === "manual" ? dl.source : null;
  const summary: CustomerLicenseSummary = {
    nameOnLicense: str(dl.name),
    number: str(dl.number),
    issuingState: str(dl.state)?.toUpperCase() ?? null,
    expires: isoDate(dl.expires),
    dob: isoDate(dob),
    addressLine: str(address.line1),
    city: str(address.city),
    addressState: str(address.state)?.toUpperCase() ?? null,
    zip: str(address.zip),
    confirmedAt: str(dl.confirmed_at),
    source,
  };
  const hasAny =
    summary.number || summary.dob || summary.expires || summary.addressLine || summary.city || summary.nameOnLicense;
  return hasAny ? summary : null;
}

function todayIso(now: Date): string {
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, "0");
  const d = String(now.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

function addDays(iso: string, days: number): string {
  const [y, m, d] = iso.split("-").map(Number);
  return todayIso(new Date(y, m - 1, d + days));
}

/**
 * Where a customer's license stands. A license only counts as verified once staff saved a number;
 * a photo with no saved details is "photo_only" so the ID scan queue can pick it up.
 */
export function licenseStatus(
  summary: CustomerLicenseSummary | null | undefined,
  hasIdPhoto: boolean,
  now: Date = new Date(),
): LicenseStatus {
  if (!summary?.number) return hasIdPhoto ? "photo_only" : "missing";
  if (summary.expires) {
    const today = todayIso(now);
    if (summary.expires < today) return "expired";
    if (summary.expires <= addDays(today, EXPIRING_SOON_DAYS)) return "expiring";
  }
  return "verified";
}

export const LICENSE_STATUS_LABEL: Record<LicenseStatus, string> = {
  verified: "License on file",
  expiring: "Expires soon",
  expired: "License expired",
  photo_only: "Needs details",
  missing: "No ID",
};

/** Whole years between a YYYY-MM-DD birth date and today. */
export function ageFromDob(dob: string | null | undefined, now: Date = new Date()): number | null {
  if (!dob || !ISO_DATE.test(dob)) return null;
  const [y, m, d] = dob.split("-").map(Number);
  let age = now.getFullYear() - y;
  const beforeBirthday = now.getMonth() + 1 < m || (now.getMonth() + 1 === m && now.getDate() < d);
  if (beforeBirthday) age -= 1;
  return age >= 0 && age < 130 ? age : null;
}

/** "City, ST 12345" from the parts that are present. */
export function formatCityStateZip(s: Pick<CustomerLicenseSummary, "city" | "addressState" | "zip">): string | null {
  const stateZip = [s.addressState, s.zip].filter(Boolean).join(" ");
  return [s.city, stateZip].filter(Boolean).join(", ") || null;
}

/** Last name on the license vs. the profile name; false only when both exist and clearly differ. */
export function licenseNameMatches(profileName: string | null | undefined, nameOnLicense: string | null | undefined): boolean {
  const norm = (v: string) => v.toLowerCase().replace(/[^a-z]/g, "");
  if (!profileName || !nameOnLicense) return true;
  const last = nameOnLicense.trim().split(/\s+/).slice(-1)[0] ?? "";
  if (!norm(last)) return true;
  return norm(profileName).includes(norm(last));
}

/** Text the customer list search matches against, lower-cased. */
export function customerSearchText(c: {
  name?: string | null;
  email?: string | null;
  phone?: string | null;
  license?: CustomerLicenseSummary | null;
}): string {
  const phoneDigits = (c.phone || "").replace(/\D/g, "");
  return [c.name, c.email, c.phone, phoneDigits, c.license?.number, c.license?.nameOnLicense]
    .filter(Boolean)
    .join(" ")
    .toLowerCase();
}
