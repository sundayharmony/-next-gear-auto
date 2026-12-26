/**
 * Finds the ID card in a photo and straightens it: crops away the table, undoes rotation and
 * camera tilt, and returns a flat, evenly proportioned card. Pure math over pixel data with no
 * dependencies, so the browser and the tests run exactly the same code.
 *
 * How it works: find edges on a small copy, collect the strongest straight lines, try every
 * combination of four lines that could be a card, keep the one whose sides are best supported by
 * real edges, then refine each side on a larger copy before the perspective correction.
 */
export interface RgbaImage {
  data: Uint8ClampedArray;
  width: number;
  height: number;
}
export interface Point { x: number; y: number }
/** Corners in order around the card, starting from the one nearest the photo's top left. */
export type Quad = [Point, Point, Point, Point];

export interface CardDetection {
  quad: Quad;
  /** 0..1: how completely real edges line the four sides. */
  confidence: number;
}

/** ID-1 card (every U.S. license): 85.6 x 53.98 mm. */
export const CARD_RATIO = 85.6 / 53.98;
const DETECT_SIDE = 480;
const REFINE_SIDE = 1400;
const THETA_STEPS = 180;

interface Line { theta: number; rho: number; votes: number; border?: boolean }
interface EdgeMap { mag: Float32Array; dir: Float32Array; width: number; height: number; strong: number }

/** Box-average downscale; returns the same image when it is already small enough. */
export function shrinkTo(img: RgbaImage, maxSide: number): RgbaImage {
  const scale = maxSide / Math.max(img.width, img.height);
  if (scale >= 1) return img;
  const width = Math.max(1, Math.round(img.width * scale));
  const height = Math.max(1, Math.round(img.height * scale));
  const data = new Uint8ClampedArray(width * height * 4);
  for (let y = 0; y < height; y++) {
    const y0 = Math.floor((y * img.height) / height);
    const y1 = Math.max(y0 + 1, Math.floor(((y + 1) * img.height) / height));
    for (let x = 0; x < width; x++) {
      const x0 = Math.floor((x * img.width) / width);
      const x1 = Math.max(x0 + 1, Math.floor(((x + 1) * img.width) / width));
      let r = 0, g = 0, b = 0, n = 0;
      for (let yy = y0; yy < y1; yy++) {
        for (let xx = x0; xx < x1; xx++) {
          const i = (yy * img.width + xx) * 4;
          r += img.data[i]; g += img.data[i + 1]; b += img.data[i + 2]; n++;
        }
      }
      const o = (y * width + x) * 4;
      data[o] = r / n; data[o + 1] = g / n; data[o + 2] = b / n; data[o + 3] = 255;
    }
  }
  return { data, width, height };
}

