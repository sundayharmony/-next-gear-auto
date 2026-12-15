import { findCourtByCode } from "./court-codes";

/**
 * Where to mail a court packet, per municipal court. Only addresses confirmed from the court's own
 * notices and/or the city's official website are listed; any other court gets null and the packet
 * says to use the address on the notice instead. Add rows here as new courts are confirmed.
 */
export interface CourtMailing {
  court: string;
  lines: string[];
  source: string;
  verified: string;
}

const ROWS: { names: string[]; mailing: CourtMailing }[] = [
  {
    names: ["Jersey City"],
    mailing: {
      court: "Jersey City Municipal Court",
      lines: ["Lewis S. McRae Justice Complex", "365 Summit Avenue", "Jersey City, NJ 07306"],
      source: "Court notices (0906); jerseycitynj.gov/municipalcourt (plea by mail address)",
      verified: "2026-12-15",
    },
  },
  {
    names: ["Bayonne", "Bayonne City"],
    mailing: {
      court: "Bayonne City Municipal Court",
      lines: ["Municipal Building", "630 Avenue C", "Bayonne, NJ 07002"],
      source: "Court notice (0901); bayonnenj.org",
      verified: "2026-12-15",
    },
  },
  {
    names: ["Newark"],
    mailing: {
      court: "Newark Municipal Court",
      lines: ["31 Green Street", "Newark, NJ 07102"],
      source: "Court notice (0714); newarknj.gov/departments/municipalcourt",
      verified: "2026-12-15",
    },
  },
  {
    names: ["East Orange"],
    mailing: {
      court: "East Orange Municipal Court",
      lines: ["221 Freeway Drive East", "East Orange, NJ 07018"],
      source: "Court notice (East Orange letterhead, mail-to address)",
      verified: "2026-12-15",
    },
  },
  {
    names: ["Orange", "Orange City", "City of Orange", "City of Orange Township", "Orange Township"],
    mailing: {
      court: "Orange City Municipal Court",
      lines: ["29 Park Street", "Orange, NJ 07050"],
      source: "Court notice (0717, mail-to address)",
      verified: "2026-12-15",
    },
  },
];

const norm = (s: string) =>
  s.toLowerCase().replace(/,?\s*(nj|new jersey)\s*$/, "").replace(/\bmunicipal court\b/, "").replace(/[^a-z0-9]/g, "");
const BY_NAME = new Map<string, CourtMailing>(ROWS.flatMap((r) => r.names.map((n) => [norm(n), r.mailing] as const)));

/**
 * The court's mailing address for a ticket. The notice letterhead (ticket municipality) wins; the
 * court-code table is only a fallback because it is known to be wrong for some codes (0706).
 */
export function courtMailingFor(municipality: string | null | undefined, courtId?: string | null): CourtMailing | null {
  const byName = municipality ? BY_NAME.get(norm(municipality)) : undefined;
  if (byName) return byName;
  if (String(municipality || "").trim()) return null;
  const code = findCourtByCode(courtId);
  return code ? BY_NAME.get(norm(code.municipality)) ?? null : null;
}

export const CHECK_NOTICE_FOR_ADDRESS = "Mail to the court that issued the ticket: use the mailing address printed on the court notice.";
