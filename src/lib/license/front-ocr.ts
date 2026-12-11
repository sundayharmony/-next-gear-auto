/**
 * Turns raw OCR text from the FRONT of a U.S. driver's license into suggested fields.
 * Suggestions only: staff always review and confirm before anything is saved.
 */
export interface FrontLicenseGuess {
  licenseNumber: string | null;
  licenseState: string | null;
  dob: string | null; // YYYY-MM-DD
  expires: string | null; // YYYY-MM-DD
  addressLine: string | null;
  city: string | null;
  state: string | null;
  zip: string | null;
}

const STATE_NAMES: Record<string, string> = {
  "NEW JERSEY": "NJ", "NEW YORK": "NY", PENNSYLVANIA: "PA", DELAWARE: "DE", CONNECTICUT: "CT",
  MARYLAND: "MD", FLORIDA: "FL", GEORGIA: "GA", "NORTH CAROLINA": "NC", "SOUTH CAROLINA": "SC",
  VIRGINIA: "VA", MASSACHUSETTS: "MA", OHIO: "OH", TEXAS: "TX", CALIFORNIA: "CA",
};
const STATE_CODES = new Set(Object.values(STATE_NAMES).concat(["AL", "AK", "AZ", "AR", "CO", "HI", "ID", "IL", "IN", "IA", "KS", "KY", "LA", "ME", "MI", "MN", "MS", "MO", "MT", "NE", "NV", "NH", "NM", "ND", "OK", "OR", "RI", "SD", "TN", "UT", "VT", "WA", "WV", "WI", "WY", "DC"]));

function toIso(m: string, d: string, y: string): string | null {
  const month = Number(m), day = Number(d), year = Number(y.length === 2 ? (Number(y) > 40 ? "19" + y : "20" + y) : y);
  if (month < 1 || month > 12 || day < 1 || day > 31 || year < 1900 || year > 2100) return null;
  return `${year}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
}

/** All MM/DD/YYYY dates with the text that precedes each one on its line. */
function findDates(text: string): { iso: string; before: string }[] {
  const out: { iso: string; before: string }[] = [];
  const re = /(\d{1,2})\s*[\/\-.]\s*(\d{1,2})\s*[\/\-.]\s*(\d{4})/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(text))) {
    const iso = toIso(m[1], m[2], m[3]);
    if (!iso) continue;
    const lineStart = text.lastIndexOf("\n", m.index) + 1;
    out.push({ iso, before: text.slice(Math.max(lineStart, m.index - 14), m.index).toUpperCase() });
  }
  return out;
}

export function parseFrontLicenseText(raw: string): FrontLicenseGuess {
  const text = raw.replace(/\r/g, "").replace(/[|]/g, "I");
  const upper = text.toUpperCase();
  const guess: FrontLicenseGuess = { licenseNumber: null, licenseState: null, dob: null, expires: null, addressLine: null, city: null, state: null, zip: null };

  for (const [name, code] of Object.entries(STATE_NAMES)) {
    if (upper.includes(name)) { guess.licenseState = code; break; }
  }

  // Dates: label-based first, then earliest = birth and latest = expiration.
  const dates = findDates(text);
  guess.dob = dates.find((d) => /DOB|BIRTH|D0B/.test(d.before))?.iso ?? null;
  guess.expires = dates.find((d) => /EXP/.test(d.before))?.iso ?? null;
  const unlabeled = dates.map((d) => d.iso).sort();
  if (!guess.dob && unlabeled.length >= 2) guess.dob = unlabeled[0];
  if (!guess.expires && unlabeled.length >= 2) guess.expires = unlabeled[unlabeled.length - 1];
  if (guess.dob && guess.expires && guess.dob === guess.expires) guess.expires = null;

  // License number. New Jersey: letter + 14 digits, often printed as A1234 56789 01234.
  const nj = upper.match(/\b([A-Z])\s?(\d{4})[\s-]?(\d{5})[\s-]?(\d{5})\b/);
  if (nj) {
    guess.licenseNumber = `${nj[1]}${nj[2]}${nj[3]}${nj[4]}`;
    guess.licenseState = guess.licenseState ?? "NJ";
  } else {
    const labeled = upper.match(/(?:DLN?|LIC(?:ENSE)?(?:\s*(?:NO|NUM(?:BER)?|#))?|ID\s*NO)[\s.:#]*([A-Z0-9][A-Z0-9 -]{6,18}[A-Z0-9])/);
    if (labeled) guess.licenseNumber = labeled[1].replace(/\s+/g, " ").trim();
  }

  // Address: "CITY, ST 12345" line, with the street line just above it.
  const lines = text.split("\n").map((l) => l.trim()).filter(Boolean);
  for (let i = 0; i < lines.length; i++) {
    const m = lines[i].toUpperCase().match(/^([A-Z][A-Z .'-]{1,30}?),?\s+([A-Z]{2})\s+(\d{5})(?:-\d{4})?\b/);
    if (m && STATE_CODES.has(m[2])) {
      guess.city = titleCase(m[1]);
      guess.state = m[2];
      guess.zip = m[3];
      const prev = lines[i - 1];
      if (prev && /^\d{1,6}\s+\S+/.test(prev)) guess.addressLine = titleCase(prev.replace(/^[^A-Za-z0-9]+/, ""));
      break;
    }
  }
  if (!guess.addressLine) {
    const street = lines.find((l) => /^\d{1,6}\s+[A-Za-z0-9 .'-]+\b(ST|STREET|AVE|AVENUE|RD|ROAD|DR|DRIVE|BLVD|LN|LANE|CT|COURT|PL|WAY|TER|PKWY)\b/i.test(l));
    if (street) guess.addressLine = titleCase(street);
  }
  if (!guess.licenseState && guess.state) guess.licenseState = guess.state;
  return guess;
}

function titleCase(s: string): string {
  return s.toLowerCase().replace(/\b([a-z])/g, (c) => c.toUpperCase()).replace(/\s+/g, " ").trim();
}

/** Merge guesses from several OCR passes: first non-empty value per field wins. */
export function mergeGuesses(guesses: FrontLicenseGuess[]): FrontLicenseGuess {
  const out = { ...guesses[0] };
  for (const g of guesses.slice(1)) {
    for (const k of Object.keys(out) as (keyof FrontLicenseGuess)[]) {
      if (!out[k] && g[k]) out[k] = g[k];
    }
  }
  return out;
}

/** True when the customer's last name appears in the OCR text (helps catch the wrong photo). */
export function nameAppearsInText(fullName: string, text: string): boolean {
  const parts = fullName.toUpperCase().replace(/[^A-Z\s'-]/g, " ").split(/\s+/).filter((p) => p.length >= 3 && !["JR", "SR", "III"].includes(p));
  if (parts.length === 0) return true;
  const hay = text.toUpperCase().replace(/[^A-Z\s'-]/g, " ");
  return parts.some((p) => hay.includes(p));
}

/** Plain-language warnings for suspicious values so staff look twice. */
export function sanityWarnings(f: { dob: string; expires: string; licenseNumber: string }, today = new Date()): string[] {
  const w: string[] = [];
  if (f.dob) {
    const age = (today.getTime() - new Date(f.dob).getTime()) / (365.25 * 86400000);
    if (!(age >= 16 && age <= 100)) w.push("Date of birth looks unlikely");
  }
  if (f.expires && new Date(f.expires).getTime() < today.getTime() - 86400000) w.push("License appears expired");
  if (f.licenseNumber && f.licenseNumber.replace(/[^A-Za-z0-9]/g, "").length < 7) w.push("License number looks too short");
  return w;
}
