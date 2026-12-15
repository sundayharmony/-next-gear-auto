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

  const flat = await PDFDocument.load(await buildPleaFormPdf(packet(), { flatten: true }));
  assert.equal(flat.getPageCount(), 3);
  assert.equal(flat.getForm().getFields().length, 0);
  for (const page of flat.getPages()) {
    const annots = page.node.lookupMaybe(PDFName.of("Annots"), PDFArray);
    for (const ref of annots?.asArray() ?? []) assert.ok(!(ref instanceof PDFRef) || flat.context.lookup(ref), "no dangling annotation refs");
  }
});

// ── Charge, personal defendant and Section 4 signature ──────────────────────
import { addressedToOwner, ticketAddressee, ticketCharge } from "../src/lib/disputes/plea-form";
import { defaultSigners } from "../src/lib/disputes/signers";

const PNG_1PX = new Uint8Array(Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==", "base64"));

test("charge comes from the notice reader's Violation line, or a statute in the notes", () => {
  assert.equal(ticketCharge({ notes: "Violation: 39:4-138D at 2:15 PM.\nNotice dated Jul 8, 2026." }), "N.J.S.A. 39:4-138D");
  assert.equal(ticketCharge({ notes: "Violation: 39:4-135 Parking prohibited." }), "N.J.S.A. 39:4-135 Parking prohibited");
  assert.equal(ticketCharge({ notes: "ticket was for 39:4-138(e) near hydrant" }), "N.J.S.A. 39:4-138(e)");
  assert.equal(ticketCharge({ notes: "Charge: Street cleaning" }), "Street cleaning");
  assert.equal(ticketCharge({ notes: "" }), "");
  assert.equal(pleaFormValues(packet({ ticket: { notes: "Violation: 39:4-138D at 9:00 AM." } })).text.charge, "N.J.S.A. 39:4-138D");
});

test("a notice addressed to the owner personally makes them the defendant", () => {
  const notes = "Notice dated Jul 8, 2026: Failure To Appear Notice. Addressed to MC Cesar.";
  assert.equal(ticketAddressee({ notes }), "MC Cesar");
  assert.equal(addressedToOwner("MC Cesar", "MC Cesar"), true);
  assert.equal(addressedToOwner("Next Gear Auto LI", "MC Cesar"), false);
  assert.equal(addressedToOwner("", "MC Cesar"), false);
  const v = pleaFormValues(packet({ ticket: { notes } }));
  assert.equal(v.defendant, "owner");
  assert.equal(v.signer, "owner");
  assert.deepEqual([v.text.defNameFirst, v.text.defNameLast], ["MC", "Cesar"]);
  assert.match(v.text.reasonNG, /MC Cesar is the registered owner/);
  assert.equal(pleaFormValues(packet()).signer, "business");
});

test("Section 4 is dated and signed only when the plea is filled in", async () => {
  const at = new Date("2026-12-15T15:00:00Z");
  const read = async (bytes: Uint8Array) => {
    const f = (await PDFDocument.load(bytes)).getForm();
    return [f.getTextField("sigDt").getText() ?? "", f.getTextField("sigDef").getText() ?? ""];
  };
  assert.deepEqual(await read(await buildPleaFormPdf(packet(), { flatten: false, signedAt: at })), ["12/15/2026", `s/ ${BUSINESS_DEFENDANT}`]);
  // A drawn signature replaces the typed name.
  const signers = defaultSigners();
  signers.business.image = PNG_1PX;
  assert.deepEqual(await read(await buildPleaFormPdf({ ...packet(), signers }, { flatten: false, signedAt: at })), ["12/15/2026", "s/"]);
  // Outside the rental (no plea) and moving violations stay unsigned.
  assert.deepEqual(await read(await buildPleaFormPdf(packet({ ticket: { violation_date: "2026-08-01" } }), { flatten: false, signedAt: at })), ["", "s/"]);
  assert.deepEqual(await read(await buildPleaFormPdf(packet({ ticket: { ticket_type: "traffic" } }), { flatten: false, signedAt: at })), ["", "s/"]);
});

test("the court name comes from the ticket's municipality before the court-code table", () => {
  // 0706 is listed as Essex Fells, but its notices are East Orange letterhead.
  assert.equal(pleaFormValues(packet({ ticket: { court_id: "0706", municipality: "East Orange" } })).text.muiCrt, "East Orange");
  assert.equal(pleaFormValues(packet({ ticket: { court_id: "0906", municipality: "" } })).text.muiCrt, "Jersey City");
});

test("charge comes from a code-and-description line in hand-entered notes", () => {
  assert.equal(ticketCharge({ notes: "279 4TH AVE\n39:4-138E IMPROPER PARKING WITHIN 25 FT OF CROSSWALK\n" }), "N.J.S.A. 39:4-138E IMPROPER PARKING WITHIN 25 FT OF CROSSWALK");
  assert.equal(ticketCharge({ notes: "60 PARKWAY DR\n23:1-3 FAILURE TO HAVE ANNUAL PARKING PERMIT" }), "23:1-3 FAILURE TO HAVE ANNUAL PARKING PERMIT");
  assert.equal(ticketCharge({ notes: "FULTON VAN CLEEF ST\n332-31 STREET CLEANING\n" }), "332-31 STREET CLEANING");
  assert.equal(ticketCharge({ notes: "Created from court notice scan (Dec 14). No trip on record for this date yet." }), "");
});
