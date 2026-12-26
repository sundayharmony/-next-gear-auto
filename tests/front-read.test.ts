import { test } from "node:test";
import assert from "node:assert/strict";
import { njNumberFits, parseCardLines, respace, voteReadings } from "../src/lib/license/front-read";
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

const NJ = (over: Partial<ReturnType<typeof parseCardLines>> = {}) => ({
  firstName: "Jane", middleName: "Quinn", lastName: "Sample", licenseNumber: "S12345678904952", licenseState: "NJ",
  dob: "1995-04-12", expires: "2028-04-12", addressLine: "12 Main St", city: "Edison", state: "NJ", zip: "08817", ...over,
});

test("numbered fields: the 1 before a last name can read as an I, and 2ND belongs to the last name", () => {
  const r = parseCardLines(lines([["Connecticut", 100], ["012345678", 520], ["ISAMPLE", 520], ["2JOHN QUINN,2ND", 520], ["8 100 MAIN RD", 520], ["NEW HAVEN,CT 06511-1234", 525]]), 1600);
  assert.deepEqual([r.lastName, r.firstName, r.middleName, r.licenseNumber, r.licenseState], ["Sample II", "John", "Quinn", "012345678", "CT"]);
});

test("print far above the address is not taken for a name", () => {
  const far = lines([["Connecticut", 520], ["Mark", 520], ["100 MAIN RD", 520], ["NEW HAVEN,CT 06511", 520]]).map((l, i) => (i < 2 ? { ...l, y: l.y - 400 } : l));
  assert.equal(parseCardLines(far, 1600).lastName, null);
});

test("run-together ZIP+4, unit and I-for-1 number still read", () => {
  const r = parseCardLines(lines([["NEWJERSEY", 300], ["11234 56789 04952", 520], ["INGRAM", 520], ["JANE", 520], ["55 SOUTH AVE E APT 217", 520], ["EDIS0N,NJ088172515", 520]]), 1600);
  assert.deepEqual([r.licenseNumber, r.addressLine, r.city, r.zip], ["I12345678904952", "55 South Ave E Apt 217", "Edison", "08817"]);
  assert.equal(respace("335 RANDOLPH AVE.APT6"), "335 RANDOLPH AVE. APT6");
  assert.equal(respace("101 FULTON AVEAPT 1R"), "101 FULTON AVE APT 1R");
  assert.equal(respace("101 FULTON AVEART 1R"), "101 FULTON AVE APT 1R");
  assert.equal(respace("26 ANDREW ST ARI1L"), "26 ANDREW ST APT 1L");
});

test("a given name read with and without its space is counted once", () => {
  const v = voteReadings([NJ({ firstName: "Janequinn", middleName: null }), NJ({ firstName: "Janequinn", middleName: null }), NJ()]);
  assert.deepEqual([v.firstName, v.middleName, v.unsure], ["Jane", "Quinn", []]);
});

test("New Jersey numbers carry the birth month and year", () => {
  assert.equal(njNumberFits("S12345678904952", "1995-04-12"), true);
  assert.equal(njNumberFits("S12345678954952", "1995-04-12"), true);
  assert.equal(njNumberFits("S12345678904952", "1996-04-12"), false);
  // One reading in three has the right year; the number settles it.
  const v = voteReadings([NJ({ dob: "1996-04-12" }), NJ({ dob: "1996-04-12" }), NJ()]);
  assert.equal(v.dob, "1995-04-12");
  // Every reading disagrees with the number: staff look.
  const odd = voteReadings([NJ({ dob: "1996-04-12" }), NJ({ dob: "1996-04-12" })]);
  assert.ok(odd.unsure.includes("dob") && odd.unsure.includes("licenseNumber"));
});

test("the issue date is not taken for the expiration", () => {
  assert.equal(voteReadings([NJ({ expires: "2024-11-19" }), NJ({ expires: "2024-11-19" }), NJ()]).expires, "2028-04-12");
  assert.ok(voteReadings([NJ({ expires: "2024-11-19" })]).unsure.includes("expires"));
});

test("a ZIP shared by two towns keeps the printed town; a misspelling is corrected", () => {
  assert.equal(voteReadings([NJ({ city: "Guttenberg", zip: "07093" }), NJ({ city: "Guttenberg", zip: "07093" })]).city, "Guttenberg");
  assert.equal(voteReadings([NJ({ city: "Ediscn" }), NJ({ city: "Ediscn" })]).city, "Edison");
  assert.equal(voteReadings([NJ({ city: "No Brunswick", zip: "08902" }), NJ({ city: "No Brunswick", zip: "08902" })]).city, "North Brunswick");
});

test("a ZIP from another state is flagged instead of moving the address", () => {
  const v = voteReadings([NJ({ city: "Galloway", zip: "06205" }), NJ({ city: "Galloway", zip: "06205" })]);
  assert.deepEqual([v.city, v.state, v.unsure], ["Galloway", "NJ", ["zip"]]);
});

test("the name is still found when the city line is in shadow", () => {
  const r = parseCardLines(lines([["NEWJERSEY", 300], ["RESTR NONE", 520], ["SAMPLE", 520], ["JANE QUINN", 520], ["12 MAIN ST", 520], ["JERSEY CITY 1Q", 520]]), 1600);
  assert.deepEqual([r.lastName, r.firstName, r.middleName], ["Sample", "Jane", "Quinn"]);
  assert.equal(respace("JERSEY CITYNJ07304"), "JERSEY CITY NJ 07304");
});
