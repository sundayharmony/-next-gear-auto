import fs from "fs/promises";
import path from "path";
import { PDFArray, PDFCheckBox, PDFDocument, PDFName, PDFRef, PDFTextField, StandardFonts } from "pdf-lib";
import { CONTACT_INFO } from "@/lib/constants";
import { pdfSafe } from "@/lib/agreement/agreement-pdf";
import { findCourtByCode } from "./court-codes";
import type { PacketData } from "./packet-data";
import { defaultSigners, easternDateTime, isPng, type Signer, type SignerKind } from "./signers";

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
  /**
   * Who the form is filled out for: the company or the owner personally (parking, by who the
   * notice is addressed to), or the renter (moving violation).
   */
  defendant: "business" | "owner" | "renter";
  text: Record<string, string>;
  /** On-value for the "plea" box, or null to leave the plea for the signer to choose. */
  plea: string | null;
  /** Whose saved signature signs Section 4, or null to leave it for a person to sign. */
  signer: SignerKind | null;
}

const lastMatch = (re: RegExp, text: string): string => {
  let out = "";
  for (const m of text.matchAll(re)) out = m[1];
  return out.trim();
};

/**
 * The charge for the form's Charge line, from the ticket notes. The notice reader writes
 * "Violation: 39:4-138D <description> at 2:15 PM."; hand-written notes are searched for a
 * "Violation:" / "Charge:" line or an N.J.S.A. statute number.
 */
export function ticketCharge(ticket: Record<string, any>): string {
  const notes = String(ticket.notes || "");
  const line = lastMatch(/(?:^|\n)\s*(?:violation|charge)\s*:\s*([^\n]+)/gi, notes)
    .replace(/\s+at\s+\d{1,2}:\d{2}\s*(?:AM|PM)?\.?\s*$/i, "")
    .replace(/\.\s*$/, "")
    .trim();
  // Hand-entered tickets keep the code and description from the ticket on their own line,
  // e.g. "39:4-138E IMPROPER PARKING WITHIN 25 FT OF CROSSWALK" or "332-31 STREET CLEANING".
  const codeLine = line ? "" : lastMatch(/(?:^|\n)[ \t]*(\d{1,3}[:-]\d+[-A-Za-z0-9.():]*[ \t]+[A-Za-z][^\n]*?)[ \t]*(?=\n|$)/g, notes);
  const text = line || codeLine;
  const statute = /\b(39:\d+-\d+[A-Za-z0-9.()]*)/.exec(text || notes)?.[1] ?? "";
  if (text) return statute && !/N\.?J\.?S\.?A/i.test(text) ? text.replace(statute, `N.J.S.A. ${statute}`) : text;
  return statute ? `N.J.S.A. ${statute}` : "";
}

/** Who the court notice is mailed to, as the notice reader recorded it ("Addressed to X."). */
export function ticketAddressee(ticket: Record<string, any>): string {
  return lastMatch(/Addressed to ([^\n]+?)\.?[ \t]*$/gm, String(ticket.notes || ""));
}

/**
 * True when the notice is addressed to the owner personally rather than the company:
 * the addressee is not Next Gear and shares the owner's last name.
 */
