import test from "node:test";
import assert from "node:assert/strict";
import { PDFDocument, PDFName } from "pdf-lib";
import { buildAgreementPdf } from "../src/lib/agreement/agreement-pdf";
import { countersignAgreementCopy, findCountersignRow } from "../src/lib/disputes/agreement-countersign";
import { defaultSigners } from "../src/lib/disputes/signers";

const booking = {
  id: "bk_test_1", customer_name: "Jane Q Public", customer_email: "jane@example.com", customer_phone: "555-0100",
  pickup_date: "2026-09-15", return_date: "2026-09-19", pickup_time: "10:00", return_time: "10:00",
  total_price: 400, deposit: 100, admin_notes: null,
} as any;
const context = { paymentMethod: "card", insuranceProofOnFile: false } as any;

test("an agreement with an empty Next Gear Auto row gets countersigned and dated", async () => {
  // An unsigned build has the same empty representative row as copies made before the countersignature.
  const blank = await buildAgreementPdf({ booking, vehicle: null, context, signedAtIso: null });
  const row = findCountersignRow(await PDFDocument.load(blank));
  assert.ok(row);
  assert.equal(row.signed, false);

  const stamped = await countersignAgreementCopy(blank, defaultSigners().business, new Date("2026-12-15T15:30:00Z"));
  const after = findCountersignRow(await PDFDocument.load(stamped));
  assert.ok(after);
  assert.equal(after.signed, true);
  // Stamping twice changes nothing.
  assert.equal(await countersignAgreementCopy(stamped, defaultSigners().business, new Date()), stamped);
});

test("an agreement countersigned at signing is left unchanged", async () => {
  const signed = await buildAgreementPdf({ booking, vehicle: null, context, signedAtIso: "2026-09-14T23:13:00Z" });
  const row = findCountersignRow(await PDFDocument.load(signed));
  assert.ok(row);
  assert.equal(row.signed, true);
  assert.equal(await countersignAgreementCopy(signed, defaultSigners().business, new Date()), signed);
});

test("a signed agreement uses Next Gear Auto's drawn signature when one is saved", async () => {
  const png = new Uint8Array(Buffer.from(
    "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==", "base64"));
  const images = async (bytes: Uint8Array) => {
    const doc = await PDFDocument.load(bytes);
    return doc.context.enumerateIndirectObjects().filter(([, o]) => String((o as any).dict?.get?.(PDFName.of("Subtype")) ?? "") === "/Image").length;
  };
  const at = "2026-09-14T23:13:00Z";
  const typed = await buildAgreementPdf({ booking, vehicle: null, context, signedAtIso: at });
  const drawn = await buildAgreementPdf({ booking, vehicle: null, context, signedAtIso: at, countersignatureImage: png });
  assert.ok((await images(drawn)) > (await images(typed)));
});
