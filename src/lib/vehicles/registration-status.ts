/** Vehicle registration status: pure helpers shared by the admin vehicle form, list and details page. */

export const REGISTRATION_WARN_DAYS = 30;

export type RegistrationState = "missing" | "no-date" | "ok" | "expiring" | "expired";

export interface RegistrationDocLike {
  expiresOn?: string | null;
}

export interface RegistrationStatus {
  state: RegistrationState;
  /** Latest expiry on file (YYYY-MM-DD), or null. */
  expiresOn: string | null;
  /** Whole days from today until expiry (negative once expired). */
  daysLeft: number | null;
  label: string;
}

const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;

export function isIsoDate(value: unknown): value is string {
  if (typeof value !== "string" || !ISO_DATE.test(value)) return false;
  const [y, m, d] = value.split("-").map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  return dt.getUTCFullYear() === y && dt.getUTCMonth() === m - 1 && dt.getUTCDate() === d;
}

function dayNumber(iso: string): number {
  const [y, m, d] = iso.split("-").map(Number);
  return Math.round(Date.UTC(y, m - 1, d) / 86_400_000);
}

/** Today's date as YYYY-MM-DD in the browser/server local time zone. */
export function localToday(now: Date = new Date()): string {
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, "0");
  const d = String(now.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

/** Latest valid expiry date among the documents, or null. */
export function latestRegistrationExpiry(docs: RegistrationDocLike[]): string | null {
  let best: string | null = null;
  for (const doc of docs) {
    const e = doc.expiresOn;
    if (isIsoDate(e) && (!best || e > best)) best = e;
  }
  return best;
}

export function formatRegistrationDate(iso: string): string {
  const [y, m, d] = iso.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d)).toLocaleDateString("en-US", {
    month: "short",
    day: "numeric",
    year: "numeric",
    timeZone: "UTC",
  });
}

/**
 * Status from the vehicle's registration documents.
 * `docCount` 0 → missing; documents without any expiry → no-date.
 */
export function registrationStatus(
  docCount: number,
  expiresOn: string | null | undefined,
  today: string = localToday(),
  warnDays: number = REGISTRATION_WARN_DAYS
): RegistrationStatus {
  if (!docCount) return { state: "missing", expiresOn: null, daysLeft: null, label: "No registration on file" };
  if (!isIsoDate(expiresOn)) return { state: "no-date", expiresOn: null, daysLeft: null, label: "Expiry date not set" };
  const daysLeft = dayNumber(expiresOn) - dayNumber(today);
  const date = formatRegistrationDate(expiresOn);
  if (daysLeft < 0) return { state: "expired", expiresOn, daysLeft, label: `Expired ${date}` };
  if (daysLeft === 0) return { state: "expiring", expiresOn, daysLeft, label: `Expires today` };
  if (daysLeft <= warnDays) {
    return { state: "expiring", expiresOn, daysLeft, label: `Expires in ${daysLeft} day${daysLeft === 1 ? "" : "s"}` };
  }
  return { state: "ok", expiresOn, daysLeft, label: `Valid until ${date}` };
}

export const REGISTRATION_BADGE_CLASS: Record<RegistrationState, string> = {
  ok: "border-green-200 bg-green-50 text-green-700",
  expiring: "border-amber-200 bg-amber-50 text-amber-800",
  expired: "border-red-200 bg-red-50 text-red-700",
  "no-date": "border-hairline bg-fill-subtle text-ink-muted",
  missing: "border-hairline bg-fill-subtle text-ink-muted",
};

export interface RegistrationRowLike {
  expires_on?: string | null;
  created_at?: string | null;
}

/**
 * The registration to put in a court packet: the one in force on the violation date
 * (earliest expiry on or after that date), otherwise the newest upload.
 */
export function pickRegistrationForDate<T extends RegistrationRowLike>(
  rows: T[],
  violationDate: string | null | undefined
): T | null {
  if (!rows.length) return null;
  const day = typeof violationDate === "string" ? violationDate.slice(0, 10) : "";
  if (isIsoDate(day)) {
    const covering = rows
      .filter((r) => isIsoDate(r.expires_on) && (r.expires_on as string) >= day)
      .sort((a, b) => (a.expires_on as string).localeCompare(b.expires_on as string));
    if (covering.length) return covering[0];
  }
  return [...rows].sort((a, b) => String(b.created_at || "").localeCompare(String(a.created_at || "")))[0];
}
