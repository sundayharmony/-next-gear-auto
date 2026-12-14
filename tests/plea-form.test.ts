import test from "node:test";
import assert from "node:assert/strict";
import { PDFArray, PDFCheckBox, PDFDocument, PDFName, PDFRef, PDFTextField } from "pdf-lib";
import { BUSINESS_DEFENDANT, PLEA_NOT_GUILTY, buildPleaFormPdf, pleaFormValues, splitName } from "../src/lib/disputes/plea-form";
import type { PacketData } from "../src/lib/disputes/packet-data";

function packet(over: { ticket?: Record<string, unknown>; booking?: Record<string, unknown> | null } = {}): PacketData {
  return {
    ticket: { id: "t1", ticket_type: "parking", court_id: "0906", prefix: "P17", ticket_number: "264619", municipality: "Jersey City", violation_date: "2026-07-06", license_plate: "ABC123", ...over.ticket },
    ticketLabel: "P17-264619",
    vehicle: { year: 2022, make: "Toyota", model: "Camry", license_plate: "ABC123", vin: "1HGCM82633A004352" },
    vehicleName: "2022 Toyota Camry",
    booking: over.booking === null ? null : { id: "bk_1", customer_name: "Jane Q Public", customer_phone: "555-0100", customer_email: "jane@example.com", pickup_date: "2026-07-01", return_date: "2026-07-10", pickup_time: "10:00", return_time: "10:00", ...over.booking },
    customer: null,
    identity: { addressLine: "1 Main St", cityStateZip: "Newark, NJ 07102", addressCity: "Newark", addressState: "NJ", addressZip: "07102", licenseNumber: "P1234", licenseState: "NJ" },
    municipal: null,
    evidence: [],
    agreement: { exists: false, bytes: null },
    idFront: null, idBack: null, insurance: null,
    citationFiles: [], registrationFiles: [], supportingFiles: [],
    checklist: [],
  };
}

test("splitName fills first, middle initial and last", () => {
  assert.deepEqual(splitName("Jane Q Public"), { first: "Jane", mi: "Q", last: "Public" });
  assert.deepEqual(splitName("Jane Public"), { first: "Jane", mi: "", last: "Public" });
  assert.deepEqual(splitName("Cher"), { first: "Cher", mi: "", last: "" });
  assert.deepEqual(splitName(" "), { first: "", mi: "", last: "" });
});

test("parking inside the rental: business pleads not guilty with lessor facts", () => {
  const v = pleaFormValues(packet());
  assert.equal(v.defendant, "business");
  assert.equal(v.plea, PLEA_NOT_GUILTY);
  assert.equal(v.text.defNameLast, BUSINESS_DEFENDANT);
  assert.equal(v.text.muiCrt, "Jersey City");
  assert.equal(v.text.courtid, "0906");
  assert.equal(v.text.prefix, "P17");
  assert.equal(v.text.ticketno, "264619");
  assert.match(v.text.reasonNG, /Jane Q Public/);
  assert.match(v.text.reasonNG, /39:4-139\.5/);
  assert.match(v.text.reasonNG, /bk_1/);
});

test("parking outside the rental or with no booking: no plea and no facts", () => {
  const outside = pleaFormValues(packet({ ticket: { violation_date: "2026-08-01" } }));
  assert.equal(outside.plea, null);
  assert.equal(outside.text.reasonNG, undefined);
  assert.equal(pleaFormValues(packet({ booking: null })).plea, null);
});

test("moving violation: renter is the defendant and the plea stays blank", () => {
  const v = pleaFormValues(packet({ ticket: { ticket_type: "traffic" } }));
  assert.equal(v.defendant, "renter");
  assert.equal(v.plea, null);
  assert.deepEqual([v.text.defNameFirst, v.text.defNameMI, v.text.defNameLast], ["Jane", "Q", "Public"]);
  assert.deepEqual([v.text.addrStr, v.text.addrCity, v.text.addrSt, v.text.addrZip], ["1 Main St", "Newark", "NJ", "07102"]);
  assert.equal(v.text.email, "jane@example.com");
  assert.equal(v.text.reasonNG, undefined);
});

test("bundled NJ form fills, stays editable, and flattens for the packet", async () => {
  const editable = await PDFDocument.load(await buildPleaFormPdf(packet(), { flatten: false }));
  const form = editable.getForm();
  assert.equal(editable.getPageCount(), 3);
  assert.equal((form.getField("ticketno") as PDFTextField).getText(), "264619");
  assert.equal((form.getField("defNameLast") as PDFTextField).getText(), BUSINESS_DEFENDANT);
  assert.match((form.getField("reasonNG") as PDFTextField).getText() || "", /lessor/);
  const plea = form.getField("plea") as PDFCheckBox;
  assert.equal(plea.acroField.getValue(), PDFName.of(PLEA_NOT_GUILTY));
  assert.equal((form.getField("sigDef") as PDFTextField).getText() || "", "");

  const flat = await PDFDocument.load(await buildPleaFormPdf(packet(), { flatten: true }));
  assert.equal(flat.getPageCount(), 3);
  assert.equal(flat.getForm().getFields().length, 0);
  for (const page of flat.getPages()) {
    const annots = page.node.lookupMaybe(PDFName.of("Annots"), PDFArray);
    for (const ref of annots?.asArray() ?? []) assert.ok(!(ref instanceof PDFRef) || flat.context.lookup(ref), "no dangling annotation refs");
  }
});
