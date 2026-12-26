import { test } from "node:test";
import assert from "node:assert/strict";
import { CARD_RATIO, detectCard, flattenCard, quadRatio, rotateQuarter, type Point, type RgbaImage } from "../src/lib/license/card-flatten";

/** A plain card (white, dark header, a few print bars) drawn into a photo at the given corners. */
function photo(w: number, h: number, corners: Point[], table: [number, number, number]): RgbaImage {
  const data = new Uint8ClampedArray(w * h * 4);
  let seed = 11;
  const noise = () => { seed = (seed * 1103515245 + 12345) & 0x7fffffff; return (seed / 0x7fffffff - 0.5) * 12; };
  const [a, b, c, d] = corners;
  const cross = (p: Point, q: Point, x: number, y: number) => (q.x - p.x) * (y - p.y) - (q.y - p.y) * (x - p.x);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const i = (y * w + x) * 4, n = noise();
      let px = table;
      if (cross(a, b, x, y) >= 0 && cross(b, c, x, y) >= 0 && cross(c, d, x, y) >= 0 && cross(d, a, x, y) >= 0) {
        // Rough position on the card, good enough for artwork.
        const v = cross(a, b, x, y) / (cross(a, b, x, y) + cross(c, d, x, y));
        const u = cross(d, a, x, y) / (cross(d, a, x, y) + cross(b, c, x, y));
        px = v < 0.15 ? [60, 90, 160] : u > 0.4 && u < 0.8 && Math.floor(v * 14) % 2 === 0 ? [40, 40, 40] : u > 0.05 && u < 0.3 && v > 0.3 && v < 0.85 ? [90, 80, 75] : [232, 234, 238];
      }
      data[i] = px[0] + n; data[i + 1] = px[1] + n; data[i + 2] = px[2] + n; data[i + 3] = 255;
    }
  }
  return { data, width: w, height: h };
}

function turned(cx: number, cy: number, long: number, degrees: number, tilt = 0): Point[] {
  const t = (degrees * Math.PI) / 180, w = long / 2, h = long / CARD_RATIO / 2;
  return [[-w, -h - tilt], [w, -h + tilt], [w, h - tilt], [-w, h + tilt]].map(([x, y]) => ({ x: cx + x * Math.cos(t) - y * Math.sin(t), y: cy + x * Math.sin(t) + y * Math.cos(t) }));
}

const worst = (found: Point[], real: Point[]) => Math.max(...real.map((p) => Math.min(...found.map((q) => Math.hypot(p.x - q.x, p.y - q.y)))));

test("finds the card's corners when it is straight, turned, tilted or on its side", () => {
  const cases: [Point[], [number, number, number]][] = [
    [turned(400, 300, 520, 0), [70, 50, 40]],
    [turned(400, 300, 480, 18), [120, 120, 120]],
    [turned(400, 300, 480, -24, 14), [205, 195, 175]],
    [turned(400, 300, 400, 88), [30, 30, 32]],
  ];
  for (const [corners, table] of cases) {
    const found = detectCard(photo(800, 600, corners, table));
    assert.ok(found, JSON.stringify(corners));
    assert.ok(worst(found.quad, corners) < 16, `off by ${worst(found.quad, corners)}`);
    assert.ok(Math.abs(quadRatio(found.quad) - CARD_RATIO) < 0.2);
  }
});

test("ignores the black bars of a phone screenshot", () => {
  const inner = photo(400, 400, turned(200, 200, 330, 4), [180, 165, 140]);
  const data = new Uint8ClampedArray(400 * 900 * 4);
  for (let i = 3; i < data.length; i += 4) data[i] = 255;
  data.set(inner.data, 250 * 400 * 4);
  const found = detectCard({ data, width: 400, height: 900 });
  assert.ok(found);
  assert.ok(worst(found.quad, turned(200, 450, 330, 4)) < 12);
});

test("returns null for a photo with no card", () => {
  assert.equal(detectCard(photo(400, 300, turned(-900, -900, 50, 0), [120, 110, 100])), null);
});

test("flattening gives an evenly proportioned card, upright for upright ones", () => {
  const corners = turned(400, 300, 500, 15, 10);
  const img = photo(800, 600, corners, [60, 50, 40]);
  const wide = flattenCard(img, corners as [Point, Point, Point, Point], 800);
  assert.equal(wide.width, 800);
  assert.ok(Math.abs(wide.width / wide.height - CARD_RATIO) < 0.01);
  // Header bar runs the full width at the top; the lower right is plain card.
  const at = (x: number, y: number) => wide.data[(y * wide.width + x) * 4];
  assert.ok(at(60, 25) < 110 && at(740, 25) < 110);
  assert.ok(at(740, 300) > 190 && at(780, 480) > 190);
  const [a, b, c, d] = corners;
  assert.ok(flattenCard(img, [d, a, b, c], 800).height === 800);
});

test("quarter turns go clockwise and come back round", () => {
  const img: RgbaImage = { data: new Uint8ClampedArray([1, 1, 1, 255, 2, 2, 2, 255]), width: 2, height: 1 };
  const once = rotateQuarter(img, 1);
  assert.deepEqual([once.width, once.height, once.data[0], once.data[4]], [1, 2, 1, 2]);
  assert.equal(rotateQuarter(img, 2).data[0], 2);
  assert.deepEqual([...rotateQuarter(rotateQuarter(img, 3), 1).data], [...img.data]);
});