/** Gradient size and direction, taking the strongest colour channel so a white card on cream still shows. */
function edgeMap(img: RgbaImage): EdgeMap {
  const { width: w, height: h } = img;
  const mag = new Float32Array(w * h);
  const dir = new Float32Array(w * h);
  const plane = new Float32Array(w * h);
  const tmp = new Float32Array(w * h);
  for (let c = 0; c < 3; c++) {
    for (let i = 0; i < w * h; i++) plane[i] = img.data[i * 4 + c];
    // 1-4-6-4-1 blur, both ways, quiets paper and fabric texture.
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        const o = y * w;
        const a = o + Math.max(0, x - 2), b = o + Math.max(0, x - 1), d = o + Math.min(w - 1, x + 1), e = o + Math.min(w - 1, x + 2);
        tmp[o + x] = (plane[a] + 4 * plane[b] + 6 * plane[o + x] + 4 * plane[d] + plane[e]) / 16;
      }
    }
    for (let y = 0; y < h; y++) {
      const a = Math.max(0, y - 2) * w, b = Math.max(0, y - 1) * w, o = y * w, d = Math.min(h - 1, y + 1) * w, e = Math.min(h - 1, y + 2) * w;
      for (let x = 0; x < w; x++) plane[o + x] = (tmp[a + x] + 4 * tmp[b + x] + 6 * tmp[o + x] + 4 * tmp[d + x] + tmp[e + x]) / 16;
    }
    for (let y = 1; y < h - 1; y++) {
      for (let x = 1; x < w - 1; x++) {
        const i = y * w + x;
        const gx = plane[i - w + 1] + 2 * plane[i + 1] + plane[i + w + 1] - plane[i - w - 1] - 2 * plane[i - 1] - plane[i + w - 1];
        const gy = plane[i + w - 1] + 2 * plane[i + w] + plane[i + w + 1] - plane[i - w - 1] - 2 * plane[i - w] - plane[i - w + 1];
        const m = Math.hypot(gx, gy);
        if (m > mag[i]) { mag[i] = m; dir[i] = Math.atan2(gy, gx); }
      }
    }
  }
  const sorted = Float32Array.from(mag).sort();
  // Judged against the photo's own texture, not its strongest print, so a pale card edge still counts.
  const strong = Math.max(14, Math.min(sorted[Math.floor(sorted.length * 0.86)], sorted[Math.floor(sorted.length * 0.3)] * 3.5));
  return { mag, dir, width: w, height: h, strong };
}

/** Thin edge pixels: strong, and the peak across their own gradient direction. */
function thinEdges(e: EdgeMap): number[] {
  const out: number[] = [];
  const { mag, dir, width: w, height: h, strong } = e;
  for (let y = 2; y < h - 2; y++) {
    for (let x = 2; x < w - 2; x++) {
      const i = y * w + x;
      if (mag[i] < strong) continue;
      const dx = Math.round(Math.cos(dir[i])), dy = Math.round(Math.sin(dir[i]));
      if (mag[i] >= mag[i + dy * w + dx] && mag[i] >= mag[i - dy * w - dx]) out.push(i);
    }
  }
  return out;
}

function houghLines(e: EdgeMap, edges: number[], max: number): Line[] {
  const { width: w, height: h, dir } = e;
  const diag = Math.ceil(Math.hypot(w, h));
  const rhos = 2 * diag + 1;
  const acc = new Float32Array(THETA_STEPS * rhos);
  const cos = Array.from({ length: THETA_STEPS }, (_, t) => Math.cos((t * Math.PI) / THETA_STEPS));
  const sin = Array.from({ length: THETA_STEPS }, (_, t) => Math.sin((t * Math.PI) / THETA_STEPS));
  for (const i of edges) {
    const x = i % w, y = (i - x) / w;
    // Each pixel votes only for lines close to its own direction, which keeps printed text quiet.
    const own = Math.round((dir[i] * THETA_STEPS) / Math.PI);
    for (let d = -6; d <= 6; d++) {
      const t = (((own + d) % THETA_STEPS) + THETA_STEPS) % THETA_STEPS;
      acc[t * rhos + Math.round(x * cos[t] + y * sin[t]) + diag] += 1;
    }
  }
  const lines: Line[] = [];
  const minVotes = Math.min(w, h) * 0.12;
  const candidates: { t: number; r: number; v: number }[] = [];
  for (let t = 0; t < THETA_STEPS; t++) {
    for (let r = 1; r < rhos - 1; r++) {
      const v = acc[t * rhos + r] + 0.5 * (acc[t * rhos + r - 1] + acc[t * rhos + r + 1]);
      if (v >= minVotes) candidates.push({ t, r, v });
    }
  }
  candidates.sort((a, b) => b.v - a.v);
  for (const c of candidates) {
    if (lines.length >= max) break;
    const theta = (c.t * Math.PI) / THETA_STEPS;
    const rho = c.r - diag;
    const near = lines.some((l) => {
      let dt = Math.abs(l.theta - theta);
      let dr = Math.abs(l.rho - rho);
      if (dt > Math.PI / 2) { dt = Math.PI - dt; dr = Math.abs(l.rho + rho); }
      return dt < 0.07 && dr < 6;
    });
    if (!near) lines.push({ theta, rho, votes: c.v });
  }
  return lines;
}

