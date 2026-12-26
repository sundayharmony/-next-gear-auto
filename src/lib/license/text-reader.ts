/**
 * Reads the printed text on a flattened card with small open models (PP-OCRv4 mobile: one finds
 * lines of text, the others read each line and later vote on it). Runs entirely on the staff member's device: the photo is
 * never sent anywhere. Pure code around an injected runtime, so tests use the same path as the page.
 */
import { shrinkTo, type RgbaImage } from "./card-flatten";

export interface TextLine {
  text: string;
  /** Average certainty of the characters, 0..1. */
  score: number;
  /** Position on the card, in card pixels. */
  x: number; y: number; w: number; h: number;
}

interface OrtTensor { data: unknown; dims: readonly number[] }
export interface OrtSession {
  inputNames: readonly string[];
  outputNames: readonly string[];
  run(feeds: Record<string, OrtTensor>): Promise<Record<string, OrtTensor>>;
}
export interface TextModels {
  detect: OrtSession;
  /** Line readers, each with its character list (without the leading blank and trailing space). */
  readers: { session: OrtSession; characters: string[] }[];
  /** Lets the page repaint between lines; the reading itself blocks. */
  pause?: () => Promise<void>;
  tensor: (data: Float32Array, dims: number[]) => OrtTensor;
}

const DETECT_LONG_SIDE = 1280;
const LINE_HEIGHT = 48;
/** Which of `readers` is which. English keeps the spaces between words and is the quicker one. */
export const GENERAL = 0;
export const ENGLISH = 1;

function resizeInto(img: RgbaImage, sx: number, sy: number, sw: number, sh: number, w: number, h: number, put: (o: number, r: number, g: number, b: number) => void) {
  for (let y = 0; y < h; y++) {
    const fy = Math.min(img.height - 1, Math.max(0, sy + ((y + 0.5) * sh) / h - 0.5));
    const y0 = Math.floor(fy), y1 = Math.min(img.height - 1, y0 + 1), ay = fy - y0;
    for (let x = 0; x < w; x++) {
      const fx = Math.min(img.width - 1, Math.max(0, sx + ((x + 0.5) * sw) / w - 0.5));
      const x0 = Math.floor(fx), x1 = Math.min(img.width - 1, x0 + 1), ax = fx - x0;
      const a = (y0 * img.width + x0) * 4, b = (y0 * img.width + x1) * 4, c = (y1 * img.width + x0) * 4, d = (y1 * img.width + x1) * 4;
      const at = (k: number) => (img.data[a + k] * (1 - ax) + img.data[b + k] * ax) * (1 - ay) + (img.data[c + k] * (1 - ax) + img.data[d + k] * ax) * ay;
      put(y * w + x, at(0), at(1), at(2));
    }
  }
}

export interface Box { x: number; y: number; w: number; h: number }

