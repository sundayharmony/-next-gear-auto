/**
 * The whole ID scan, in order: find the card, flatten it, turn it the right way up, read the
 * barcode, read the print, find the portrait. The page and the tests supply the image decoding.
 */
import type { FaceBox } from "@/lib/customers/profile-crop";
import { parseAamvaBarcode, type ParsedLicense } from "./aamva";
import { CARD_RATIO, detectCard, evenOutForReading, flattenCard, rotateQuarter, shrinkTo, type RgbaImage } from "./card-flatten";
import { findPortrait, type FaceModel } from "./face-find";
import { parseCardLines, voteReadings, type FrontReading, type FrontResult } from "./front-read";
import { ENGLISH, GENERAL, readCardText, uprightScore, type TextLine, type TextModels } from "./text-reader";

export interface ScanTools {
  text: TextModels;
  face: FaceModel;
  /** The PDF417 barcode in the image: its text and how far clockwise it is turned, or null. */
  barcode: (img: RgbaImage) => Promise<{ text: string; degrees: number } | null>;
}

export interface ScannedSide {
  card: RgbaImage;
  side: "front" | "back";
  /** False when no card outline was found and the whole photo was used instead. */
  flattened: boolean;
  barcode: ParsedLicense | null;
  front: FrontResult | null;
  portrait: (FaceBox & { score: number }) | null;
  lines: TextLine[];
}

export interface LicenseFields {
  firstName: string; middleName: string; lastName: string;
  licenseNumber: string; licenseState: string; dob: string; expires: string;
  addressLine: string; city: string; state: string; zip: string;
}

export const EMPTY_FIELDS: LicenseFields = {
  firstName: "", middleName: "", lastName: "", licenseNumber: "", licenseState: "", dob: "", expires: "",
  addressLine: "", city: "", state: "", zip: "",
};

/** Straightens the card, or falls back to the whole photo when no outline is clear. */
export function straighten(photo: RgbaImage): { card: RgbaImage; flattened: boolean } {
  const found = detectCard(photo);
  if (found) return { card: flattenCard(photo, found.quad), flattened: true };
  const ratio = Math.max(photo.width, photo.height) / Math.min(photo.width, photo.height);
  // A photo already trimmed to the card needs no outline.
  return { card: shrinkTo(photo, 1800), flattened: Math.abs(ratio - CARD_RATIO) < 0.12 };
}

async function turnUpright(card: RgbaImage, text: TextModels): Promise<RgbaImage> {
  let best = card, bestScore = await uprightScore(card, text);
  if (bestScore >= 60) return card;
  for (const turns of [2, 1, 3]) {
    const turned = rotateQuarter(card, turns);
    const score = await uprightScore(turned, text);
    if (score > bestScore * 1.2) { best = turned; bestScore = score; }
  }
  return best;
}

/** The back, when its barcode reads. Exact and quick, so the page tries this on every photo first. */
export async function scanBarcodeSide(photo: RgbaImage, tools: ScanTools): Promise<ScannedSide | null> {
  const { card: flat, flattened } = straighten(photo);
  const onCard = await tools.barcode(flat);
  const code = onCard ?? (await tools.barcode(photo));
  if (!code) return null;
  const card = onCard ? rotateQuarter(flat, -Math.round(onCard.degrees / 90)) : await turnUpright(flat, tools.text);
  return { card, side: "back", flattened, barcode: parseAamvaBarcode(code.text), front: null, portrait: null, lines: [] };
}

/** Reads the print. `quick` takes one reading, enough when the barcode already gave the details. */
export async function scanPrintedSide(photo: RgbaImage, tools: ScanTools, quick = false): Promise<ScannedSide> {
  const { card: flat, flattened } = straighten(photo);
  const card = await turnUpright(flat, tools.text);

  const portrait = findPortrait(card, tools.face);
  const readings: FrontReading[] = [];
  let lines: TextLine[] = [];
  const read = async (img: RgbaImage, readers: number[]) => {
    for (const found of await readCardText(img, tools.text, readers)) {
      if (!readings.length) lines = found;
      readings.push(parseCardLines(found, img.width));
    }
  };
  await read(card, quick ? [ENGLISH] : [ENGLISH, GENERAL]);
  if (!quick) {
    await read(evenOutForReading(card), [ENGLISH, GENERAL]);
    await read(shrinkTo(card, Math.round(Math.max(card.width, card.height) * 0.8)), [ENGLISH]);
  }
  const front = voteReadings(readings);
  const back = !portrait && !front.dob && !front.licenseNumber;
  return { card, side: back ? "back" : "front", flattened, barcode: null, front, portrait, lines };
}

/** Scans one or two photos of one ID, in any order. */
export async function scanPhotos(photos: RgbaImage[], tools: ScanTools, onPhoto?: (n: number) => Promise<void>): Promise<ScannedSide[]> {
  const sides: (ScannedSide | null)[] = [];
  for (const photo of photos) sides.push(await scanBarcodeSide(photo, tools));
  const haveCode = sides.some((s) => s?.barcode);
  for (const [i, photo] of photos.entries()) {
    await onPhoto?.(i + 1);
    sides[i] ??= await scanPrintedSide(photo, tools, haveCode);
  }
  return sides as ScannedSide[];
}

/** Joins both sides. The barcode is exact, so it wins; the print fills anything it lacks. */
export function combineSides(sides: ScannedSide[]): { fields: LicenseFields; source: "barcode" | "front_scan"; warnings: string[] } {
  const code = sides.find((s) => s.barcode)?.barcode ?? null;
  const front = sides.find((s) => s.side === "front")?.front ?? null;
  const fields = { ...EMPTY_FIELDS };
  for (const k of Object.keys(fields) as (keyof LicenseFields)[]) fields[k] = code?.[k] || front?.[k] || "";
  const warnings: string[] = [];
  const plain = (v: string | null | undefined) => (v ?? "").toUpperCase().replace(/[^A-Z0-9]/g, "");
  if (code && front) {
    const clash =
      Boolean(code.dob && front.dob && code.dob !== front.dob && !front.unsure.includes("dob")) &&
      plain(code.licenseNumber) !== plain(front.licenseNumber);
    if (clash) warnings.push("The front and back look like two different licenses. Check that both photos are the same person.");
  }
  if (!code && front?.unsure.length) warnings.push("Some print was hard to read. Check the highlighted boxes against the photo.");
  if (sides.some((s) => !s.flattened)) warnings.push("The edges of the card were not clear, so the whole photo was used. A photo on a plain, darker surface reads better.");
  return { fields, source: code ? "barcode" : "front_scan", warnings };
}
