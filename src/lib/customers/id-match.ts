/**
 * Decides which client an ID belongs to. License number first, then name with date of birth, then
 * name alone. A different date of birth always rules a client out, so two people who share a name
 * are never mixed up.
 */
export interface MatchClient {
  id: string;
  name: string | null;
  email?: string | null;
  phone?: string | null;
  dob: string | null;
  licenseNumber: string | null;
  licenseState: string | null;
  nameOnLicense?: string | null;
}
export interface ScannedId {
  firstName: string | null;
  lastName: string | null;
  dob: string | null;
  licenseNumber: string | null;
  licenseState: string | null;
}
export type MatchStrength = "exact" | "likely" | "possible";
export interface ClientMatch { client: MatchClient; strength: MatchStrength; reason: string }

export const plainNumber = (v: string | null | undefined) => (v ?? "").toUpperCase().replace(/[^A-Z0-9]/g, "");
const words = (v: string | null | undefined) =>
  (v ?? "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/['’.]/g, "").replace(/[^a-z]+/g, " ").trim().split(" ")
    .filter((w) => w && !["jr", "sr", "ii", "iii", "iv"].includes(w));

/** Letters that differ between two words, stopping past 2. */
function editGap(a: string, b: string): number {
  if (Math.abs(a.length - b.length) > 2) return 3;
  let prev = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const row = [i];
    for (let j = 1; j <= b.length; j++) row[j] = Math.min(prev[j] + 1, row[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    prev = row;
  }
  return prev[b.length];
}
const sameWord = (a: string, b: string) => a === b || (Math.min(a.length, b.length) >= 5 && editGap(a, b) <= 1);

/** "full": first and last name both match. "last": last name only. */
export function nameFit(scan: Pick<ScannedId, "firstName" | "lastName">, name: string | null | undefined): "full" | "last" | null {
  const have = words(name), first = words(scan.firstName), last = words(scan.lastName);
  if (!have.length || !last.length) return null;
  const has = (w: string) => have.some((h) => sameWord(h, w));
  const joined = have.join("");
  const lastOk = last.every(has) || joined.endsWith(last.join("")) || (last.length > 1 && last.some((w) => w.length > 3 && have[have.length - 1] === w));
  if (!lastOk) return null;
  return first.length && has(first[0]) ? "full" : "last";
}

export function matchClients(scan: ScannedId, clients: MatchClient[]): ClientMatch[] {
  const number = plainNumber(scan.licenseNumber);
  const out: ClientMatch[] = [];
  for (const client of clients) {
    const theirs = plainNumber(client.licenseNumber);
    const statesDiffer = Boolean(scan.licenseState && client.licenseState && scan.licenseState.toUpperCase() !== client.licenseState.toUpperCase());
    const fit = nameFit(scan, client.name) ?? nameFit(scan, client.nameOnLicense);
    const sameDob = Boolean(scan.dob && client.dob && scan.dob === client.dob.slice(0, 10));
    const otherDob = Boolean(scan.dob && client.dob && !sameDob);
    if (number.length >= 6 && theirs === number && !statesDiffer) {
      // Same number with neither the name nor the birthday agreeing means one of them was mistyped.
      out.push(fit || sameDob
        ? { client, strength: "exact", reason: "Same license number" }
        : { client, strength: "possible", reason: "Same license number, but the name is different" });
    } else if (fit === "full" && sameDob) {
      out.push({ client, strength: "exact", reason: "Same name and date of birth" });
    } else if (fit === "full" && !otherDob) {
      out.push({ client, strength: "likely", reason: "Same name; no date of birth on file to compare" });
    } else if (sameDob && fit === "last") {
      out.push({ client, strength: "possible", reason: "Same last name and date of birth" });
    } else if (fit === "full" && otherDob) {
      out.push({ client, strength: "possible", reason: "Same name, but a different date of birth" });
    }
  }
  const rank = { exact: 0, likely: 1, possible: 2 };
  return out.sort((a, b) => rank[a.strength] - rank[b.strength]);
}

/** The client to update without asking staff to choose, or null when it is unclear or nobody fits. */
export function pickMatch(matches: ClientMatch[]): ClientMatch | null {
  for (const strength of ["exact", "likely"] as const) {
    const group = matches.filter((m) => m.strength === strength);
    if (group.length === 1) return group[0];
    if (group.length > 1) return null;
  }
  return null;
}
