import fs from "fs/promises";
import path from "path";
import { PDFArray, PDFCheckBox, PDFDocument, PDFName, PDFRef, PDFTextField } from "pdf-lib";
import { CONTACT_INFO } from "@/lib/constants";
import { pdfSafe } from "@/lib/agreement/agreement-pdf";
import { findCourtByCode } from "./court-codes";
import type { PacketData } from "./packet-data";

/**
 * NJ Courts "Plea by Mail" form (CN 10715, revised 06/13/2022), bundled from
 * https://www.njcourts.gov/sites/default/files/forms/10715_plea_mail.pdf so the
 * packet never depends on the court website at runtime.
 */
export const PLEA_FORM_PATH = path.join(process.cwd(), "src/lib/disputes/forms/10715_plea_mail.pdf");
export const PLEA_FORM_LABEL = "Plea by Mail form (NJ Courts CN 10715)";
export const BUSINESS_DEFENDANT = "Next Gear Auto LLC";

/** On-values of the form's "plea" check boxes (page 2). */
export const PLEA_NOT_GUILTY = "1";

export interface PleaFormValues {
  /** Who the form is filled out for: the owner (parking) or the renter (moving violation). */
  defendant: "business" | "renter";
  text: Record<string, string>;
  /** On-value for the "plea" box, or null to leave the plea for the signer to choose. */
  plea: string | null;
}

/** Splits a full name into first / middle initial / last for the form's three boxes. */
export function splitName(full: string): { first: string; mi: string; last: string } {
  const parts = full.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return { first: "", mi: "", last: "" };
  if (parts.length === 1) return { first: parts[0], mi: "", last: "" };
  if (parts.length === 2) return { first: parts[0], mi: "", last: parts[1] };
  return { first: parts[0], mi: parts[1].replace(/[^A-Za-z]/g, "").charAt(0).toUpperCase(), last: parts.slice(2).join(" ") };
}

const day = (v: unknown) => (v ? String(v).slice(0, 10) : "");

/**
 * Values for the form, from the same data as the court packet. Parking summonses go to the
 * registered owner, so the business is the defendant and pleads not guilty with the lessor
 * facts (N.J.S.A. 39:4-139.5) when the violation falls inside the rental. A moving violation
 * is the driver's charge: the renter is the defendant and the plea is left blank for them.
 * The charge, date and signature are always left for a person to complete.
 */
export function pleaFormValues(d: PacketData): PleaFormValues {
  const t = d.ticket, b = d.booking, v = d.vehicle, id = d.identity;
  const court = findCourtByCode(t.court_id);
  const text: Record<string, string> = {
    muiCrt: court?.municipality || String(t.municipality || "").replace(/\s+municipal court$/i, ""),
    courtid: String(t.court_id || ""),
    prefix: String(t.prefix || ""),
    ticketno: String(t.ticket_number || ""),
  };
  const renterName = String(b?.customer_name || d.customer?.name || "").trim();

  if (t.ticket_type === "traffic") {
    const n = splitName(renterName);
    Object.assign(text, {
      defNameFirst: n.first,
      defNameMI: n.mi,
      defNameLast: n.last,
      addrStr: id?.addressLine || "",
      addrCity: id?.addressCity || "",
      addrSt: id?.addressState || "",
      addrZip: id?.addressZip || "",
      phone: d.customer?.phone || b?.customer_phone || "",
      email: d.customer?.email || b?.customer_email || "",
    });
    return { defendant: "renter", text, plea: null };
  }

  Object.assign(text, {
    defNameFirst: "",
    defNameMI: "",
    defNameLast: BUSINESS_DEFENDANT,
    addrStr: CONTACT_INFO.address,
    addrCity: CONTACT_INFO.city,
    addrSt: CONTACT_INFO.state,
    addrZip: CONTACT_INFO.zip,
    phone: CONTACT_INFO.phone,
    email: CONTACT_INFO.email,
  });

  const vd = day(t.violation_date);
  const pickup = day(b?.pickup_date), ret = day(b?.return_date);
  const inside = !!(vd && pickup && ret && vd >= pickup && vd <= ret);
  if (!inside || !renterName) return { defendant: "business", text, plea: null };

  const vehicle = [v?.year, v?.make, v?.model].filter(Boolean).join(" ");
  const plate = t.license_plate || v?.license_plate;
  const vehicleBits = [vehicle, plate && `plate ${plate}`, v?.vin && `VIN ${v.vin}`].filter(Boolean).join(", ");
  const address = [id?.addressLine, id?.cityStateZip].filter(Boolean).join(", ");
  const license = id?.licenseNumber ? `driver's license ${id.licenseNumber}${id.licenseState ? ` (${id.licenseState})` : ""}` : "";
  const lessee = [renterName, address, license].filter(Boolean).join(", ");
  const period = [b?.pickup_date && `${pickup}${b.pickup_time ? ` ${b.pickup_time}` : ""}`, b?.return_date && `${ret}${b.return_time ? ` ${b.return_time}` : ""}`].join(" to ");
  text.reasonNG =
    `${BUSINESS_DEFENDANT} is the registered owner and lessor of the vehicle${vehicleBits ? ` (${vehicleBits})` : ""}. ` +
    `On ${vd}, the date of this violation, the vehicle was leased to and in the possession of ${lessee} ` +
    `under written rental agreement no. ${b?.id} for the rental period ${period}. ` +
    `Under N.J.S.A. 39:4-139.5 the lessee is responsible for this parking offense. ` +
    `The signed Statement of Lessor, the rental agreement and the lessee's identification are attached.`;
  return { defendant: "business", text, plea: PLEA_NOT_GUILTY };
}

