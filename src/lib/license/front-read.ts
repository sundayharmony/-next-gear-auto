/**
 * Turns the text lines read from a flattened front of a license into fields. The card is read a few
 * times with different settings; each reading is parsed on its own and the readings vote, so one
 * misread character is outvoted. Results are suggestions for staff to confirm.
 */
import { applyZipLookup, parseFrontLicenseTextRaw, type FrontLicenseGuess } from "./front-ocr";
import type { TextLine } from "./text-reader";

export interface FrontReading extends FrontLicenseGuess {
  firstName: string | null;
  middleName: string | null;
  lastName: string | null;
}

export interface FrontResult extends FrontReading {
  notes: string[];
  /** Fields the readings disagreed on; the form asks staff to look at these. */
  unsure: (keyof FrontReading)[];
}

const STATES: [RegExp, string][] = [
  [/NEWJERSEY/, "NJ"], [/NEWYORK/, "NY"], [/PENNSYLVANIA/, "PA"], [/DELAWARE/, "DE"], [/CONNECTICUT/, "CT"],
  [/MARYLAND/, "MD"], [/FLORIDA/, "FL"], [/GEORGIA/, "GA"], [/NORTHCAROLINA/, "NC"], [/SOUTHCAROLINA/, "SC"],
  [/VIRGINIA/, "VA"], [/MASSACHUSETTS/, "MA"], [/OHIO/, "OH"], [/TEXAS/, "TX"], [/CALIFORNIA/, "CA"],
  [/ILLINOIS/, "IL"], [/MICHIGAN/, "MI"], [/TENNESSEE/, "TN"], [/ALABAMA/, "AL"], [/LOUISIANA/, "LA"],
  [/INDIANA/, "IN"], [/KENTUCKY/, "KY"], [/ARIZONA/, "AZ"], [/NEVADA/, "NV"], [/COLORADO/, "CO"],
  [/WASHINGTON,?DC|DISTRICTOFCOLUMBIA/, "DC"], [/RHODEISLAND/, "RI"], [/MINNESOTA/, "MN"], [/WISCONSIN/, "WI"],
];

/** Restores the spaces the reader drops: "BRONX,NY10472", "1232SNT", "DOB04/04". */
export function respace(line: string): string {
  return line
    .replace(/，/g, ",")
    .replace(/,(?=\S)/g, ", ")
    .replace(/\b([A-Za-z]{2})(\d{5})(?=\b|-)/g, "$1 $2")
    .replace(/^((?:8|ADD|ADDR)\s*)?(\d{1,5})([A-Z]{3,})/, "$1$2 $3")
    .replace(/(DOB|EXP(?:IRES)?|ISS(?:UED)?)[:.]?(?=\d)/gi, "$1 ")
    .replace(/\s+/g, " ")
    .trim();
}

const LABEL_WORDS = /\b(DRIVER|LICENSE|LICENCE|AUTO|CLASS|DOB|EXP|EXPIRES|ISS|ISSUED|SEX|HGT|HEIGHT|EYES|END|NONE|RESTR|DONOR|VETERAN|REAL|USA|IDENTIFICATION|CARD|NOT|FEDERAL|LIMITS|PURPOSES|STATE|MOTOR|VEHICLES|UNDER|UNTIL|COMMISSIONER|PERMIT|DLN?|ORGAN)\b/;