export function addressedToOwner(addressee: string, ownerName: string): boolean {
  const a = addressee.toLowerCase();
  if (!a || /gear|llc|auto/.test(a)) return false;
  const last = ownerName.trim().split(/\s+/).pop()?.toLowerCase() ?? "";
  return last.length > 1 && a.split(/[^a-z]+/).includes(last);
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
  const charge = ticketCharge(t);
  const text: Record<string, string> = {
    ...(charge ? { charge } : {}),
    // The ticket's municipality comes from the notice letterhead; the court-code table can be wrong
    // (it maps 0706 to Essex Fells, but 0706 notices come from East Orange).
    muiCrt: String(t.municipality || "").replace(/\s+municipal court$/i, "").trim() || court?.municipality || "",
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
    return { defendant: "renter", text, plea: null, signer: null };
  }

  const owner = (d.signers ?? defaultSigners()).owner;
  const personal = addressedToOwner(ticketAddressee(t), owner.name);
  const n = splitName(owner.name);
  Object.assign(text, {
    defNameFirst: personal ? n.first : "",
    defNameMI: personal ? n.mi : "",
    defNameLast: personal ? n.last : BUSINESS_DEFENDANT,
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
  const defendant = personal ? "owner" : "business";
  // Section 4 is signed only once the form is complete: plea chosen and facts filled in.
  if (!inside || !renterName) return { defendant, text, plea: null, signer: null };

  const vehicle = [v?.year, v?.make, v?.model].filter(Boolean).join(" ");
  const plate = t.license_plate || v?.license_plate;
  const vehicleBits = [vehicle, plate && `plate ${plate}`, v?.vin && `VIN ${v.vin}`].filter(Boolean).join(", ");
  const address = [id?.addressLine, id?.cityStateZip].filter(Boolean).join(", ");
  const license = id?.licenseNumber ? `driver's license ${id.licenseNumber}${id.licenseState ? ` (${id.licenseState})` : ""}` : "";
  const lessee = [renterName, address, license].filter(Boolean).join(", ");
  const period = [b?.pickup_date && `${pickup}${b.pickup_time ? ` ${b.pickup_time}` : ""}`, b?.return_date && `${ret}${b.return_time ? ` ${b.return_time}` : ""}`].join(" to ");
  const ownerLine = personal
    ? `${owner.name} is the registered owner of the vehicle${vehicleBits ? ` (${vehicleBits})` : ""}, which is rented out by ${BUSINESS_DEFENDANT} as lessor. `
    : `${BUSINESS_DEFENDANT} is the registered owner and lessor of the vehicle${vehicleBits ? ` (${vehicleBits})` : ""}. `;
  text.reasonNG =
    ownerLine +
    `On ${vd}, the date of this violation, the vehicle was leased to and in the possession of ${lessee} ` +
    `under written rental agreement no. ${b?.id} for the rental period ${period}. ` +
    `Under N.J.S.A. 39:4-139.5 the lessee is responsible for this parking offense. ` +
    `The signed Statement of Lessor, the rental agreement and the lessee's identification are attached.`;
  return { defendant, text, plea: PLEA_NOT_GUILTY, signer: defendant };
}

export async function loadPleaFormTemplate(): Promise<Uint8Array> {
  return new Uint8Array(await fs.readFile(PLEA_FORM_PATH));
}

/**
 * Fills the official form. flatten=true bakes the values in for the court packet (merged pages
 * lose their form fields); flatten=false keeps it editable so staff can change the plea or add
 * the charge in a PDF reader.
 */
export async function buildPleaFormPdf(
  d: PacketData,
  opts: { flatten: boolean; template?: Uint8Array; signedAt?: Date },
): Promise<Uint8Array> {
  const doc = await PDFDocument.load(opts.template ?? (await loadPleaFormTemplate()));
  const form = doc.getForm();
  const values = pleaFormValues(d);
  const helvetica = await doc.embedFont(StandardFonts.Helvetica);
  const signer = values.signer ? (d.signers ?? defaultSigners())[values.signer] : null;
  if (signer) {
    values.text.sigDt = easternDateTime(opts.signedAt ?? new Date()).date;
    // The field already reads "s/": add the typed e-signature after it when none has been drawn.
    if (!isPng(signer.image)) values.text.sigDef = `s/ ${signer.name}`;
  }
  for (const [name, value] of Object.entries(values.text)) {
    const field = form.getFieldMaybe(name);
    if (!(field instanceof PDFTextField)) continue;
    const safe = pdfSafe(value).trim();
    const max = field.getMaxLength();
    // The facts box overlaps the line above it, so start the text one line down.
    const text = name === "reasonNG" && safe ? `\n${safe}` : safe;
    field.setText(max ? text.slice(0, max) : text);
    if (name === "reasonNG") field.setFontSize(10);
    if (name === "charge" && text) {
      // One line: shrink long charges to fit the box instead of running past it.
      const width = field.acroField.getWidgets()[0]?.getRectangle().width ?? 440;
      let size = 12;
      while (size > 6 && helvetica.widthOfTextAtSize(text, size) > width - 6) size -= 0.5;
      field.setFontSize(size);
    }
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
  if (signer && isPng(signer.image)) await drawSignatureOverField(doc, form.getFieldMaybe("sigDef"), signer);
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

/** Draws the saved signature image on the Section 4 signature line, after the printed "s/". */
async function drawSignatureOverField(doc: PDFDocument, field: unknown, signer: Signer) {
  if (!(field instanceof PDFTextField) || !signer.image) return;
  const widget = field.acroField.getWidgets()[0];
  if (!widget) return;
  const r = widget.getRectangle();
  const pageRef = widget.P();
  const page = doc.getPages().find((p) => p.ref === pageRef) ?? doc.getPage(2);
  const img = await doc.embedPng(signer.image);
  const left = r.x + 14; // clear of the "s/"
  const maxW = Math.min(r.width - 16, 200), maxH = r.height + 14;
  const s = Math.min(maxW / img.width, maxH / img.height);
  const w = img.width * s, h = img.height * s;
  page.drawImage(img, { x: left, y: r.y + 1, width: w, height: h });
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