function intersect(a: Line, b: Line): Point | null {
  const det = Math.cos(a.theta) * Math.sin(b.theta) - Math.sin(a.theta) * Math.cos(b.theta);
  if (Math.abs(det) < 1e-6) return null;
  return {
    x: (a.rho * Math.sin(b.theta) - b.rho * Math.sin(a.theta)) / det,
    y: (b.rho * Math.cos(a.theta) - a.rho * Math.cos(b.theta)) / det,
  };
}

const dist = (a: Point, b: Point) => Math.hypot(a.x - b.x, a.y - b.y);
const angleGap = (a: number, b: number) => {
  const d = Math.abs(a - b) % Math.PI;
  return Math.min(d, Math.PI - d);
};

/**
 * How well a side is backed by the photo. `share`: how much of it has a matching edge underneath.
 * `crisp`: how sharp that edge is, which tells the card's own edge from the soft shadow beside it.
 */
function sideSupport(e: EdgeMap, a: Point, b: Point, border: boolean): { share: number; crisp: number } {
  const n = Math.max(12, Math.round(dist(a, b) / 3));
  const normal = Math.atan2(b.x - a.x, -(b.y - a.y));
  const nx = Math.cos(normal), ny = Math.sin(normal);
  let hit = 0, seen = 0, sharp = 0;
  // Skip the ends: card corners are rounded.
  for (let k = 1; k < n - 1; k++) {
    const t = 0.05 + (0.9 * k) / n;
    const px = a.x + (b.x - a.x) * t, py = a.y + (b.y - a.y) * t;
    seen++;
    let top = 0;
    for (let d = -2; d <= 2; d++) {
      const x = Math.round(px + nx * d), y = Math.round(py + ny * d);
      if (x < 1 || y < 1 || x >= e.width - 1 || y >= e.height - 1) continue;
      const i = y * e.width + x;
      if (e.mag[i] > top && e.mag[i] >= e.strong * 0.6 && angleGap(e.dir[i], normal) < 0.3) top = e.mag[i];
    }
    if (top) { hit++; sharp += Math.min(1, top / (e.strong * 5)); }
  }
  const s = seen ? hit / seen : 0;
  // A side cut off by the edge of the photo has no edge to find; allow it at a reduced score.
  return { share: border ? Math.max(s, 0.5) : s, crisp: seen ? sharp / seen : 0 };
}

/** How busy the strip just outside a side is, 0..1. Outside a real card edge there is only table. */
function outsideTexture(e: EdgeMap, a: Point, b: Point, center: Point): number {
  let nx = -(b.y - a.y), ny = b.x - a.x;
  const len = Math.hypot(nx, ny) || 1;
  nx /= len; ny /= len;
  if ((center.x - a.x) * nx + (center.y - a.y) * ny > 0) { nx = -nx; ny = -ny; }
  let busy = 0, seen = 0;
  const n = Math.max(12, Math.round(len / 4));
  for (let k = 0; k <= n; k++) {
    const t = 0.08 + (0.84 * k) / n;
    for (let d = 5; d <= 11; d += 2) {
      const x = Math.round(a.x + (b.x - a.x) * t + nx * d), y = Math.round(a.y + (b.y - a.y) * t + ny * d);
      if (x < 1 || y < 1 || x >= e.width - 1 || y >= e.height - 1) continue;
      seen++;
      if (e.mag[y * e.width + x] >= e.strong * 0.6) busy++;
    }
  }
  return seen ? busy / seen : 0;
}

function area(q: Point[]): number {
  let s = 0;
  for (let i = 0; i < q.length; i++) {
    const a = q[i], b = q[(i + 1) % q.length];
    s += a.x * b.y - b.x * a.y;
  }
  return s / 2;
}

