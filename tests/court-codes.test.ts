import test from "node:test";
import assert from "node:assert/strict";
import { findCourtByCode, findCourtByMunicipality } from "../src/lib/disputes/court-codes";

test("court ID fills the municipality", () => {
  assert.equal(findCourtByCode("0906")?.municipality, "Jersey City");
  assert.equal(findCourtByCode(" 09-05 ")?.municipality, "Hoboken");
  assert.equal(findCourtByCode("0714")?.municipality, "Newark");
  assert.equal(findCourtByCode("0906")?.state, "NJ");
});

test("unknown or partial court IDs return null", () => {
  assert.equal(findCourtByCode("9999"), null);
  assert.equal(findCourtByCode("09"), null);
  assert.equal(findCourtByCode(""), null);
});

test("municipality name finds its court ID", () => {
  assert.equal(findCourtByMunicipality("Jersey City")?.code, "0906");
  assert.equal(findCourtByMunicipality("jersey city, NJ")?.code, "0906");
  assert.equal(findCourtByMunicipality("Union City")?.code, "0910");
  assert.equal(findCourtByMunicipality("Nowhere"), null);
});
