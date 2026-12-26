/**
 * Turns the text lines read from a flattened front of a license into fields. The card is read a few
 * times with different settings; each reading is parsed on its own and the readings vote, so one
 * misread character is outvoted. Results are suggestions for staff to confirm.
 */
import { applyZipLookup, parseFrontLicenseTextRaw, type FrontLicenseGuess } from "./front-ocr";
import { stateFromZip } from "./zip-lookup";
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
    .replace(/\b([A-Za-z]{2})\s?(\d{5})(\d{4})$/, "$1 $2-$3")
    .replace(/([A-Z]{3})(NJ|NY|PA|CT|FL|MD|DE)(?=\s?\d{5}(?:\b|-))/g, "$1 $2")
    .replace(/\b([A-Za-z]{2})(\d{5})(?=\b|-)/g, "$1 $2")
    .replace(/\.(?=[A-Z]{2})/g, ". ")
    .replace(/(\bAVE|\bST|\bRD|\bDR|\bBLVD|\bPL|\bLN)\s?A(?:RT|PI|RI|P1|PL)[.\s]*(?=\d)/g, "$1 APT ")
    .replace(/\b(AVE|ST|RD|DR|BLVD|PL|LN|CT)(?=(?:APT|UNIT|STE)\s?[A-Z0-9])/g, "$1 ")
    .replace(/([A-Za-z])#(?=\d)/g, "$1 #")
    .replace(/\b(APT|UNIT|STE)-(?=[A-Z0-9])/gi, "$1 ")
    .replace(/^((?:8|ADD|ADDR)\s*)?(\d{1,5})([A-Z]{3,})/, "$1$2 $3")
    .replace(/(DOB|EXP(?:IRES)?|ISS(?:UED)?)[:.]?(?=\d)/gi, "$1 ")
    .replace(/\s+/g, " ")
    .trim();
}

const LABEL_WORDS = /\b(DRIVER|LICENSE|LICENCE|AUTO|CLASS|DOB|EXP|EXPIRES|ISS|ISSUED|SEX|HGT|HEIGHT|EYES|END|NONE|RESTR|DONOR|VETERAN|REAL|USA|IDENTIFICATION|CARD|NOT|FEDERAL|LIMITS|PURPOSES|STATE|MOTOR|VEHICLES|UNDER|UNTIL|COMMISSIONER|PERMIT|DLN?|ORGAN)\b/;

const STREET = /^(?:8 )?\d{1,5}[A-Z]? [A-Z0-9 ]*\b(?:ST|AVE|RD|DR|BLVD|LN|CT|PL|WAY|TER|PKWY|CIR|DRIVE|STREET|AVENUE|ROAD)\b/;