/** Clockwise on screen, starting with the corner nearest the top left. */
export function orderQuad(points: Point[]): Quad {
  const cx = points.reduce((s, p) => s + p.x, 0) / 4, cy = points.reduce((s, p) => s + p.y, 0) / 4;
  const sorted = [...points].sort((a, b) => Math.atan2(a.y - cy, a.x - cx) - Math.atan2(b.y - cy, b.x - cx));
  let first = 0;
  for (let i = 1; i < 4; i++) if (sorted[i].x + sorted[i].y < sorted[first].x + sorted[first].y) first = i;
  return [0, 1, 2, 3].map((i) => sorted[(first + i) % 4]) as Quad;
}

/** Long side over short side, averaging opposite sides. */
export function quadRatio(q: Quad): number {
  const a = (dist(q[0], q[1]) + dist(q[2], q[3])) / 2, b = (dist(q[1], q[2]) + dist(q[3], q[0])) / 2;
  return Math.max(a, b) / Math.max(1, Math.min(a, b));
}

/** Slides each side onto the real card edge using a larger copy, then recomputes the corners. */
function refineQuad(img: RgbaImage, quad: Quad): Quad {
  const e = edgeMap(img);
  const reach = Math.max(4, Math.round(Math.max(img.width, img.height) * 0.006));
  const lines: Line[] = [];
  for (let s = 0; s < 4; s++) {
    const a = quad[s], b = quad[(s + 1) % 4];
    const len = dist(a, b);
    const normal = Math.atan2(b.x - a.x, -(b.y - a.y));
    const nx = Math.cos(normal), ny = Math.sin(normal);
    let pts: Point[] = [];
    const n = Math.max(20, Math.round(len / 6));
    for (let k = 0; k <= n; k++) {
      const t = 0.07 + (0.86 * k) / n;
      const px = a.x + (b.x - a.x) * t, py = a.y + (b.y - a.y) * t;
      let best = 0, at: Point | null = null;
      for (let d = -reach; d <= reach; d++) {
        const x = Math.round(px + nx * d), y = Math.round(py + ny * d);
        if (x < 1 || y < 1 || x >= img.width - 1 || y >= img.height - 1) continue;
        const i = y * img.width + x;
        if (angleGap(e.dir[i], normal) > 0.3) continue;
        const m = e.mag[i] * (1 - Math.abs(d) / (reach * 3));
        if (m > best) { best = m; at = { x: px + nx * d, y: py + ny * d }; }
      }
      if (at && best > 10) pts.push(at);
    }
    const base: Line = { theta: normal, rho: a.x * nx + a.y * ny, votes: 0 };
    let line = base;
    for (let pass = 0; pass < 3 && pts.length >= 8; pass++) {
      const mx = pts.reduce((v, p) => v + p.x, 0) / pts.length, my = pts.reduce((v, p) => v + p.y, 0) / pts.length;
      let xx = 0, xy = 0, yy = 0;
      for (const p of pts) { xx += (p.x - mx) ** 2; xy += (p.x - mx) * (p.y - my); yy += (p.y - my) ** 2; }
      const along = 0.5 * Math.atan2(2 * xy, xx - yy);
      const theta = along + Math.PI / 2;
      line = { theta, rho: mx * Math.cos(theta) + my * Math.sin(theta), votes: 0 };
      const off = (p: Point) => Math.abs(p.x * Math.cos(theta) + p.y * Math.sin(theta) - line.rho);
      const errs = pts.map(off).sort((p, q) => p - q);
      const limit = Math.max(1.2, errs[Math.floor(errs.length / 2)] * 2.5);
      pts = pts.filter((p) => off(p) <= limit);
    }
    lines.push(angleGap(line.theta, base.theta) < 0.06 ? line : base);
  }
  const corners = [3, 0, 1, 2].map((i) => intersect(lines[i], lines[(i + 1) % 4]));
  if (corners.some((c) => !c)) return quad;
  const refined = corners as Quad;
  const moved = Math.max(...refined.map((p, i) => dist(p, quad[i])));
  return moved <= reach * 4 ? refined : quad;
}

