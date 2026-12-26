import { test } from "node:test";
import assert from "node:assert/strict";
import { licenseRecord, readIntakeDetails } from "../src/lib/customers/id-intake";
import { parseAamvaBarcode } from "../src/lib/license/aamva";

const read = (body: Record<string, unknown>) => {
  const r = readIntakeDetails(body);
  assert.ok("details" in r, JSON.stringify(r));
  return r.details;
};

test("bad details are refused", () => {
  for (const body of [{}, { licenseNumber: "X1234567", dob: "1990-02-31" }, { licenseNumber: "X1234567", expires: "04/15/2028" }, { licenseNumber: "X1234567", state: "N" }, { licenseNumber: "X1234567", zip: "<b>" }]) {
    assert.ok("error" in readIntakeDetails(body), JSON.stringify(body));
  }
});

test("a renewal replaces what was read and keeps what was not", () => {
  const previous = { number: "OLD1", state: "NJ", expires: "2024-01-01", address: { line1: "1 Old St", city: "Newark", state: "NJ", zip: "07102" }, note: "keep" };
  const r = licenseRecord(previous, read({ licenseNumber: "NEW1", expires: "2030-01-01", firstName: "Jane", lastName: "Sample", source: "barcode" }), "admin1");
  assert.equal(r.number, "NEW1");
  assert.equal(r.state, "NJ");
  assert.equal(r.expires, "2030-01-01");
  assert.equal(r.name, "Jane Sample");
  assert.equal(r.note, "keep");
  assert.deepEqual(r.address, previous.address);
  const moved = licenseRecord(previous, read({ licenseNumber: "NEW1", addressLine: "2 New Ave", city: "Bronx", state: "ny", zip: "10472" }), "admin1");
  assert.deepEqual(moved.address, { line1: "2 New Ave", city: "Bronx", state: "NY", zip: "10472" });
});

test("a barcode ZIP padded with zeros is a plain ZIP", () => {
  const p = parseAamvaBarcode("@\n\x1e\rANSI 636001100002DL00000000DLDAQ123456789\nDCSSAMPLE\nDACJANE\nDBB04041995\nDBA04042032\nDAG12 MAIN ST\nDAIBRONX\nDAJNY\nDAK104720000  \n");
  assert.equal(p?.zip, "10472");
  assert.equal(p?.licenseNumber, "123456789");
});
