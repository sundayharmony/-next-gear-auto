import { test } from "node:test";
import assert from "node:assert/strict";
process.env.JWT_SECRET = "x".repeat(40);
import { generateTripPhotoToken, validateTripPhotoToken, tripPhotoUrl } from "../src/lib/trip-photos/token";
import { missingRequiredSlots, REQUIRED_SLOT_IDS, phaseAcceptsUploads, sniffImageType, isKnownSlot } from "../src/lib/trip-photos/slots";
import { tripPhotoGateError } from "../src/lib/trip-photos/status";

const fakeDb = (rows: { phase: string; slot: string }[]) => ({
  from: () => ({ select: () => ({ eq: async () => ({ data: rows }) }) }),
});

test("token round trip, tamper and expiry", () => {
  const t = generateTripPhotoToken("BK-1");
  assert.equal(validateTripPhotoToken(t)?.bookingId, "BK-1");
  const bad = t.slice(0, 10) + (t[10] === "A" ? "B" : "A") + t.slice(11);
  assert.equal(validateTripPhotoToken(bad), null);
  assert.equal(validateTripPhotoToken(t, Date.now() + 22 * 86400000), null);
  assert.match(tripPhotoUrl(t, "https://example.com"), /^https:\/\/example\.com\/trip-photos\//);
});

test("required slots and phases", () => {
  assert.equal(REQUIRED_SLOT_IDS.length, 9);
  assert.equal(missingRequiredSlots(REQUIRED_SLOT_IDS).length, 0);
  assert.deepEqual(missingRequiredSlots(["front"]).includes("rear"), true);
  assert.equal(isKnownSlot("damage_1"), true);
  assert.equal(isKnownSlot("../x"), false);
  assert.equal(phaseAcceptsUploads("after", "pending"), false);
  assert.equal(phaseAcceptsUploads("before", "completed"), false);
});

test("image magic bytes", () => {
  assert.equal(sniffImageType(new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0, 0])), "image/jpeg");
  assert.equal(sniffImageType(new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0])), "image/png");
  assert.equal(sniffImageType(new Uint8Array([0x25, 0x50, 0x44, 0x46])), null);
});

test("status gate blocks start/complete without photos, waiver bypasses", async () => {
  const b = { id: "b", status: "confirmed" };
  assert.ok(await tripPhotoGateError(fakeDb([]), b, "active"));
  assert.equal(await tripPhotoGateError(fakeDb([]), { ...b, trip_photos_before_waived: true }, "active"), null);
  const full = REQUIRED_SLOT_IDS.map((slot) => ({ phase: "before", slot }));
  assert.equal(await tripPhotoGateError(fakeDb(full), b, "active"), null);
  assert.ok(await tripPhotoGateError(fakeDb(full), { id: "b", status: "active" }, "completed"));
  assert.equal(await tripPhotoGateError(fakeDb([]), b, "cancelled"), null);
});