export async function findLines(img: RgbaImage, m: TextModels): Promise<Box[]> {
  const scale = DETECT_LONG_SIDE / Math.max(img.width, img.height);
  const w = Math.max(32, Math.round((img.width * scale) / 32) * 32), h = Math.max(32, Math.round((img.height * scale) / 32) * 32);
  const input = new Float32Array(3 * w * h);
  const n = w * h;
  resizeInto(img, 0, 0, img.width, img.height, w, h, (o, r, g, b) => {
    input[o] = (b / 255 - 0.485) / 0.229;
    input[n + o] = (g / 255 - 0.456) / 0.224;
    input[2 * n + o] = (r / 255 - 0.406) / 0.225;
  });
  const out = await m.detect.run({ [m.detect.inputNames[0]]: m.tensor(input, [1, 3, h, w]) });
  const prob = out[m.detect.outputNames[0]].data as Float32Array;
  const seen = new Uint8Array(n);
  const boxes: Box[] = [];
  const stack: number[] = [];
  for (let start = 0; start < n; start++) {
    if (seen[start] || prob[start] <= 0.3) continue;
    seen[start] = 1;
    stack.push(start);
    let x0 = w, x1 = 0, y0 = h, y1 = 0, sum = 0, count = 0;
    while (stack.length) {
      const i = stack.pop()!;
      const x = i % w, y = (i - x) / w;
      x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y);
      sum += prob[i]; count++;
      const visit = (j: number) => { if (!seen[j] && prob[j] > 0.3) { seen[j] = 1; stack.push(j); } };
      if (x > 0) visit(i - 1);
      if (x < w - 1) visit(i + 1);
      if (y > 0) visit(i - w);
      if (y < h - 1) visit(i + w);
    }
    const bw = x1 - x0 + 1, bh = y1 - y0 + 1;
    if (count < 12 || bh < 4 || sum / count < 0.5) continue;
    // The model marks a shrunken core of each line; grow it back to the full print.
    const grow = ((bw * bh) / (2 * (bw + bh))) * 1.4;
    const sx = img.width / w, sy = img.height / h;
    const bx = Math.max(0, (x0 - grow) * sx), by = Math.max(0, (y0 - grow) * sy);
    boxes.push({ x: bx, y: by, w: Math.min(img.width, (x1 + 1 + grow) * sx) - bx, h: Math.min(img.height, (y1 + 1 + grow) * sy) - by });
  }
  return boxes;
}

/**
 * Where the blank gaps between words sit in a line, as 0..1 across it. The line readers often drop
 * spaces ("KYKAMARR"), but the paper keeps them: on real licenses the gap between two words is at
 * least 0.39 of the letter height and the widest gap inside a word is about 0.33.
 */
export function wordGaps(img: RgbaImage, box: Box): number[] {
  const x0 = Math.floor(box.x), y0 = Math.floor(box.y);
  const w = Math.min(img.width - x0, Math.floor(box.w)), h = Math.min(img.height - y0, Math.floor(box.h));
  if (w < 20 || h < 10) return [];
  const gray = new Float32Array(w * h);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const i = ((y0 + y) * img.width + x0 + x) * 4;
      gray[y * w + x] = img.data[i] * 0.3 + img.data[i + 1] * 0.55 + img.data[i + 2] * 0.15;
    }
  }
  // Paper and ink levels around each part of the line, so a shadow across the card does not matter.
  const ink = new Uint8Array(w * h);
  const block = Math.max(4, Math.round(h / 4));
  for (let bx = 0; bx < w; bx += block) {
    const near: number[] = [];
    for (let x = Math.max(0, bx - h); x < Math.min(w, bx + block + h); x += 2) for (let y = 0; y < h; y += 2) near.push(gray[y * w + x]);
    near.sort((a, b) => a - b);
    const paper = near[Math.floor(near.length * 0.7)], dark = near[Math.floor(near.length * 0.04)];
    const limit = paper - Math.max(25, paper - dark) * 0.5;
    for (let x = bx; x < Math.min(w, bx + block); x++) for (let y = 0; y < h; y++) if (gray[y * w + x] < limit) ink[y * w + x] = 1;
  }
  const rows = Array.from({ length: h }, (_, y) => { let n = 0; for (let x = 0; x < w; x++) n += ink[y * w + x]; return n; });
  const most = Math.max(...rows);
  if (most < 4) return [];
  let top = 0, bottom = h - 1;
  while (rows[top] < most * 0.3) top++;
  while (rows[bottom] < most * 0.3) bottom--;
  const tall = bottom - top + 1;
  const gaps: number[] = [];
  let from = -1;
  for (let x = 0; x < w; x++) {
    let n = 0;
    for (let y = top; y <= bottom; y++) n += ink[y * w + x];
    if (n <= tall * 0.06) { if (from < 0) from = x; continue; }
    if (from > 0 && (x - from) / tall >= 0.36) gaps.push((from + x) / 2 / w);
    from = -1;
  }
  return gaps;
}

