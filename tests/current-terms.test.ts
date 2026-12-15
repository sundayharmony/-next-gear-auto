import test from "node:test";
import assert from "node:assert/strict";
import { PDFDocument } from "pdf-lib";
import { buildAgreementPdf } from "../src/lib/agreement/agreement-pdf";
import { AGREEMENT_VERSION } from "../src/lib/agreement/agreement-version-id";
import {
  agreementVersionOf,
  currentTermsBanner,
  isOlderAgreement,
  stampCurrentTermsReference,
} from "../src/lib/disputes/current-terms";

const booking = {
  id: "bk_test_terms", customer_name: "Jane Q Public", customer_email: "jane@example.com", customer_phone: "555-0100",
  pickup_date: "2026-03-09", return_date: "2026-03-17", pickup_time: "10:00", return_time: "10:00",
  total_price: 400, deposit: 100, admin_notes: null,
} as any;
const context = { paymentMethod: "card", insuranceProofOnFile: false } as any;

test("an agreement built today is on the current version", async () => {
  const signed = await buildAgreementPdf({ booking, vehicle: null, context, signedAtIso: "2026-03-08T20:00:00Z" });
  assert.equal(await agreementVersionOf(signed), AGREEMENT_VERSION);
  assert.equal(await isOlderAgreement(signed), false);
});

test("an older or unversioned agreement is flagged as older", async () => {
  const old = await PDFDocument.create();
  old.addPage();
  old.setSubject("Agreement version 2026-01-01");
  assert.equal(await agreementVersionOf(await old.save()), "2026-01-01");
  assert.equal(await isOlderAgreement(await old.save()), true);

  const bare = await PDFDocument.create();
  bare.addPage();
  assert.equal(await agreementVersionOf(await bare.save()), null);
  assert.equal(await isOlderAgreement(await bare.save()), true);
});

test("the reference copy is unsigned, stamped on every page, and says it was not signed", async () => {
  const unsigned = await buildAgreementPdf({ booking, vehicle: null, context, signedAtIso: null });
  const stamped = await stampCurrentTermsReference(unsigned, "2026-01-01");
  const doc = await PDFDocument.load(stamped);
  assert.equal(doc.getPageCount(), (await PDFDocument.load(unsigned)).getPageCount());
  assert.match(doc.getSubject() || "", /unsigned reference/);
  const [line1, line2] = currentTermsBanner("2026-01-01");
  assert.match(line1, /NOT SIGNED BY THE RENTER/);
  assert.match(line2, /version 2026-01-01/);
});
