import { test } from "node:test";
import assert from "node:assert/strict";
import { parseCardLines, respace, voteReadings } from "../src/lib/license/front-read";
import type { TextLine } from "../src/lib/license/text-reader";

const lines = (rows: [string, number][]): TextLine[] => rows.map(([text, x], i) => ({ text, x, y: 30 + i * 60, w: 400, h: 40, score: 0.95 }));

const NY = lines([["NEWYORK STATE", 340], ["DRIVERLICENSE", 440], ["D123456789", 540], ["SAMPLE", 541], ["JANE,QUINN", 542], ["12SNT LWC AV AT3", 542], ["BRONX,NY10472", 548], ["DOB04/04/1995", 543], ["Issued03/20/2024", 541], ["ExpHes04/04/2032", 545], ["ENONE", 546]]);

test("reads a New York front, spaces missing and all", () => {
  const r = parseCardLines(NY, 1600);
  assert.deepEqual(
    [r.lastName, r.firstName, r.middleName, r.licenseNumber, r.licenseState, r.dob, r.expires, r.city, r.state, r.zip],
    ["Sample", "Jane", "Quinn", "123456789", "NY", "1995-04-04", "2032-04-04", "Bronx", "NY", "10472"],
  );
  assert.equal(r.addressLine, "12 Snt Lwc Av AT3");
});

test("reads a New Jersey front with numbered name lines", () => {
  const r = parseCardLines(lines([["NEW JERSEY", 300], ["AUTO DRIVER LICENSE", 600], ["DL S1234 56789 01234", 520], ["DOB 04-15-1990", 520], ["EXP 04-15-2028", 520], ["1SAMPLE", 520], ["2 JANE Q", 520], ["8 123 MAIN ST", 520], ["JERSEY CITY,NJ 07302", 525]]), 1600);
  assert.deepEqual([r.lastName, r.firstName, r.middleName, r.licenseNumber, r.licenseState], ["Sample", "Jane", "Q", "S12345678901234", "NJ"]);
  assert.deepEqual([r.dob, r.expires, r.addressLine, r.city, r.zip], ["1990-04-15", "2028-04-15", "123 Main St", "Jersey City", "07302"]);
});

test("readings outvote a slip and flag a tie", () => {
  const good = parseCardLines(NY, 1600);
  const v = voteReadings([{ ...good, lastName: "Sampleou" }, good, { ...good, dob: "1995-04-01" }, good]);
  assert.equal(v.lastName, "Sample");
  assert.equal(v.dob, "1995-04-04");
  assert.deepEqual(v.unsure, []);
  assert.deepEqual(voteReadings([good, { ...good, licenseNumber: "123456780" }]).unsure, ["licenseNumber"]);
});

test("spaces are restored without touching good text", () => {
  assert.equal(respace("BRONX,NY10472"), "BRONX, NY 10472");
  assert.equal(respace("123 MAIN ST"), "123 MAIN ST");
  assert.equal(respace("DOB04/04/2005"), "DOB 04/04/2005");
});
