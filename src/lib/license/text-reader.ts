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

interface Box { x: number; y: number; w: number; h: number }

async function findLines(img: RgbaImage, m: TextModels): Promise<Box[]> {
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

async function readLine(img: RgbaImage, box: Box, m: TextModels, reader: number): Promise<{ text: string; score: number }> {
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
  let text = "", last = 0, sum = 0, count = 0;
  for (let t = 0; t < steps; t++) {
    let best = 0, p = -1;
    for (let c = 0; c < classes; c++) if (probs[t * classes + c] > p) { p = probs[t * classes + c]; best = c; }
    if (best !== 0 && best !== last) {
      text += best - 1 < characters.length ? characters[best - 1] : " ";
      sum += p; count++;
    }
    last = best;
  }
  return { text: text.trim(), score: count ? sum / count : 0 };
}

/** Lines of text on the card, top to bottom, once per requested line reader. */
export async function readCardText(card: RgbaImage, m: TextModels, readers: number[]): Promise<TextLine[][]> {
  const boxes = await findLines(card, m);
  await m.pause?.();
  const out: TextLine[][] = readers.map(() => []);
  for (const box of boxes) {
    if (box.w < box.h * 0.6) continue; // print running up the side of the card
    for (const [i, reader] of readers.entries()) {
      const { text, score } = await readLine(card, box, m, reader);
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