/** Puts a space at each gap, between the two characters it separates. `at` is each character's centre. */
export function spaceOut(text: string, at: number[], gaps: number[]): string {
  const cut = new Set<number>();
  for (const g of gaps) {
    let best = -1, off = Infinity;
    for (let i = 1; i < at.length; i++) {
      const d = Math.abs((at[i - 1] + at[i]) / 2 - g);
      if (d < off) { off = d; best = i; }
    }
    // Printed digits stand apart, a 1 most of all, so two digits are never split.
    // A gap past the first or last character belongs to print the reader skipped, such as a field number.
    if (best > 0 && off < (at[best] - at[best - 1]) * 0.6 && /[A-Z0-9]/i.test(text[best - 1]) && /[A-Z0-9#]/i.test(text[best]) && !/^\d\d$/.test(text[best - 1] + text[best])) cut.add(best);
  }
  return [...text].map((c, i) => (cut.has(i) ? " " + c : c)).join("").replace(/ +/g, " ").trim();
}

async function readLine(img: RgbaImage, box: Box, gaps: number[], m: TextModels, reader: number): Promise<{ text: string; score: number }> {
  const w = Math.min(1600, Math.max(32, Math.round((box.w / box.h) * LINE_HEIGHT)));
  const n = w * LINE_HEIGHT;
  const input = new Float32Array(3 * n);
  resizeInto(img, box.x, box.y, box.w, box.h, w, LINE_HEIGHT, (o, r, g, b) => {
    input[o] = b / 127.5 - 1;
    input[n + o] = g / 127.5 - 1;
    input[2 * n + o] = r / 127.5 - 1;
  });
  const { session, characters } = m.readers[reader];
  const out = await session.run({ [session.inputNames[0]]: m.tensor(input, [1, 3, LINE_HEIGHT, w]) });
  const { data, dims } = out[session.outputNames[0]];
  const probs = data as Float32Array;
  const [, steps, classes] = dims;
  const at: number[] = [];
  let text = "", last = 0, sum = 0, count = 0;
  for (let t = 0; t < steps; t++) {
    let best = 0, p = -1;
    for (let c = 0; c < classes; c++) if (probs[t * classes + c] > p) { p = probs[t * classes + c]; best = c; }
    if (best !== 0 && best !== last) {
      text += best - 1 < characters.length ? characters[best - 1] : " ";
      at.push((t + 0.5) / steps);
      sum += p; count++;
    }
    last = best;
  }
  return { text: spaceOut(text, at, gaps), score: count ? sum / count : 0 };
}

/** Lines of text on the card, top to bottom, once per requested line reader. */
export async function readCardText(card: RgbaImage, m: TextModels, readers: number[]): Promise<TextLine[][]> {
  const boxes = await findLines(card, m);
  await m.pause?.();
  const out: TextLine[][] = readers.map(() => []);
  for (const box of boxes) {
    if (box.w < box.h * 0.6) continue; // print running up the side of the card
    const gaps = wordGaps(card, box);
    for (const [i, reader] of readers.entries()) {
      const { text, score } = await readLine(card, box, gaps, m, reader);
      if (text && score >= 0.5) out[i].push({ text, score, ...box });
    }
    await m.pause?.();
  }
  return out.map((lines) => lines.sort((a, b) => a.y + a.h / 2 - (b.y + b.h / 2)));
}

/** How much confident print a quick look finds; the right way up scores far higher than upside down. */
export async function uprightScore(card: RgbaImage, m: TextModels): Promise<number> {
  const [lines] = await readCardText(shrinkTo(card, 1100), m, [ENGLISH]);
  return lines.reduce((s, l) => s + (l.score > 0.8 ? l.text.replace(/[^A-Za-z0-9]/g, "").length * l.score : 0), 0);
}

/** Character order of the English line reader (PaddleOCR en_dict). */
export const ENGLISH_CHARACTERS =
  "0123456789:;<=>?@ABCDEFGHIJKLMNOPQRSTUVWXYZ[\\]^_`abcdefghijklmnopqrstuvwxyz{|}~!\"#$%&'()*+,-./ ";
