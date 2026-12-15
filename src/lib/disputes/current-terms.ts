import { PDFDocument, StandardFonts, rgb } from "pdf-lib";
import { AGREEMENT_VERSION } from "@/lib/agreement/agreement-version-id";

/**
 * Current standard terms for court packets.
 *
 * When the renter signed an older version of the rental agreement, the packet keeps that signed
 * copy exactly as signed and may follow it with the CURRENT template, built unsigned and stamped on
 * every page as reference terms the renter did not sign. The renter's signature is never placed on
 * terms they did not sign.
 */

const VERSION_PREFIX = "Agreement version ";

/** The template version recorded in an agreement PDF's Subject, or null for copies made before it was recorded. */
export async function agreementVersionOf(bytes: Uint8Array): Promise<string | null> {
  try {
    const doc = await PDFDocument.load(bytes, { ignoreEncryption: true, updateMetadata: false });
    const subject = doc.getSubject() || "";
    return subject.startsWith(VERSION_PREFIX) ? subject.slice(VERSION_PREFIX.length).trim() || null : null;
  } catch {
    return null;
  }
}

/** True when the stored agreement is on an older template than the current one (or its version is unknown). */
export async function isOlderAgreement(bytes: Uint8Array): Promise<boolean> {
  return (await agreementVersionOf(bytes)) !== AGREEMENT_VERSION;
}

export function currentTermsBanner(storedVersion: string | null): [string, string] {
  return [
    `CURRENT STANDARD TERMS (VERSION ${AGREEMENT_VERSION}). REFERENCE ONLY. NOT SIGNED BY THE RENTER.`,
    `The renter's signed agreement${storedVersion ? ` (version ${storedVersion})` : ""} is the document before this one and is the contract that applies.`,
  ];
}

/** Stamps the reference banner across the top of every page of an unsigned current-template agreement. */
export async function stampCurrentTermsReference(unsigned: Uint8Array, storedVersion: string | null): Promise<Uint8Array> {
  const doc = await PDFDocument.load(unsigned);
  const bold = await doc.embedFont(StandardFonts.HelveticaBold);
  const font = await doc.embedFont(StandardFonts.Helvetica);
  const [line1, line2] = currentTermsBanner(storedVersion);
  const red = rgb(0.75, 0.1, 0.1);
  for (const page of doc.getPages()) {
    const { width, height } = page.getSize();
    page.drawRectangle({ x: 18, y: height - 33, width: width - 36, height: 27, color: rgb(1, 0.95, 0.95), borderColor: red, borderWidth: 1 });
    const w1 = bold.widthOfTextAtSize(line1, 8.5);
    page.drawText(line1, { x: (width - w1) / 2, y: height - 18, size: 8.5, font: bold, color: red });
    const w2 = font.widthOfTextAtSize(line2, 7.5);
    page.drawText(line2, { x: (width - w2) / 2, y: height - 29, size: 7.5, font, color: red });
  }
  doc.setSubject(`Current standard terms ${AGREEMENT_VERSION} (unsigned reference)`);
  return doc.save();
}