export async function loadPleaFormTemplate(): Promise<Uint8Array> {
  return new Uint8Array(await fs.readFile(PLEA_FORM_PATH));
}

/**
 * Fills the official form. flatten=true bakes the values in for the court packet (merged pages
 * lose their form fields); flatten=false keeps it editable so staff can change the plea or add
 * the charge in a PDF reader.
 */
export async function buildPleaFormPdf(d: PacketData, opts: { flatten: boolean; template?: Uint8Array }): Promise<Uint8Array> {
  const doc = await PDFDocument.load(opts.template ?? (await loadPleaFormTemplate()));
  const form = doc.getForm();
  const values = pleaFormValues(d);
  for (const [name, value] of Object.entries(values.text)) {
    const field = form.getFieldMaybe(name);
    if (!(field instanceof PDFTextField)) continue;
    const safe = pdfSafe(value).trim();
    const max = field.getMaxLength();
    // The facts box overlaps the line above it, so start the text one line down.
    const text = name === "reasonNG" && safe ? `\n${safe}` : safe;
    field.setText(max ? text.slice(0, max) : text);
    if (name === "reasonNG") field.setFontSize(10);
  }
  const plea = form.getFieldMaybe("plea");
  if (values.plea && plea instanceof PDFCheckBox) {
    // One field, three boxes with different on-values: set the field value and each box's state.
    const on = PDFName.of(values.plea);
    const widgets = plea.acroField.getWidgets();
    if (widgets.some((w) => w.getOnValue() === on)) {
      plea.acroField.dict.set(PDFName.of("V"), on);
      for (const w of widgets) w.setAppearanceState(w.getOnValue() === on ? on : PDFName.of("Off"));
    }
  }
  if (opts.flatten) {
    // The Clear / Print buttons only make sense on screen.
    for (const name of ["formSafeClear", "formPrint"]) {
      const f = form.getFieldMaybe(name);
      if (f) form.removeField(f);
    }
    form.flatten();
    pruneDanglingAnnots(doc);
  }
  return doc.save();
}

/** pdf-lib's flatten() can leave page /Annots pointing at the widgets it deleted; drop those refs. */
function pruneDanglingAnnots(doc: PDFDocument) {
  for (const page of doc.getPages()) {
    const annots = page.node.lookupMaybe(PDFName.of("Annots"), PDFArray);
    if (!annots) continue;
    for (let i = annots.size() - 1; i >= 0; i--) {
      const ref = annots.get(i);
      if (ref instanceof PDFRef && !doc.context.lookup(ref)) annots.remove(i);
    }
    if (annots.size() === 0) page.node.delete(PDFName.of("Annots"));
  }
}