/** Screenshots have flat bars above and below the photo; this is the part between them. */
function withoutBars(img: RgbaImage): { x: number; y: number; w: number; h: number } {
  const flat = (n: number, at: (k: number) => number) => {
    let lo = 255, hi = 0;
    for (let k = 0; k < n; k += Math.max(1, Math.floor(n / 200))) {
      const i = at(k) * 4;
      const v = (img.data[i] + img.data[i + 1] + img.data[i + 2]) / 3;
      lo = Math.min(lo, v); hi = Math.max(hi, v);
    }
    return hi - lo <= 6;
  };
  const row = (y: number) => flat(img.width, (k) => y * img.width + k);
  const col = (x: number) => flat(img.height, (k) => k * img.width + x);
  let top = 0, bottom = img.height, left = 0, right = img.width;
  while (top < bottom && row(top)) top++;
  while (bottom > top && row(bottom - 1)) bottom--;
  while (left < right && col(left)) left++;
  while (right > left && col(right - 1)) right--;
  if (bottom - top < img.height * 0.15 || right - left < img.width * 0.15) return { x: 0, y: 0, w: img.width, h: img.height };
  return { x: left, y: top, w: right - left, h: bottom - top };
}

function cutOut(img: RgbaImage, r: { x: number; y: number; w: number; h: number }): RgbaImage {
  if (r.w === img.width && r.h === img.height) return img;
  const data = new Uint8ClampedArray(r.w * r.h * 4);
  for (let y = 0; y < r.h; y++) {
    const from = ((r.y + y) * img.width + r.x) * 4;
    data.set(img.data.subarray(from, from + r.w * 4), y * r.w * 4);
  }
  return { data, width: r.w, height: r.h };
}

/** The card's four corners in the photo's own pixels, or null when no card outline is clear. */
export function detectCard(photo: RgbaImage): CardDetection | null {
  const part = withoutBars(photo);
  const found = detectInside(cutOut(photo, part));
  return found && { ...found, quad: found.quad.map((p) => ({ x: p.x + part.x, y: p.y + part.y })) as Quad };
}

