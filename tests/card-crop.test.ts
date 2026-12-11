import { test } from "node:test";
import assert from "node:assert/strict";
import { detectCardRect } from "../src/lib/license/card-crop";

function image(w: number, h: number, card: [number, number, number, number], bg = 40, fg = 200) {
  const g = new Uint8ClampedArray(w * h).fill(bg);
  for (let y = card[1]; y < card[3]; y++) for (let x = card[0]; x < card[2]; x++) g[y * w + x] = fg;
  return g;
}

test("finds a bright card on a dark table", () => {
  const r = detectCardRect(image(400, 300, [60, 70, 340, 250]), 400, 300)!;
  assert.ok(r);
  assert.ok(Math.abs(r.x - 0.15) < 0.04 && Math.abs(r.y - 70 / 300) < 0.04);
  assert.ok(Math.abs(r.w - 0.7) < 0.06);
});

test("returns null when the photo is already just the card or has no clear card", () => {
  assert.equal(detectCardRect(new Uint8ClampedArray(400 * 300).fill(120), 400, 300), null);
  assert.equal(detectCardRect(image(400, 300, [4, 4, 396, 296]), 400, 300), null);
});
