/**
 * Finds the portrait on a flattened license, for the profile picture. A small typed port of pico
 * (Nenad Markus, MIT licence); the trained data is public/id-scan/facefinder.bin.
 */
import { clampCrop, type CropRect, type FaceBox } from "@/lib/customers/profile-crop";
import type { RgbaImage } from "./card-flatten";

export interface FaceModel { depth: number; trees: number; codes: Int8Array; leaves: Float32Array; limits: Float32Array }

export function loadFaceModel(buffer: ArrayBuffer): FaceModel {
  const view = new DataView(buffer);
  const depth = view.getInt32(8, true), trees = view.getInt32(12, true);
  const leafCount = 2 ** depth;
  const codes = new Int8Array(trees * 4 * leafCount);
  const leaves = new Float32Array(trees * leafCount), limits = new Float32Array(trees);
  let p = 16;
  for (let t = 0; t < trees; t++) {
    codes.set(new Int8Array(buffer, p, 4 * leafCount - 4), t * 4 * leafCount + 4);
    p += 4 * leafCount - 4;
    for (let i = 0; i < leafCount; i++, p += 4) leaves[t * leafCount + i] = view.getFloat32(p, true);
    limits[t] = view.getFloat32(p, true);
    p += 4;
  }
  return { depth, trees, codes, leaves, limits };
}

function faceness(m: FaceModel, px: Uint8Array, stride: number, row: number, col: number, size: number): number {
  const r = row * 256, c = col * 256, leafCount = 2 ** m.depth;
  let total = 0;
  for (let t = 0; t < m.trees; t++) {
    const root = t * 4 * leafCount;
    let i = 1;
    for (let d = 0; d < m.depth; d++) {
      const k = root + 4 * i;
      const a = px[((r + m.codes[k] * size) >> 8) * stride + ((c + m.codes[k + 1] * size) >> 8)];
      const b = px[((r + m.codes[k + 2] * size) >> 8) * stride + ((c + m.codes[k + 3] * size) >> 8)];
      i = 2 * i + (a <= b ? 1 : 0);
    }
    total += m.leaves[leafCount * t + i - leafCount];
    if (total <= m.limits[t]) return -1;
  }
  return total - m.limits[m.trees - 1];
}

/** The main portrait (not the small ghost copy many states print), in card pixels, or null. */
export function findPortrait(card: RgbaImage, model: FaceModel): (FaceBox & { score: number }) | null {
  const plain = searchFace(card, model, 1);
  if (plain && isMain(plain, card)) return plain;
  // A dark, contrasty portrait can hide its features; lift the shadows and look once more.
  const lifted = searchFace(card, model, 0.5);
  if (lifted && isMain(lifted, card)) return lifted;
  const other = plain ?? lifted;
  if (!other || other.x + other.width / 2 < card.width / 2) return other;
  // Only the ghost copy was clear (a watermark can cover the eyes). The portrait's place hardly varies between cards.
  const size = Math.max(card.width, card.height) * 0.23, [cx, cy] = card.width > card.height ? [0.18, 0.6] : [0.29, 0.44];
  return { x: card.width * cx - size / 2, y: card.height * cy - size / 2, width: size, height: size, score: other.score };
}

/** U.S. cards print the portrait on the left, about twice the size of the ghost copy. */
const isMain = (f: FaceBox, card: RgbaImage) => f.width > Math.max(card.width, card.height) * 0.15 && f.x + f.width / 2 < card.width / 2;

function searchFace(card: RgbaImage, model: FaceModel, gamma: number): (FaceBox & { score: number }) | null {
  const w = card.width, h = card.height;
  const tone = Array.from({ length: 256 }, (_, v) => 255 * (v / 255) ** gamma);
  const px = new Uint8Array(w * h);
  for (let i = 0; i < px.length; i++) px[i] = tone[Math.floor((2 * card.data[i * 4] + 7 * card.data[i * 4 + 1] + card.data[i * 4 + 2]) / 10)];
  const hits: { r: number; c: number; s: number; q: number }[] = [];
  const short = Math.min(w, h);
  for (let s = short * 0.13; s <= short * 0.6; s *= 1.1) {
    const step = Math.max(2, Math.round(s * 0.07)), edge = Math.ceil(s / 2) + 1;
    for (let r = edge; r < h - edge; r += step) {
      for (let c = edge; c < w - edge; c += step) {
        const q = faceness(model, px, w, r, c, s);
        if (q > 0) hits.push({ r, c, s, q });
      }
    }
  }
  hits.sort((a, b) => b.q - a.q);
  const used = new Set<number>();
  let best: { r: number; c: number; s: number; q: number } | null = null, bestWeight = 0;
  for (let i = 0; i < hits.length; i++) {
    if (used.has(i)) continue;
    let r = 0, c = 0, s = 0, q = 0, n = 0;
    for (let j = i; j < hits.length; j++) {
      const a = hits[i], b = hits[j];
      const oy = Math.max(0, Math.min(a.r + a.s / 2, b.r + b.s / 2) - Math.max(a.r - a.s / 2, b.r - b.s / 2));
      const ox = Math.max(0, Math.min(a.c + a.s / 2, b.c + b.s / 2) - Math.max(a.c - a.s / 2, b.c - b.s / 2));
      if ((ox * oy) / (a.s * a.s + b.s * b.s - ox * oy) <= 0.2) continue;
      used.add(j);
      r += b.r; c += b.c; s += b.s; q += b.q; n++;
    }
    const group = { r: r / n, c: c / n, s: s / n, q };
    // Weight by size and side so the full portrait beats the ghost copy.
    const weight = group.q * group.s * group.s * (group.c < w / 2 ? 1 : 0.25);
    if (q > 12 && weight > bestWeight) { best = group; bestWeight = weight; }
  }
  return best && { x: best.c - best.s / 2, y: best.r - best.s / 2, width: best.s, height: best.s, score: best.q };
}

/** Head and shoulders around the face, tight enough to leave the printed details out. */
export function portraitSquare(card: { width: number; height: number }, face: FaceBox): CropRect {
  const size = face.width * 1.5;
  return clampCrop(
    { size, x: face.x + face.width / 2 - size / 2, y: face.y + face.height / 2 - size * 0.52 },
    { w: card.width, h: card.height },
  );
}