function detectInside(photo: RgbaImage): CardDetection | null {
  const small = shrinkTo(photo, DETECT_SIDE);
  const { width: w, height: h } = small;
  if (w < 40 || h < 40) return null;
  const e = edgeMap(small);
  const lines = houghLines(e, thinEdges(e), 36);
  lines.push(
    { theta: 0, rho: 1, votes: 0, border: true }, { theta: 0, rho: w - 2, votes: 0, border: true },
    { theta: Math.PI / 2, rho: 1, votes: 0, border: true }, { theta: Math.PI / 2, rho: h - 2, votes: 0, border: true },
  );

  const pairs: [Line, Line][] = [];
  for (let i = 0; i < lines.length; i++) {
    for (let j = i + 1; j < lines.length; j++) {
      if (angleGap(lines[i].theta, lines[j].theta) < 0.3) pairs.push([lines[i], lines[j]]);
    }
  }
  const slack = Math.max(w, h) * 0.04;
  const inside = (p: Point | null): p is Point => Boolean(p && p.x >= -slack && p.y >= -slack && p.x <= w + slack && p.y <= h + slack);
  let best: { quad: Quad; score: number; confidence: number } | null = null;
  for (let i = 0; i < pairs.length; i++) {
    for (let j = i + 1; j < pairs.length; j++) {
      const [a, b] = pairs[i], [c, d] = pairs[j];
      if (angleGap(a.theta, c.theta) < 1.05) continue;
      const borders = [a, b, c, d].filter((l) => l.border).length;
      if (borders > 1) continue;
      const p = [intersect(a, c), intersect(c, b), intersect(b, d), intersect(d, a)];
      if (!p.every(inside)) continue;
      const quad = p as Quad;
      const share = Math.abs(area(quad)) / (w * h);
      if (share < 0.06) continue;
      const ratio = quadRatio(quad);
      if (ratio < 1.32 || ratio > 1.95) continue;
      const sides = [dist(quad[0], quad[1]), dist(quad[1], quad[2]), dist(quad[2], quad[3]), dist(quad[3], quad[0])];
      if (Math.min(sides[0], sides[2]) / Math.max(sides[0], sides[2]) < 0.65) continue;
      if (Math.min(sides[1], sides[3]) / Math.max(sides[1], sides[3]) < 0.65) continue;
      const lineOf = [c, b, d, a];
      let min = 1, sum = 0, crisp = 0;
      for (let s = 0; s < 4 && min >= 0.35; s++) {
        const v = sideSupport(e, quad[s], quad[(s + 1) % 4], Boolean(lineOf[s].border));
        min = Math.min(min, v.share);
        sum += v.share;
        crisp += v.crisp / 4;
      }
      if (min < 0.35) continue;
      const support = sum / 4;
      const center = { x: (quad[0].x + quad[2].x) / 2, y: (quad[0].y + quad[2].y) / 2 };
      let busy = 0;
      for (let s = 0; s < 4; s++) busy += outsideTexture(e, quad[s], quad[(s + 1) % 4], center) / 4;
      const shape = Math.max(0, 1 - Math.abs(Math.log(ratio / CARD_RATIO)) * 3);
      // The card outline encloses its own artwork, so between equal fits the larger one wins.
      const score = support * 0.55 + min * 0.2 + shape * 0.25 + Math.sqrt(share) * 0.35 + crisp * 0.4 - busy * 0.6 - borders * 0.12;
      if (!best || score > best.score) best = { quad: orderQuad(quad), score, confidence: support * 0.6 + min * 0.4 };
    }
  }
  if (!best || best.confidence < 0.5) return null;

  const mid = shrinkTo(photo, REFINE_SIDE);
  const up = mid.width / w;
  const refined = refineQuad(mid, best.quad.map((p) => ({ x: p.x * up, y: p.y * up })) as Quad);
  const full = photo.width / mid.width;
  return { quad: refined.map((p) => ({ x: p.x * full, y: p.y * full })) as Quad, confidence: best.confidence };
}

/** 3x3 matrix taking the unit square's corners to the quad. */
function squareToQuad(q: Quad): number[] {
  const [p0, p1, p2, p3] = q;
  const sx = p0.x - p1.x + p2.x - p3.x, sy = p0.y - p1.y + p2.y - p3.y;
  const dx1 = p1.x - p2.x, dx2 = p3.x - p2.x, dy1 = p1.y - p2.y, dy2 = p3.y - p2.y;
  const det = dx1 * dy2 - dx2 * dy1 || 1e-9;
  const g = (sx * dy2 - dx2 * sy) / det, h = (dx1 * sy - sx * dy1) / det;
  return [p1.x - p0.x + g * p1.x, p3.x - p0.x + h * p3.x, p0.x, p1.y - p0.y + g * p1.y, p3.y - p0.y + h * p3.y, p0.y, g, h, 1];
}

