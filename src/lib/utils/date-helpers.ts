/**
 * Parse a date string as LOCAL time (not UTC).
 * "2024-01-15" → January 15 in user's timezone, not UTC.
 * If the string already contains "T" (ISO datetime), use it as-is.
 */
function parseLocalDate(dateStr: string): Date {
  if (dateStr.includes("T")) return new Date(dateStr);
  // Parse YYYY-MM-DD as local date by extracting components
  const parts = dateStr.split("-");
  if (parts.length !== 3) return new Date(NaN);
  const [y, m, d] = parts.map(Number);
  // Use local time constructor so "2026-04-03" displays as Apr 3 in the user's timezone
  const date = new Date(y, m - 1, d, 0, 0, 0, 0);
  // Validate that the resulting date's month matches the input (catches invalid dates like Feb 30 wrapping to Mar 2)
  if (date.getMonth() !== m - 1) {
    return new Date(NaN);
  }
  return date;
}

export function formatDate(dateStr: string | null | undefined): string {
  if (!dateStr) return "—";
  const date = parseLocalDate(dateStr);
  if (isNaN(date.getTime())) return "—";
  return date.toLocaleDateString("en-US", {
    weekday: "short",
    year: "numeric",
    month: "short",
    day: "numeric",
  });
}

export function formatTime(timeStr: string | null | undefined): string {
  if (!timeStr) return "";
  const parts = timeStr.split(":");
  if (parts.length < 2) return timeStr;
  const [h, m] = parts.map(Number);
  if (isNaN(h) || isNaN(m)) return timeStr;
  const ampm = h >= 12 ? "PM" : "AM";
  return `${h % 12 || 12}:${String(m).padStart(2, "0")} ${ampm}`;
}

export function formatDateShort(dateStr: string | null | undefined): string {
  if (!dateStr) return "—";
  const date = parseLocalDate(dateStr);
  if (isNaN(date.getTime())) return "—";
  return date.toLocaleDateString("en-US", {
    month: "short",
    day: "numeric",
    year: "numeric",
  });
}

export function formatCurrency(amount: number): string {
  return new Intl.NumberFormat("en-US", {
    style: "currency",
    currency: "USD",
  }).format(amount);
}

export function isDateInPast(dateStr: string | null | undefined): boolean {
  if (!dateStr) return false;
  const date = parseLocalDate(dateStr);
  if (isNaN(date.getTime())) return false;
  const now = new Date();
  // Compare date portion only (ignore time)
  now.setHours(0, 0, 0, 0);
  return date < now;
}

export function isDateAfter(dateStr1: string | null | undefined, dateStr2: string | null | undefined): boolean {
  if (!dateStr1 || !dateStr2) return false;
  const d1 = parseLocalDate(dateStr1);
  const d2 = parseLocalDate(dateStr2);
  if (isNaN(d1.getTime()) || isNaN(d2.getTime())) return false;
  return d1 > d2;
}

/** Calendar date in the user's local timezone (not UTC). */
export function getLocalYmd(date: Date = new Date()): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, "0");
  const d = String(date.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

/** Shift a local YYYY-MM-DD by a number of calendar days. */
export function addDaysToYmd(ymd: string, deltaDays: number): string {
  const parts = ymd.split("-").map(Number);
  if (parts.length !== 3 || parts.some((n) => !Number.isFinite(n))) return ymd;
  const dt = new Date(parts[0], parts[1] - 1, parts[2]);
  dt.setDate(dt.getDate() + deltaDays);
  return getLocalYmd(dt);
}

export function getMinPickupDate(): string {
  const tomorrow = new Date();
  tomorrow.setDate(tomorrow.getDate() + 1);
  // Build YYYY-MM-DD from local time to avoid UTC timezone shift
  const y = tomorrow.getFullYear();
  const m = String(tomorrow.getMonth() + 1).padStart(2, "0");
  const d = String(tomorrow.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

export function daysBetween(date1: string | null | undefined, date2: string | null | undefined): number {
  if (!date1 || !date2) return 0;
  const d1 = parseLocalDate(date1);
  const d2 = parseLocalDate(date2);
  if (isNaN(d1.getTime()) || isNaN(d2.getTime())) return 0;
  const diffTime = d2.getTime() - d1.getTime();
  // Return 0 if date2 is before date1 (negative days), do not mask with Math.abs
  if (diffTime < 0) return 0;
  return Math.round(diffTime / (1000 * 60 * 60 * 24)); // round: clock changes make 23/25-hour days
}
