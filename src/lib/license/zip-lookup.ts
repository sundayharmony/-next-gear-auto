/**
 * ZIP code helpers. A ZIP is printed in digits, which OCR reads far more reliably than city and
 * state names, so the ZIP is used to correct them. State comes from the ZIP's first three digits
 * (USPS sectional centers); city comes from a table of the New Jersey area ZIPs customers use most.
 * Unknown ZIPs leave the city as read.
 */
const RANGES: [number, number, string][] = [
  [10, 27, "MA"], [28, 29, "RI"], [30, 38, "NH"], [39, 49, "ME"], [50, 59, "VT"], [60, 69, "CT"],
  [70, 89, "NJ"], [100, 149, "NY"], [150, 196, "PA"], [197, 199, "DE"], [200, 205, "DC"],
  [206, 219, "MD"], [220, 246, "VA"], [247, 268, "WV"], [270, 289, "NC"], [290, 299, "SC"],
  [300, 319, "GA"], [320, 349, "FL"], [350, 369, "AL"], [370, 385, "TN"], [386, 397, "MS"],
  [398, 399, "GA"], [400, 427, "KY"], [430, 458, "OH"], [460, 479, "IN"], [480, 499, "MI"],
  [500, 528, "IA"], [530, 549, "WI"], [550, 567, "MN"], [570, 577, "SD"], [580, 588, "ND"],
  [590, 599, "MT"], [600, 629, "IL"], [630, 658, "MO"], [660, 679, "KS"], [680, 693, "NE"],
  [700, 714, "LA"], [716, 729, "AR"], [730, 749, "OK"], [750, 799, "TX"], [800, 816, "CO"],
  [820, 831, "WY"], [832, 838, "ID"], [840, 847, "UT"], [850, 865, "AZ"], [870, 884, "NM"],
  [889, 898, "NV"], [900, 961, "CA"], [967, 968, "HI"], [970, 979, "OR"], [980, 994, "WA"],
  [995, 999, "AK"],
];

export function stateFromZip(zip: string): string | null {
  if (!/^\d{5}$/.test(zip)) return null;
  const n = Number(zip.slice(0, 3));
  return RANGES.find(([a, b]) => n >= a && n <= b)?.[2] ?? null;
}

const NJ_CITIES: Record<string, string[]> = {
  "Jersey City": ["07302", "07303", "07304", "07305", "07306", "07307", "07308", "07310", "07311", "07097"],
  Hoboken: ["07030"],
  "Union City": ["07087"],
  "West New York": ["07093"],
  "North Bergen": ["07047"],
  Weehawken: ["07086"],
  Secaucus: ["07094", "07096"],
  Bayonne: ["07002"],
  Kearny: ["07032"],
  Harrison: ["07029"],
  Newark: ["07101", "07102", "07103", "07104", "07105", "07106", "07107", "07108", "07112", "07114"],
  Irvington: ["07111"],
  "East Orange": ["07017", "07018", "07019"],
  Orange: ["07050", "07051"],
  "West Orange": ["07052"],
  Bloomfield: ["07003"],
  Montclair: ["07042", "07043", "07044"],
  Nutley: ["07110"],
  Belleville: ["07109"],
  Clifton: ["07011", "07012", "07013", "07015"],
  Passaic: ["07055"],
  Paterson: ["07501", "07502", "07503", "07504", "07505", "07508", "07513", "07514", "07522", "07524"],
  "Fort Lee": ["07024"],
  Hackensack: ["07601", "07602"],
  Elizabeth: ["07201", "07202", "07206", "07207", "07208"],
  Linden: ["07036"],
  Rahway: ["07065"],
  Roselle: ["07203"],
  Union: ["07083"],
  Plainfield: ["07060", "07062", "07063"],
  "Perth Amboy": ["08861"],
  "New Brunswick": ["08901", "08903"],
  "North Brunswick": ["08902"],
  "Highland Park": ["08904"],
  Edison: ["08817", "08820", "08837"],
  Trenton: ["08608", "08609", "08610", "08611", "08618", "08619", "08620", "08629", "08638"],
  Camden: ["08101", "08102", "08103", "08104", "08105"],
  "Atlantic City": ["08401", "08404"],
  Galloway: ["08205"],
  Lakewood: ["08701"],
  "Toms River": ["08753", "08755", "08757"],
};

const CITY_BY_ZIP = new Map<string, string>();
for (const [city, zips] of Object.entries(NJ_CITIES)) for (const z of zips) CITY_BY_ZIP.set(z, city);

export function cityFromZip(zip: string): string | null {
  return CITY_BY_ZIP.get(zip) ?? null;
}

export interface AddressParts { city: string | null; state: string | null; zip: string | null }

/** Fixes state and city from the ZIP. Returns the corrected parts plus plain-language notes. */
export function correctWithZip<T extends AddressParts>(parts: T): { parts: T; notes: string[] } {
  const notes: string[] = [];
  const out = { ...parts };
  if (!out.zip) return { parts: out, notes };
  const st = stateFromZip(out.zip);
  if (st) {
    if (!out.state) { out.state = st; notes.push(`State ${st} filled in from ZIP ${out.zip}`); }
    else if (out.state !== st) { notes.push(`State changed from ${out.state} to ${st} to match ZIP ${out.zip}`); out.state = st; }
  }
  const city = cityFromZip(out.zip);
  if (city && out.state === "NJ") {
    if (!out.city) notes.push(`City ${city} filled in from ZIP ${out.zip}`);
    else if (out.city.toLowerCase() !== city.toLowerCase()) notes.push(`City changed from ${out.city} to ${city} to match ZIP ${out.zip}`);
    out.city = city;
  }
  return { parts: out, notes };
}
