/**
 * Finds the ID card inside a photo so OCR reads the card instead of the table around it.
 * Works on a small grayscale copy: pixels that differ from the photo's border colour count as
 * "card"; rows and columns that are mostly card give the bounding box. Pure function over pixel data.
 */
export interface CropRect { x: number; y: number; w: number; h: number } // fractions of the image, 0..1

export function detectCardRect(gray: Uint8ClampedArray | number[], width: number, height: number): CropRect | null {
  if (width < 20 || height < 20) return null;
  // Background estimate: median of a thin frame around the photo.
  const frame: number[] = [];
  const t = Math.max(2, Math.round(Math.min(width, height) * 0.03));
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      if (x < t || y < t || x >= width - t || y >= height - t) frame.push(gray[y * width + x]);
    }
  }
  frame.sort((a, b) => a - b);
  const bg = frame[Math.floor(frame.length / 2)];
  const spread = frame[Math.floor(frame.length * 0.9)] - frame[Math.floor(frame.length * 0.1)];
  const thresh = Math.max(28, spread);

  const rows = new Array(height).fill(0);
  const cols = new Array(width).fill(0);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      if (Math.abs(gray[y * width + x] - bg) > thresh) { rows[y]++; cols[x]++; }
    }
  }
  const span = (counts: number[], size: number, otherSize: number) => {
    const min = otherSize * 0.3;
    let start = counts.findIndex((c) => c >= min);
    let end = counts.length - 1 - [...counts].reverse().findIndex((c) => c >= min);
    if (start < 0 || end <= start) return null;
    return [start / size, (end + 1) / size] as const;
  };
  const ys = span(rows, height, width);
  const xs = span(cols, width, height);
  if (!ys || !xs) return null;
  const pad = 0.015;
  const x = Math.max(0, xs[0] - pad), y = Math.max(0, ys[0] - pad);
  const w = Math.min(1, xs[1] + pad) - x, h = Math.min(1, ys[1] + pad) - y;
  const area = w * h;
  // Reject when nothing was found, or the "card" is basically the whole photo or tiny.
  if (area < 0.15 || area > 0.97) return null;
  // Driver licenses are roughly 1.58:1; a wildly different box is probably a bad detection.
  const ratio = (w * width) / (h * height);
  if (ratio < 1.2 || ratio > 2.1) return null;
  return { x, y, w, h };
}