/** Redraws the quad as a straight-on card. Wide cards come out wide, upright (under-21) ones upright. */
export function flattenCard(photo: RgbaImage, quad: Quad, longSide = 1600): RgbaImage {
  const across = (dist(quad[0], quad[1]) + dist(quad[2], quad[3])) / 2;
  const down = (dist(quad[1], quad[2]) + dist(quad[3], quad[0])) / 2;
  const short = Math.round(longSide / CARD_RATIO);
  const width = across >= down ? longSide : short, height = across >= down ? short : longSide;
  // Average first when the photo is much larger than the output, so thin print does not break up.
  const factor = Math.max(across, down) / longSide;
  let src = photo, scale = 1;
  if (factor > 1.5) {
    src = shrinkTo(photo, Math.max(photo.width, photo.height) / factor);
    scale = src.width / photo.width;
  }
  const m = squareToQuad(quad.map((p) => ({ x: p.x * scale, y: p.y * scale })) as Quad);
  const data = new Uint8ClampedArray(width * height * 4);
  for (let y = 0; y < height; y++) {
    const v = (y + 0.5) / height;
    for (let x = 0; x < width; x++) {
      const u = (x + 0.5) / width;
      const z = m[6] * u + m[7] * v + 1;
      const fx = Math.min(src.width - 1.001, Math.max(0, (m[0] * u + m[1] * v + m[2]) / z - 0.5));
      const fy = Math.min(src.height - 1.001, Math.max(0, (m[3] * u + m[4] * v + m[5]) / z - 0.5));
      const x0 = Math.floor(fx), y0 = Math.floor(fy), ax = fx - x0, ay = fy - y0;
      const i = (y0 * src.width + x0) * 4, j = i + src.width * 4, o = (y * width + x) * 4;
      for (let c = 0; c < 3; c++) {
        data[o + c] = (src.data[i + c] * (1 - ax) + src.data[i + 4 + c] * ax) * (1 - ay) + (src.data[j + c] * (1 - ax) + src.data[j + 4 + c] * ax) * ay;
      }
      data[o + 3] = 255;
    }
  }
  return { data, width, height };
}

/** Turns an image clockwise by quarter turns. */
export function rotateQuarter(img: RgbaImage, turns: number): RgbaImage {
  const t = ((turns % 4) + 4) % 4;
  if (t === 0) return img;
  const { width: w, height: h } = img;
  const src = new Uint32Array(img.data.buffer, img.data.byteOffset, w * h);
  const out = new Uint32Array(w * h);
  const W = t === 2 ? w : h, H = t === 2 ? h : w;
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      const i = t === 1 ? (h - 1 - x) * w + y : t === 2 ? (h - 1 - y) * w + (w - 1 - x) : x * w + (w - 1 - y);
      out[y * W + x] = src[i];
    }
  }
  return { data: new Uint8ClampedArray(out.buffer), width: W, height: H };
}

/** Grey copy with uneven light, shadows and pale background artwork evened out, for the text reader. */
export function evenOutForReading(img: RgbaImage): RgbaImage {
  const { width: w, height: h } = img;
  const gray = new Float32Array(w * h);
  for (let i = 0; i < w * h; i++) gray[i] = img.data[i * 4] * 0.35 + img.data[i * 4 + 1] * 0.5 + img.data[i * 4 + 2] * 0.15;
  const sum = new Float64Array((w + 1) * (h + 1));
  for (let y = 0; y < h; y++) {
    let row = 0;
    for (let x = 0; x < w; x++) {
      row += gray[y * w + x];
      sum[(y + 1) * (w + 1) + x + 1] = sum[y * (w + 1) + x + 1] + row;
    }
  }
  const r = Math.round(Math.max(w, h) / 40);
  const data = new Uint8ClampedArray(w * h * 4);
  for (let y = 0; y < h; y++) {
    const y0 = Math.max(0, y - r), y1 = Math.min(h, y + r + 1);
    for (let x = 0; x < w; x++) {
      const x0 = Math.max(0, x - r), x1 = Math.min(w, x + r + 1);
      const mean = (sum[y1 * (w + 1) + x1] - sum[y0 * (w + 1) + x1] - sum[y1 * (w + 1) + x0] + sum[y0 * (w + 1) + x0]) / ((y1 - y0) * (x1 - x0));
      const v = 215 + ((gray[y * w + x] - mean) / Math.max(40, mean)) * 330;
      const o = (y * w + x) * 4;
      data[o] = data[o + 1] = data[o + 2] = v;
      data[o + 3] = 255;
    }
  }
  return { data, width: w, height: h };
}