function nameLine(raw: string): string | null {
  const t = raw
    .toUpperCase()
    .replace(/^\s*(?:[12]\s*[.,:]?\s*|LN\s+|FN\s+)(?=[A-Z])/, "")
    .replace(/[^A-Z ,'.-]/g, "#")
    .trim();
  if (t.length < 2 || t.includes("#") || LABEL_WORDS.test(t) || !/[AEIOUY]/.test(t)) return null;
  return t.replace(/[.]/g, "").replace(/\s+/g, " ");
}

const cap = (s: string) => s.toLowerCase().replace(/(^|[\s'-])([a-z])/g, (_m, a, b) => a + b.toUpperCase());

/** The one or two lines printed directly above the street, lined up with it. */
function readName(lines: TextLine[], width: number): Pick<FrontReading, "firstName" | "middleName" | "lastName"> {
  const none = { firstName: null, middleName: null, lastName: null };
  const cityAt = lines.findIndex((l) => /[A-Z]{3,}.*\b[A-Z]{2}\s*,?\s*\d{5}/.test(respace(l.text).toUpperCase()));
  if (cityAt < 0) return none;
  const city = lines[cityAt];
  const column = lines
    .filter((l) => l.y + l.h / 2 < city.y + city.h / 2 && Math.abs(l.x - city.x) < width * 0.07)
    .sort((a, b) => b.y - a.y);
  const found: string[] = [];
  let passedStreet = false;
  for (const l of column) {
    const n = nameLine(l.text);
    if (!passedStreet || !n) {
      if (/\d/.test(l.text) && !passedStreet) { passedStreet = true; continue; }
      if (passedStreet && found.length) break;
      if (!passedStreet) continue;
      if (/\d/.test(l.text)) continue; // second address line or a number printed above it
      continue;
    }
    found.push(n);
    if (found.length === 2) break;
  }
  if (!found.length) return none;
  if (found.length === 1) {
    const [last, rest] = found[0].split(/,\s*/);
    if (!rest) return none;
    const [first, ...mid] = rest.split(/[\s,]+/).filter(Boolean);
    return { lastName: cap(last), firstName: first ? cap(first) : null, middleName: mid.length ? cap(mid.join(" ")) : null };
  }
  const last = found[1].replace(/,/g, "").trim();
  const [first, ...mid] = found[0].split(/[\s,]+/).filter(Boolean);
  return { lastName: cap(last), firstName: cap(first), middleName: mid.length ? cap(mid.join(" ")) : null };
}

function numberFor(state: string | null, text: string): string | null {
  const t = text.toUpperCase();
  const digits = (s: string) => s.replace(/[OQD]/g, "0").replace(/[IL|]/g, "1").replace(/S/g, "5").replace(/B/g, "8").replace(/[^0-9]/g, "");
  const lines = t.split("\n");
  const noDates = lines.filter((l) => !/\d{1,2}[/-]\d{1,2}[/-]\d{2,4}/.test(l));
  for (const l of state === "NJ" || !state ? lines : []) {
    const m = l.replace(/[\s.-]/g, "").match(/([A-Z])([0-9OILSB]{14})(?![0-9])/);
    if (m) return m[1] + digits(m[2]);
  }
  if (state === "NY") {
    for (const l of noDates) {
      const m = l.replace(/[\s.-]/g, "").match(/^[A-Z:|]{0,3}(\d{9})(?!\d)/);
      if (m) return m[1];
    }
  }
  if (state === "PA") {
    for (const l of noDates) {
      const m = l.match(/(?:DLN|4D)?[:\s.]*(\d{2}\s?\d{3}\s?\d{3})(?!\d)/);
      if (m) return m[1].replace(/\s/g, "");
    }
  }
  if (state === "FL" || state === "MD" || state === "MI") {
    for (const l of lines) {
      const m = l.replace(/[\s-]/g, "").match(/([A-Z])(\d{12})(?!\d)/);
      if (m) return m[1] + m[2];
    }
  }
  return null;
}

/** One reading of the card. */
export function parseCardLines(lines: TextLine[], cardWidth: number): FrontReading {
  const text = lines.map((l) => respace(l.text)).join("\n");
  const squashed = text.toUpperCase().replace(/ /g, "");
  const top = lines.filter((l) => l.y < cardWidth * 0.17).map((l) => l.text.toUpperCase().replace(/\s/g, "")).join("\n");
  const g = parseFrontLicenseTextRaw(text);
  const heading = STATES.find(([re]) => re.test(top))?.[1];
  const licenseState = heading ?? (/NEWJERSEY/.test(squashed) ? "NJ" : g.licenseState);
  const licenseNumber = numberFor(licenseState, text) ?? (licenseState === "NY" || licenseState === "NJ" ? null : g.licenseNumber);
  return { ...g, licenseState, licenseNumber, ...readName(lines, cardWidth) };
}

/** Lets several readings vote field by field. */
export function voteReadings(readings: FrontReading[]): FrontResult {
  const out = {} as FrontReading;
  const unsure: (keyof FrontReading)[] = [];
  const keys: (keyof FrontReading)[] = [
    "firstName", "middleName", "lastName", "licenseNumber", "licenseState", "dob", "expires", "addressLine", "city", "state", "zip",
  ];
  for (const k of keys) {
    const votes = new Map<string, { n: number; value: string }>();
    for (const r of readings) {
      const v = r[k];
      if (!v) continue;
      const id = v.toUpperCase().replace(/[^A-Z0-9]/g, "");
      const cur = votes.get(id);
      // Same letters: keep the version with its spaces and commas intact.
      if (cur) { cur.n++; if (v.length > cur.value.length) cur.value = v; } else votes.set(id, { n: 1, value: v });
    }
    if (k === "lastName" || k === "firstName") {
      // Artwork beside a name is sometimes read as extra letters; the clean reading gets those votes too.
      for (const [id, v] of votes) {
        if (id.length < 3) continue;
        for (const [other, o] of votes) if (other !== id && other.startsWith(id) && other.length - id.length <= 3) v.n += o.n * 0.9;
      }
    }
    const ranked = [...votes.values()].sort((a, b) => b.n - a.n);
    out[k] = ranked[0]?.value ?? null;
    if (ranked.length > 1 && ranked[0].n - ranked[1].n < 1) unsure.push(k);
  }
  const { guess, notes } = applyZipLookup(out);
  return { ...out, ...guess, notes, unsure };
}
