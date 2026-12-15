/**
 * Field accuracy of the free ticket reader on the real scan fixtures.
 * Run: npx tsx scripts/ticket-ocr-accuracy.ts
 */
import { readFileSync } from "node:fs";
import { parseNoticeText } from "../src/lib/tickets/notice-ocr";
import { groupNoticePages } from "../src/lib/tickets/notice-import";
import { findVehicleByPlate } from "../src/lib/tickets/trip-match";

/** Plates seen on these notices, standing in for the fleet list the matcher checks against. */
const FLEET = ["XSLC10", "S83WGU", "U14YGN", "T26WNV", "E78UFL"].map((plate, i) => ({ id: `v${i}`, name: plate, plate }));

const dir = "tests/fixtures/ticket-ocr";
const expected = JSON.parse(readFileSync(`${dir}/expected.json`, "utf8")).pages as Record<string, {
  noticeDate?: string; courtDate?: string; respondBy?: string; rows: [string, string, string, string, string, number | null, boolean][];
}>;

export function accuracy() {
  const tally: Record<string, [number, number]> = {};
  const misses: string[] = [];
  const hit = (field: string, ok: boolean, detail: string) => {
    tally[field] ??= [0, 0];
    tally[field][1]++;
    if (ok) tally[field][0]++; else misses.push(`${field}: ${detail}`);
  };
  const pages = [];
  for (const [p, exp] of Object.entries(expected)) {
    const got = parseNoticeText(readFileSync(`${dir}/p${p.padStart(2, "0")}.txt`, "utf8"), Number(p));
    pages.push(got);
    for (const f of ["noticeDate", "courtDate", "respondBy"] as const) {
      if (exp[f]) hit(f, got[f] === exp[f], `p${p} got "${got[f]}" want ${exp[f]}`);
    }
    for (const [court, prefix, num, date, plate, amount, crossed] of exp.rows) {
      const t = got.tickets.find((x) => x.ticketNumber === num && x.prefix === prefix);
      if (crossed) {
        hit("crossed-out row kept out or flagged", !t || t.crossedOut, `p${p} ${prefix}-${num}`);
        continue;
      }
      hit("ticket found (court+prefix+number)", Boolean(t && t.courtId === court), `p${p} ${court}-${prefix}-${num}`);
      if (!t) continue;
      hit("violation date", t.violationDate === date, `p${p} ${num} got "${t.violationDate}" want ${date}`);
      if (plate) {
        hit("plate as read", t.plate === plate, `p${p} ${num} got "${t.plate}" want ${plate}`);
        const car = findVehicleByPlate(t.plate, FLEET)?.vehicle.plate ?? "";
        hit("plate after matching to fleet", car === plate, `p${p} ${num} read "${t.plate}" -> "${car}" want ${plate}`);
      }
      if (amount != null) hit("amount", t.amountDue === amount, `p${p} ${num} got ${t.amountDue} want ${amount}`);
    }
    const wanted = new Set(exp.rows.map((r) => r[2]));
    for (const t of got.tickets) if (!wanted.has(t.ticketNumber)) hit("no made-up tickets", false, `p${p} extra ${t.prefix}-${t.ticketNumber}`);
  }
  const unique = groupNoticePages(pages).tickets;
  return { tally, misses, unique };
}

if (process.argv[1]?.endsWith("ticket-ocr-accuracy.ts")) {
  const { tally, misses, unique } = accuracy();
  for (const [f, [ok, n]] of Object.entries(tally)) console.log(`${f.padEnd(40)} ${ok}/${n}  ${Math.round((100 * ok) / n)}%`);
  console.log(`unique tickets: ${unique.length}`);
  if (misses.length) console.log("\nMisses:\n" + misses.join("\n"));
}
