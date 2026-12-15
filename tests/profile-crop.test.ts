import { test } from "node:test";
import assert from "node:assert/strict";
import {
  clampCrop,
  cropAtZoomLevel,
  initialCrop,
  maxCropSize,
  panCrop,
  zoomCrop,
  zoomLevel,
} from "../src/lib/customers/profile-crop";

const LICENSE = { w: 1000, h: 630 };
const inside = (r: { x: number; y: number; size: number }, img = LICENSE) =>
  r.x >= 0 && r.y >= 0 && r.x + r.size <= img.w + 1e-9 && r.y + r.size <= img.h + 1e-9;

test("crop never hangs off the photo (the old circle ran past the bottom edge)", () => {
  assert.ok(inside(clampCrop({ x: 50, y: 500, size: 300 }, LICENSE)));
  assert.ok(inside(clampCrop({ x: -40, y: -40, size: 5000 }, LICENSE)));
  assert.equal(clampCrop({ x: 0, y: 0, size: 5000 }, LICENSE).size, maxCropSize(LICENSE));
});

test("dragging moves the crop the opposite way and stops at the edges", () => {
  const r = { x: 200, y: 100, size: 300 };
  const moved = panCrop(r, 30, 0, 300, LICENSE); // drag photo right by 30px in a 300px box
  assert.equal(moved.x, 170);
  assert.ok(inside(panCrop(r, 0, -10000, 300, LICENSE)));
});

test("zoom keeps the anchor point still and stays in bounds", () => {
  const r = { x: 200, y: 100, size: 400 };
  const z = zoomCrop(r, 2, LICENSE, 0.5, 0.5);
  assert.equal(z.size, 200);
  assert.equal(z.x + z.size / 2, r.x + r.size / 2);
  assert.ok(inside(zoomCrop({ x: 600, y: 230, size: 400 }, 0.1, LICENSE)));
});

test("zoom slider round-trips", () => {
  const r = { x: 100, y: 100, size: 250 };
  const lvl = zoomLevel(r, LICENSE);
  const back = cropAtZoomLevel(r, lvl, LICENSE);
  assert.ok(Math.abs(back.size - 250) < 1e-6);
  assert.equal(cropAtZoomLevel(r, 0, LICENSE).size, maxCropSize(LICENSE));
});

test("starts on a detected face, else on the license portrait", () => {
  const face = initialCrop(LICENSE, { face: { x: 100, y: 300, width: 120, height: 150 } });
  assert.ok(inside(face));
  assert.ok(face.x <= 100 && face.x + face.size >= 220);
  const lic = initialCrop(LICENSE, { license: true });
  assert.ok(inside(lic));
  assert.ok(lic.x + lic.size / 2 < LICENSE.w / 2, "portrait is on the left of a license");
});