function nameLine(raw: string): string | null {
  const t = raw
    .toUpperCase()
    .replace(/,?\s*\b(2ND|3RD|4TH)$/, (_m, n: string) => ` ${{ "2ND": "II", "3RD": "III", "4TH": "IV" }[n]}`)
    .replace(/^\s*(?:[12]\s*[.,:]?\s*|LN\s+|FN\s+)(?=[A-Z])/, "")
    .replace(/[^A-Z ,'.-]/g, "#")
    .trim();
  if (t.length < 2 || t.includes("#") || LABEL_WORDS.test(t) || !/[AEIOUY]/.test(t)) return null;
  return t.replace(/[.]/g, "").replace(/\s+/g, " ");
}

const cap = (s: string) =>
  s.toLowerCase().replace(/(^|[\s'-])([a-z])/g, (_m, a, b) => a + b.toUpperCase()).replace(/ (Ii|Iii|Iv)$/, (m) => m.toUpperCase());

/** The one or two lines printed directly above the street, lined up with it. */
function readName(lines: TextLine[], width: number): Pick<FrontReading, "firstName" | "middleName" | "lastName"> {
  const none = { firstName: null, middleName: null, lastName: null };
  const cityAt = lines.findIndex((l) => /[A-Z]{3,}.*\b[A-Z]{2}\s*,?\s*\d{5}/.test(respace(l.text).toUpperCase()));
  // With the city line in shadow, the street line above it marks the place just as well.
  const streetAt = cityAt >= 0 ? -1 : lines.findIndex((l) => STREET.test(respace(l.text).toUpperCase()));
  if (cityAt < 0 && streetAt < 0) return none;
  const city = lines[cityAt >= 0 ? cityAt : streetAt];
  const column = lines
    .filter((l) => l.y + l.h / 2 < city.y + city.h / 2 && Math.abs(l.x - city.x) < width * 0.07)
    .sort((a, b) => b.y - a.y);
  const found: string[] = [];
  let passedStreet = cityAt < 0, below = city, numbered = false;
  for (const l of column) {
    // The name sits right on top of the address; anything farther up is other print.
    if (l.h && below.y - l.y > Math.max(l.h, below.h) * 3) break;
    below = l;
    const n = nameLine(l.text);
    if (!passedStreet || !n) {
      if (/\d/.test(l.text) && !passedStreet) { passedStreet = true; continue; }
      if (passedStreet && found.length) break;
      if (!passedStreet) continue;
      if (/\d/.test(l.text)) continue; // second address line or a number printed above it
      continue;
    }
    // Cards that number their fields print "1 LAST" above "2 FIRST"; the 1 can read as an I.
    if (!found.length) numbered = /^\s*2\s*[A-Z]/i.test(l.text);
    found.push(found.length && numbered ? n.replace(/^[I|L]\s*(?=[BCDFGHJKLMNPQRSTVWXZ])/, "") : n);
    if (found.length === 2) break;
  }
  if (!found.length) return none;
  if (found.length === 1) {
    const [last, rest] = found[0].split(/,\s*/);
    if (!rest) return none;
    const [first, ...mid] = rest.split(/[\s,]+/).filter(Boolean);
    return { lastName: cap(last), firstName: first ? cap(first) : null, middleName: mid.length ? cap(mid.join(" ")) : null };
  }
  const suffix = found[0].match(/ (II|III|IV|JR|SR)$/)?.[0] ?? "";
  const last = found[1].replace(/,/g, "").trim() + suffix;
  const [first, ...mid] = found[0].slice(0, found[0].length - suffix.length).split(/[\s,]+/).filter(Boolean);
  return { lastName: cap(last), firstName: cap(first), middleName: mid.length ? cap(mid.join(" ")) : null };
}

function numberFor(state: string | null, text: string): string | null {
  const t = text.toUpperCase();
  const digits = (s: string) => s.replace(/[OQD]/g, "0").replace(/[IL|]/g, "1").replace(/S/g, "5").replace(/B/g, "8").replace(/[^0-9]/g, "");
  const lines = t.split("\n");
  const noDates = lines.filter((l) => !/\d{1,2}[/-]\d{1,2}[/-]\d{2,4}/.test(l));
  for (const l of state === "NJ" || !state ? lines : []) {
    const m = l.replace(/[\s.-]/g, "").match(/([A-Z]|(?<![A-Z0-9])[01])([0-9OILSB]{14})(?![0-9])/);
    if (m) return m[1].replace("1", "I").replace("0", "O") + digits(m[2]);
  }
  if (state === "NY" || state === "CT") {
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
  const licenseNumber = numberFor(licenseState, text) ?? (["NY", "NJ", "CT"].includes(licenseState ?? "") ? null : g.licenseNumber);
  return { ...g, licenseState, licenseNumber, ...readName(lines, cardWidth) };
}

const plain = (v: string) => v.toUpperCase().replace(/[^A-Z0-9]/g, "");

/** New Jersey builds the birth month and year into the number: month (plus 50 on some), year, eye colour. */
export function njNumberFits(number: string, dob: string): boolean {
  const m = number.match(/^[A-Z]\d{9}(\d{2})(\d{2})\d$/);
  if (!m) return false;
  return Number(m[1]) % 50 === Number(dob.slice(5, 7)) && m[2] === dob.slice(2, 4);
}

/** These states end a license on the holder's birthday. */
const BIRTHDAY_STATES = ["NJ", "NY", "CT", "FL"];

function distance(a: string, b: string): number {
  let row = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const next = [i];
    for (let j = 1; j <= b.length; j++) next[j] = Math.min(row[j] + 1, next[j - 1] + 1, row[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    row = next;
  }
  return row[b.length];
}

interface Vote { n: number; value: string }

function countVotes(values: (string | null)[]): Map<string, Vote> {
  const votes = new Map<string, Vote>();
  for (const v of values) {
    if (!v) continue;
    const cur = votes.get(plain(v));
    // Same letters: keep the version with its spaces and commas intact.
    if (cur) { cur.n++; if (v.length > cur.value.length) cur.value = v; } else votes.set(plain(v), { n: 1, value: v });
  }
  return votes;
}

/** Lets several readings vote field by field. */
export function voteReadings(readings: FrontReading[]): FrontResult {
  const out = {} as FrontReading;
  const unsure: (keyof FrontReading)[] = [];
  const settle = (k: keyof FrontReading, votes: Map<string, Vote>, bonus?: (value: string) => boolean) => {
    if (bonus) for (const v of votes.values()) if (bonus(v.value)) v.n += readings.length;
    const ranked = [...votes.values()].sort((a, b) => b.n - a.n);
    if (ranked.length > 1 && ranked[0].n - ranked[1].n < 1) unsure.push(k);
    return ranked[0] ?? null;
  };
  // Artwork beside a name is sometimes read as extra letters; the clean reading gets those votes too.
  const lendVotes = (votes: Map<string, Vote>) => {
    for (const [id, v] of votes) {
      if (id.length < 3) continue;
      for (const [other, o] of votes) if (other !== id && other.startsWith(id) && other.length - id.length <= 3) v.n += o.n * 0.9;
    }
    return votes;
  };

  out.lastName = settle("lastName", lendVotes(countVotes(readings.map((r) => r.lastName))))?.value ?? null;
  // First and middle vote as one line, so "Mary Ann" and "Maryann" in different readings do not become both.
  const given = settle("firstName", lendVotes(countVotes(readings.map((r) => [r.firstName, r.middleName].filter(Boolean).join(" ")))));
  const [first, ...middle] = given?.value.split(" ") ?? [];
  out.firstName = first || null;
  out.middleName = middle.join(" ") || null;

  const dobs = countVotes(readings.map((r) => r.dob));
  const numbers = countVotes(readings.map((r) => r.licenseNumber));
  out.licenseState = settle("licenseState", countVotes(readings.map((r) => r.licenseState)))?.value ?? null;
  const nj = out.licenseState === "NJ";
  out.dob = settle("dob", dobs, nj ? (d) => [...numbers.values()].some((n) => njNumberFits(n.value, d)) : undefined)?.value ?? null;
  const dob = out.dob;
  out.licenseNumber = settle("licenseNumber", numbers, nj && dob ? (n) => njNumberFits(n, dob) : undefined)?.value ?? null;
  const birthday = dob && BIRTHDAY_STATES.includes(out.licenseState ?? "") ? dob.slice(5) : null;
  out.expires = settle("expires", countVotes(readings.map((r) => r.expires)), birthday ? (e) => e.slice(5) === birthday : undefined)?.value ?? null;
  const cityVotes = countVotes(readings.map((r) => r.city));
  const city = settle("city", cityVotes);
  out.city = city?.value ?? null;
  out.addressLine = settle("addressLine", countVotes(readings.map((r) => r.addressLine)))?.value ?? null;
  out.state = settle("state", countVotes(readings.map((r) => r.state)))?.value ?? null;
  out.zip = settle("zip", countVotes(readings.map((r) => r.zip)), (z) => stateFromZip(z) === out.state)?.value ?? null;

  const doubt = (k: keyof FrontReading) => { if (!unsure.includes(k)) unsure.push(k); };
  if (nj && out.licenseNumber && dob && !njNumberFits(out.licenseNumber, dob)) { doubt("licenseNumber"); doubt("dob"); }
  if (birthday && out.expires && out.expires.slice(5) !== birthday) doubt("expires");

  // The card names its own state twice, so a ZIP from elsewhere is the misread part.
  if (out.zip && out.state && out.state === out.licenseState && stateFromZip(out.zip) !== out.state) {
    doubt("zip");
    return { ...out, notes: [`ZIP ${out.zip} is not in ${out.state}. Check it against the photo.`], unsure };
  }

  const { guess, notes } = applyZipLookup(out);
  // One ZIP can cover several towns. Correct a misspelling, but keep a different town that was clearly read.
  const read = plain(out.city ?? ""), known = plain(guess.city ?? "");
  if (city && city.n >= 2 && read.length > 3 && distance(read, known) > Math.max(read.length, known.length) / 2) guess.city = out.city;
  return { ...out, ...guess, notes: notes.filter((n) => guess.city !== out.city || !n.startsWith("City ")), unsure };
}
