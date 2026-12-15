import test from "node:test";
import assert from "node:assert/strict";
import {
  isIsoDate,
  latestRegistrationExpiry,
  pickRegistrationForDate,
  registrationStatus,
} from "@/lib/vehicles/registration-status";

test("isIsoDate rejects impossible dates", () => {
  assert.equal(isIsoDate("2027-02-28"), true);
  assert.equal(isIsoDate("2027-02-30"), false);
  assert.equal(isIsoDate("02/28/2027"), false);
  assert.equal(isIsoDate(null), false);
});

test("latestRegistrationExpiry picks the newest valid date", () => {
  assert.equal(
    latestRegistrationExpiry([{ expiresOn: "2026-03-31" }, { expiresOn: null }, { expiresOn: "2027-03-31" }, { expiresOn: "junk" }]),
    "2027-03-31"
  );
  assert.equal(latestRegistrationExpiry([{ expiresOn: null }]), null);
});

test("registrationStatus covers each state", () => {
  const today = "2026-12-15";
  assert.equal(registrationStatus(0, null, today).state, "missing");
  assert.equal(registrationStatus(1, null, today).state, "no-date");
  assert.equal(registrationStatus(1, "2026-12-14", today).state, "expired");
  assert.equal(registrationStatus(1, "2026-12-14", today).daysLeft, -1);
  assert.equal(registrationStatus(1, "2026-12-15", today).label, "Expires today");
  assert.equal(registrationStatus(1, "2027-01-14", today).state, "expiring");
  assert.equal(registrationStatus(1, "2027-01-14", today).label, "Expires in 30 days");
  assert.equal(registrationStatus(1, "2027-01-15", today).state, "ok");
  assert.match(registrationStatus(1, "2027-01-15", today).label, /Valid until Jan 15, 2027/);
});

test("pickRegistrationForDate uses the registration valid on the ticket date", () => {
  const rows = [
    { id: "old", expires_on: "2026-03-31", created_at: "2025-03-01T00:00:00Z" },
    { id: "new", expires_on: "2027-03-31", created_at: "2026-03-20T00:00:00Z" },
    { id: "nodate", expires_on: null, created_at: "2026-12-01T00:00:00Z" },
  ];
  assert.equal(pickRegistrationForDate(rows, "2026-02-10")?.id, "old");
  assert.equal(pickRegistrationForDate(rows, "2026-07-04T13:00:00")?.id, "new");
  // No registration covers the date: newest upload.
  assert.equal(pickRegistrationForDate(rows, "2028-01-01")?.id, "nodate");
  assert.equal(pickRegistrationForDate(rows, null)?.id, "nodate");
  assert.equal(pickRegistrationForDate([], "2026-01-01"), null);
});
