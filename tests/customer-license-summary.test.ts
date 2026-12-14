import test from "node:test";
import assert from "node:assert/strict";
import {
  ageFromDob,
  customerSearchText,
  formatCityStateZip,
  licenseNameMatches,
  licenseStatus,
  readLicenseSummary,
} from "../src/lib/customers/license-summary";
import { countByFilter, selectCustomers } from "../src/app/admin/customers/customer-list-filters";
import type { CustomerRow } from "../src/app/admin/customers/use-customers-data";

const NOW = new Date(2026, 11, 13); // Dec 13 2026, local time

const SAVED = {
  name: "John Michael Hopson",
  number: "H12345678901234",
  state: "nj",
  expires: "2030-04-12",
  address: { line1: "1 Sample St Apt 4", city: "Jersey City", state: "NJ", zip: "07304" },
  confirmed_at: "2026-12-01T10:00:00.000Z",
  confirmed_by: "admin_1",
  source: "front_scan",
};

test("reads every saved license field", () => {
  const s = readLicenseSummary("1990-04-12", SAVED);
  assert.ok(s);
  assert.equal(s.nameOnLicense, "John Michael Hopson");
  assert.equal(s.number, "H12345678901234");
  assert.equal(s.issuingState, "NJ");
  assert.equal(s.expires, "2030-04-12");
  assert.equal(s.dob, "1990-04-12");
  assert.equal(s.addressLine, "1 Sample St Apt 4");
  assert.equal(formatCityStateZip(s), "Jersey City, NJ 07304");
  assert.equal(s.source, "front_scan");
  assert.equal(s.confirmedAt, "2026-12-01T10:00:00.000Z");
});

test("returns null when nothing is saved and ignores junk", () => {
  assert.equal(readLicenseSummary(null, null), null);
  assert.equal(readLicenseSummary("", { number: "  " }), null);
  const s = readLicenseSummary("not-a-date", { number: "X1", expires: 20300101, source: "other" });
  assert.ok(s);
  assert.equal(s.dob, null);
  assert.equal(s.expires, null);
  assert.equal(s.source, null);
});

test("license status uses plain buckets", () => {
  const base = readLicenseSummary("1990-04-12", SAVED);
  assert.equal(licenseStatus(base, true, NOW), "verified");
  assert.equal(licenseStatus({ ...base!, expires: "2026-12-12" }, true, NOW), "expired");
  assert.equal(licenseStatus({ ...base!, expires: "2026-12-13" }, true, NOW), "expiring");
  assert.equal(licenseStatus({ ...base!, expires: "2027-01-12" }, true, NOW), "expiring");
  assert.equal(licenseStatus({ ...base!, expires: "2027-01-13" }, true, NOW), "verified");
  assert.equal(licenseStatus(null, true, NOW), "photo_only");
  assert.equal(licenseStatus(null, false, NOW), "missing");
  // A date of birth alone is not a verified license.
  assert.equal(licenseStatus(readLicenseSummary("1990-04-12", {}), true, NOW), "photo_only");
});

test("age counts the birthday correctly", () => {
  assert.equal(ageFromDob("2001-12-13", NOW), 25);
  assert.equal(ageFromDob("2001-12-14", NOW), 24);
  assert.equal(ageFromDob("garbage", NOW), null);
  assert.equal(ageFromDob(null, NOW), null);
});

test("name check compares last names only", () => {
  assert.equal(licenseNameMatches("John Hopson", "John Michael Hopson"), true);
  assert.equal(licenseNameMatches("John Smith", "John Michael Hopson"), false);
  assert.equal(licenseNameMatches("John Smith", null), true);
});

test("search text covers phone digits and license number", () => {
  const hay = customerSearchText({
    name: "Ann",
    email: "a@x.com",
    phone: "(201) 555-0100",
    license: readLicenseSummary(null, { number: "H123" }),
  });
  assert.ok(hay.includes("2015550100"));
  assert.ok(hay.includes("h123"));
});

const row = (over: Partial<CustomerRow>): CustomerRow => ({
  id: over.id ?? "c",
  name: "x",
  email: "x@x.com",
  phone: "",
  role: "customer",
  createdAt: "2026-01-01T00:00:00Z",
  ...over,
});

test("list selection searches, filters and sorts the whole list", () => {
  const list = [
    row({ id: "a", name: "Zed", trips: 1, license: readLicenseSummary("1990-01-01", SAVED), idDocumentUrl: "u" }),
    row({ id: "b", name: "Amy", trips: 5, idDocumentUrl: "u", phone: "201-555-0100" }),
    row({ id: "c", name: "Bob", trips: 0 }),
    row({ id: "d", name: "Old", license: readLicenseSummary(null, { number: "N1", expires: "2020-01-01" }) }),
    row({ id: "s", name: "Staff", role: "admin" }),
  ];
  const ids = (r: CustomerRow[]) => r.map((c) => c.id).join(",");
  assert.equal(ids(selectCustomers(list, { search: "", filter: "all", sort: "name", now: NOW })), "b,c,d,s,a");
  assert.equal(ids(selectCustomers(list, { search: "", filter: "all", sort: "trips", now: NOW })), "b,a,c,d,s");
  assert.equal(ids(selectCustomers(list, { search: "2015550100", filter: "all", sort: "name", now: NOW })), "b");
  assert.equal(ids(selectCustomers(list, { search: "h1234", filter: "all", sort: "name", now: NOW })), "a");
  assert.equal(ids(selectCustomers(list, { search: "", filter: "needs_details", sort: "name", now: NOW })), "b");
  assert.equal(ids(selectCustomers(list, { search: "", filter: "expiring", sort: "name", now: NOW })), "d");
  assert.equal(ids(selectCustomers(list, { search: "", filter: "no_id", sort: "name", now: NOW })), "c");
  assert.deepEqual(countByFilter(list, NOW), { all: 5, needs_details: 1, expiring: 1, no_id: 1 });
});
