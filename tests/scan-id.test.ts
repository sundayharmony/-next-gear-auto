import { test } from "node:test";
import assert from "node:assert/strict";
import { spaceOut, wordGaps, type TextModels } from "../src/lib/license/text-reader";
import { combineSides, straighten, type ScannedSide } from "../src/lib/license/scan-id";
import type { RgbaImage } from "../src/lib/license/card-flatten";

function blank(width: number, height: number, v = 235): RgbaImage {
  return { width, height, data: new Uint8ClampedArray(width * height * 4).fill(v) };
}
function fill(img: RgbaImage, x0: number, y0: number, x1: number, y1: number, v: number) {
  for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) img.data.fill(v, (y * img.width + x) * 4, (y * img.width + x) * 4 + 3);
}

test("a word gap is found from the paper between letters", () => {
  const img = blank(400, 40);
  // Letters 20 wide and 28 tall: two, a word gap of 16, then three.
  for (const x of [20, 46, 82, 108, 134]) fill(img, x, 6, x + 20, 34, 30);
  const gaps = wordGaps(img, { x: 0, y: 0, w: 400, h: 40 });
  assert.equal(gaps.length, 1);
  assert.ok(Math.abs(gaps[0] * 400 - 74) < 2);
  assert.equal(spaceOut("KYJAN", [30, 56, 92, 118, 144].map((v) => v / 400), gaps), "KY JAN");
});

test("digits stay together and a gap outside the text is ignored", () => {
  const at = [0.1, 0.2, 0.3, 0.4];
  assert.equal(spaceOut("1031", at, [0.15]), "1031");
  assert.equal(spaceOut("BOLD", at, [0.02]), "BOLD");
  assert.equal(spaceOut("12ST", at, [0.25]), "12 ST");
});

/** A stand-in line finder that marks the given boxes (as shares of the image) as print. */
const finder = (boxes: [number, number, number, number][]): TextModels => ({
  detect: {
    inputNames: ["x"], outputNames: ["y"],
    run: async (feeds) => {
      const [, , h, w] = feeds.x.dims;
      const p = new Float32Array(w * h);
      for (const [x0, y0, x1, y1] of boxes) for (let y = Math.round(y0 * h); y < y1 * h; y++) for (let x = Math.round(x0 * w); x < x1 * w; x++) p[y * w + x] = 1;
      return { y: { data: p, dims: [1, 1, h, w] } };
    },
  },
  readers: [], tensor: (data, dims) => ({ data, dims }),
});

test("the portrait's frame is not taken for the card when the card fills the photo", async () => {
  const card = blank(1000, 630);
  fill(card, 60, 100, 380, 600, 40);
  const read = await straighten(card, finder([[0.45, 0.2, 0.9, 0.3], [0.45, 0.5, 0.9, 0.6]]));
  assert.equal(read.flattened, true);
  assert.equal(read.card.width, 1000);
});

test("a New Jersey number that disagrees with the birth date warns staff", () => {
  const side = (dob: string) => ({
    side: "front", flattened: true, barcode: null, portrait: null, lines: [],
    front: { firstName: "Jane", middleName: null, lastName: "Sample", licenseNumber: "S12345678904952", licenseState: "NJ", dob, expires: null, addressLine: null, city: null, state: null, zip: null, notes: [], unsure: [] },
  }) as unknown as ScannedSide;
  assert.equal(combineSides([side("1995-04-12")]).warnings.length, 0);
  assert.match(combineSides([side("1994-04-12")]).warnings[0], /license number/);
});
