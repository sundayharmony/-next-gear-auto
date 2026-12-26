import { combineSides, scanPhotos, type LicenseFields } from "@/lib/license/scan-id";
import type { FrontReading } from "@/lib/license/front-read";
import { cardJpeg, decodePhoto, getScanTools, portraitJpeg } from "./scan-tools";

/** What one scan produced: flattened photos ready to store, and the details to review. */
export interface ScanOutcome {
  fields: LicenseFields;
  source: "barcode" | "front_scan";
  warnings: string[];
  unsure: (keyof FrontReading)[];
  front: Blob | null;
  back: Blob | null;
  portrait: Blob | null;
}

const breathe = () => new Promise((r) => setTimeout(r, 30));

/** Scans one or two photos of one person's ID. Front and back are recognised, in any order. */
export async function runScan(photos: Blob[], onStep: (step: string) => void): Promise<ScanOutcome> {
  onStep("Getting the reader ready (a few seconds the first time)…");
  const tools = await getScanTools();
  onStep("Straightening the card…");
  await breathe(); // let the message paint before the heavy work
  const decoded = [];
  for (const photo of photos) decoded.push(await decodePhoto(photo));
  const sides = await scanPhotos(decoded, tools, async (n) => {
    onStep(photos.length > 1 ? `Reading photo ${n} of ${photos.length}…` : "Reading the ID…");
    await breathe();
  });
  if (sides.length === 2 && sides[0].side === sides[1].side) {
    throw new Error(`Both photos look like the ${sides[0].side} of an ID. Choose one front and one back of the same person.`);
  }
  const front = sides.find((s) => s.side === "front");
  const back = sides.find((s) => s.side === "back");
  const { fields, source, warnings } = combineSides(sides);
  if (!fields.licenseNumber && !fields.dob && !fields.lastName) {
    warnings.unshift("Nothing could be read from this photo. Type the details in, or try a sharper photo.");
  }
  return {
    fields, source, warnings,
    unsure: source === "barcode" ? [] : (front?.front?.unsure ?? []),
    front: front ? await cardJpeg(front.card) : null,
    back: back ? await cardJpeg(back.card) : null,
    portrait: front?.portrait ? await portraitJpeg(front.card, front.portrait) : null,
  };
}
