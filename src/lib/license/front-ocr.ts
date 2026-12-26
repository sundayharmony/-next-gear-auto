import { correctWithZip, stateFromZip } from "./zip-lookup";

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

/** Dates printed as 04/15/1990 are often read with letters in place of digits (O4/l5/I99O). */
function fixOcrDigits(text: string): string {
  return text.replace(/\b([0-9OoIl]{1,2})([\/\-.])([0-9OoIl]{1,2})\2([0-9OoIl]{4})\b/g, (_m, a, sep, b, y) => {
    const fix = (v: string) => v.replace(/[Oo]/g, "0").replace(/[Il]/g, "1");
    return `${fix(a)}${sep}${fix(b)}${sep}${fix(y)}`;
  });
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

/** Parse text and then correct state/city from the ZIP code. */
export function parseFrontLicenseText(raw: string): FrontLicenseGuess {
  return applyZipLookup(parseFrontLicenseTextRaw(raw)).guess;
}

/** Fix state and city from the ZIP (digits read reliably); returns notes describing each change. */
export function applyZipLookup(g: FrontLicenseGuess): { guess: FrontLicenseGuess; notes: string[] } {
  const { parts, notes } = correctWithZip({ city: g.city, state: g.state, zip: g.zip });
  const guess = { ...g, ...parts };
  guess.licenseState = g.licenseState ?? guess.state;
  return { guess, notes };
}

export function parseFrontLicenseTextRaw(raw: string): FrontLicenseGuess {
  const text = fixOcrDigits(raw.replace(/\r/g, "").replace(/[|]/g, "I"));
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
  const nj = upper.match(/\b([A-Z])\s?([0-9OIL]{4})[\s-]?([0-9OIL]{5})[\s-]?([0-9OIL]{5})\b/);
  if (nj) {
    guess.licenseNumber = `${nj[1]}${(nj[2] + nj[3] + nj[4]).replace(/O/g, "0").replace(/[IL]/g, "1")}`;
    guess.licenseState = guess.licenseState ?? "NJ";
  } else {
    const labeled = upper.match(/(?:DLN?|LIC(?:ENSE)?(?:\s*(?:NO|NUM(?:BER)?|#))?|ID\s*NO)[\s.:#]*([A-Z0-9][A-Z0-9 -]{6,18}[A-Z0-9])/);
    if (labeled) guess.licenseNumber = labeled[1].replace(/\s+/g, " ").trim();
  }

  Object.assign(guess, parseAddress(text));
  if (!guess.licenseState && guess.state) guess.licenseState = guess.state;
  return guess;
}

function titleCase(s: string): string {
  return s
    .replace(/\s+/g, " ")
    .trim()
    .split(" ")
    .map((w) => (/\d/.test(w) && /[A-Za-z]/.test(w) && w.length <= 4 && !/^\d+(st|nd|rd|th)$/i.test(w) ? w.toUpperCase() : w.toLowerCase().replace(/^([a-z])/, (c) => c.toUpperCase())))
    .join(" ");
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

const SUFFIX = "ST|STREET|AVE|AVENUE|RD|ROAD|DR|DRIVE|BLVD|BOULEVARD|LN|LANE|CT|COURT|PL|PLACE|WAY|TER|TERRACE|PKWY|PARKWAY|CIR|CIRCLE|HWY|HIGHWAY|PIKE|TPKE|SQ|SQUARE|ALY|ALLEY|PLZ|PLAZA";
const UNIT = /^(APT|UNIT|STE|SUITE|FL|FLOOR|#|NO\.?)\s*[A-Z0-9-]+$/i;
const LABEL = /^(?:(?:ADDRESS|ADDR|ADD|ADRS):?\s+|8\s+(?=\d))/i;

/** OCR often reads digits as look-alike letters inside a ZIP. */
function fixZip(z: string): string {
  return z.replace(/[Oo]/g, "0").replace(/[Il|]/g, "1").replace(/S/g, "5").replace(/B/g, "8");
}

function parseAddress(text: string): Pick<FrontLicenseGuess, "addressLine" | "city" | "state" | "zip"> {
  const out = { addressLine: null as string | null, city: null as string | null, state: null as string | null, zip: null as string | null };
  // Split on line breaks and on wide gaps (columns), drop empty/very short noise.
  const lines = text.split("\n").map((l) => l.replace(/\s+/g, " ").trim()).filter((l) => l.length > 2);

  const cityLine = /([A-Za-z0-9][A-Za-z0-9 .'#-]{1,60}?)[,.\s]+([A-Za-z]{2})[\s,.]+([0-9OoIl|SB]{5})(?:\s?-\s?\d{4})?\b/;
  let cityIdx = -1;
  for (let i = 0; i < lines.length; i++) {
    const m = lines[i].match(cityLine);
    if (!m) continue;
    const st = m[2].toUpperCase();
    if (!STATE_CODES.has(st)) continue;
    const zip = fixZip(m[3].toUpperCase());
    if (!/^\d{5}$/.test(zip)) continue;
    out.state = st;
    out.zip = zip;
    let prefix = m[1].replace(/^[^A-Za-z0-9]+/, "").replace(LABEL, "").trim();
    // Street and city on one line: "123 MAIN ST JERSEY CITY NJ 07302".
    const joined = prefix.match(new RegExp(`^(\\d{1,6}[A-Z]?\\s+.+?\\b(?:${SUFFIX})\\b\\.?)\\s+(.+)$`, "i"));
    if (joined) {
      out.addressLine = titleCase(joined[1]);
      prefix = joined[2];
    }
    out.city = titleCase(prefix.replace(/(?<=[A-Za-z])0(?=[A-Za-z])/g, "O").replace(/(?<=[A-Za-z])1(?=[A-Za-z])/g, "I").replace(/[^A-Za-z .'-]/g, " "));
    cityIdx = i;
    break;
  }

  // No "CITY ST ZIP" line (state unreadable): accept a ZIP at the end of a line and take the city from the text before it.
  if (cityIdx < 0) {
    for (let i = 0; i < lines.length; i++) {
      const m = lines[i].match(/^(.*?)[\s,]*([0-9OoIl|SB]{5})(?:\s?-\s?\d{4})?$/);
      if (!m) continue;
      const zip = fixZip(m[2].toUpperCase());
      const st = /^\d{5}$/.test(zip) ? stateFromZip(zip) : null;
      if (!st || /\d{4,}/.test(m[1])) continue;
      const words = m[1].replace(/[^A-Za-z .'-]/g, " ").replace(/\s+/g, " ").trim().split(" ");
      if (words.length && STATE_CODES.has(words[words.length - 1].toUpperCase())) words.pop();
      out.zip = zip;
      out.state = st;
      out.city = words.length ? titleCase(words.join(" ")) : null;
      cityIdx = i;
      break;
    }
  }

  if (!out.addressLine) {
    const streetRe = new RegExp(`\\b(\\d{1,6}[A-Z]?\\s+[A-Za-z0-9 .'#-]*?\\b(?:${SUFFIX})\\b\\.?(?:\\s+[NSEW]{1,2}\\b)?(?:\\s+(?:(?:APT|UNIT|STE|#)\\s*[A-Z0-9-]+|FL\\s*\\d{1,2}\\b))?)`, "i");
    const from = cityIdx >= 0 ? cityIdx - 1 : lines.length - 1;
    // Prefer the lines just above the city line, then anywhere.
    const order = [...Array.from({ length: Math.max(0, from + 1) }, (_, k) => from - k), ...Array.from({ length: Math.max(0, lines.length - from - 1) }, (_, k) => from + 1 + k)];
    for (const idx of order) {
      const m = lines[idx]?.match(streetRe);
      if (!m) continue;
      let street = m[1];
      const next = lines[idx + 1];
      if (next && UNIT.test(next) && idx + 1 !== cityIdx) street += " " + next;
      out.addressLine = titleCase(street.replace(/\.(?=\s|$)/g, "").replace(/^[^A-Za-z0-9]+/, "").replace(LABEL, ""));
      break;
    }
  }
  // Last resort: a numbered line directly above the city line (e.g. "123 Main" with no suffix, or PO BOX).
  if (!out.addressLine && cityIdx > 0) {
    const prev = lines[cityIdx - 1];
    if (/^(P\.?\s?O\.?\s*BOX\s*\d+|\d{1,6}\s+\S+)/i.test(prev)) out.addressLine = titleCase(prev);
  }
  return out;
}
