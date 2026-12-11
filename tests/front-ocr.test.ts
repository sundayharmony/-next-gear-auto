import { test } from "node:test";
import assert from "node:assert/strict";
import { applyZipLookup, parseFrontLicenseTextRaw, parseFrontLicenseText, mergeGuesses, nameAppearsInText, sanityWarnings } from "../src/lib/license/front-ocr";

test("parses a New Jersey style front", () => {
  const g = parseFrontLicenseText(`NEW JERSEY
DRIVER LICENSE
D1234 56789 01234
JANE Q SAMPLE
123 MAIN ST
JERSEY CITY, NJ 07302
DOB 04/15/1990
EXP 04/15/2028`);
  assert.equal(g.licenseNumber, "D12345678901234");
  assert.equal(g.licenseState, "NJ");
  assert.equal(g.dob, "1990-04-15");
  assert.equal(g.expires, "2028-04-15");
  assert.equal(g.addressLine, "123 Main St");
  assert.equal(g.city, "Jersey City");
  assert.equal(g.state, "NJ");
  assert.equal(g.zip, "07302");
});

test("falls back to earliest/latest date and returns nulls on junk", () => {
  const g = parseFrontLicenseText("ISS 01/02/2022 stuff 03/04/1985 more 03/04/2030");
  assert.equal(g.dob, "1985-03-04");
  assert.equal(g.expires, "2030-03-04");
  const none = parseFrontLicenseText("hello world");
  assert.equal(none.licenseNumber, null);
  assert.equal(none.dob, null);
});

test("merge, name match and sanity checks", () => {
  const a = parseFrontLicenseText("DOB 04/15/1990");
  const b = parseFrontLicenseText("D1234 56789 01234");
  const m = mergeGuesses([a, b]);
  assert.equal(m.dob, "1990-04-15");
  assert.equal(m.licenseNumber, "D12345678901234");
  assert.equal(nameAppearsInText("Jane Sample Jr", "JANE Q SAMPLE"), true);
  assert.equal(nameAppearsInText("Bob Marley", "JANE Q SAMPLE"), false);
  assert.deepEqual(sanityWarnings({ dob: "1990-04-15", expires: "2099-01-01", licenseNumber: "D12345678901234" }), []);
  assert.equal(sanityWarnings({ dob: "2015-01-01", expires: "2020-01-01", licenseNumber: "A1" }).length, 3);
});

test("addresses survive common OCR variations", () => {
  const cases: [string, string, string, string, string][] = [
    ["123 MAIN ST\nJERSEY CITY NJ 07302", "123 Main St", "Jersey City", "NJ", "07302"],
    ["ADDRESS 45 PALISADE AVE APT 4B\nNORTH BERGEN, NJ O7047", "45 Palisade Ave Apt 4B", "North Bergen", "NJ", "07047"],
    ["JANE SAMPLE\n9 OAK ROAD\nAPT 2\nNEWARK NJ 07102-1234", "9 Oak Road Apt 2", "Newark", "NJ", "07102"],
    ["77 BERGEN AVENUE JERSEY CITY NJ 07305", "77 Bergen Avenue", "Jersey City", "NJ", "07305"],
    ["1200 RIVER RD    NJ    x\nHOBOKEN   NJ   07030", "1200 River Rd", "Hoboken", "NJ", "07030"],
  ];
  for (const [text, line, city, state, zip] of cases) {
    const g = parseFrontLicenseText(text);
    assert.equal(g.addressLine, line, text);
    assert.equal(g.city, city, text);
    assert.equal(g.state, state, text);
    assert.equal(g.zip, zip, text);
  }
});

test("OCR letter/digit confusions and the '8' address label", () => {
  const g = parseFrontLicenseText("D1234 567B9 01234\nDOB O4/l5/I99O\nEXP 04-15-2O28\n8 123 MAIN ST\nJERSEY CITY NJ 07302");
  assert.equal(g.dob, "1990-04-15");
  assert.equal(g.expires, "2028-04-15");
  assert.equal(g.addressLine, "123 Main St");
  const g2 = parseFrontLicenseText("D1234 56789 O1234\n8 MAIN ST\nJERSEY CITY NJ 07302");
  assert.equal(g2.licenseNumber, "D12345678901234");
  assert.equal(g2.addressLine, "8 Main St");
});

test("ZIP code corrects state and city", () => {
  // City misread, state misread; ZIP is right.
  const g = parseFrontLicenseText("123 MAIN ST\nJERSEV CIIY NJ 07302");
  assert.equal(g.zip, "07302");
  assert.equal(g.state, "NJ");
  assert.equal(g.city, "Jersey City");
  // Wrong state letters are corrected from the ZIP prefix.
  const w = applyZipLookup({ ...parseFrontLicenseTextRaw("9 OAK RD\nHOBOKEN NY 07030") });
  assert.equal(w.guess.state, "NJ");
  assert.equal(w.guess.city, "Hoboken");
  assert.ok(w.notes.some((n) => n.includes("State changed")));
  // State missing from the text entirely.
  const n = parseFrontLicenseText("45 PALISADE AVE\nUNION CITY 07087");
  assert.equal(n.state, "NJ");
  assert.equal(n.city, "Union City");
  assert.equal(n.zip, "07087");
  // Unknown ZIP keeps the city as read.
  const u = parseFrontLicenseText("5 ELM ST\nSPRINGFIELD NJ 07081");
  assert.equal(u.city, "Springfield");
  assert.equal(u.state, "NJ");
});
