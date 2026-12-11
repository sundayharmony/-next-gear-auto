import { test } from "node:test";
import assert from "node:assert/strict";
import { parseFrontLicenseText, mergeGuesses, nameAppearsInText, sanityWarnings } from "../src/lib/license/front-ocr";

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
