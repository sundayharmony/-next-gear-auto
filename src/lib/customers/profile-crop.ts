/**
 * Square crop math for the profile-picture cropper. The crop is kept in the image's own pixels
 * ({x, y, size}) so it never depends on how big the cropper is drawn, and it is always clamped
 * inside the image: the crop circle can never hang off the edge.
 */
export type CropRect = { x: number; y: number; size: number };
export type ImageSize = { w: number; h: number };
export type FaceBox = { x: number; y: number; width: number; height: number };

export const MIN_CROP_PX = 48;

export function maxCropSize(img: ImageSize): number {
  return Math.max(1, Math.min(img.w, img.h));
}

export function minCropSize(img: ImageSize): number {
  return Math.min(maxCropSize(img), Math.max(MIN_CROP_PX, maxCropSize(img) / 12));
}

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

export function clampCrop(rect: CropRect, img: ImageSize): CropRect {
  const size = clamp(rect.size, minCropSize(img), maxCropSize(img));
  return {
    size,
    x: clamp(rect.x, 0, img.w - size),
    y: clamp(rect.y, 0, img.h - size),
  };
}

/** Dragging the photo by (dx, dy) screen pixels in a viewport `viewport` pixels wide moves the crop the other way. */
export function panCrop(rect: CropRect, dx: number, dy: number, viewport: number, img: ImageSize): CropRect {
  const perPx = rect.size / Math.max(1, viewport);
  return clampCrop({ ...rect, x: rect.x - dx * perPx, y: rect.y - dy * perPx }, img);
}

/**
 * Zoom by `factor` (>1 zooms in) keeping the point at (fx, fy) of the viewport (0..1) still.
 */
export function zoomCrop(rect: CropRect, factor: number, img: ImageSize, fx = 0.5, fy = 0.5): CropRect {
  const size = clamp(rect.size / factor, minCropSize(img), maxCropSize(img));
  const px = rect.x + fx * rect.size;
  const py = rect.y + fy * rect.size;
  return clampCrop({ size, x: px - fx * size, y: py - fy * size }, img);
}

/** Zoom level 0 (whole image) .. 1 (closest), on a log scale so the slider feels even. */
export function zoomLevel(rect: CropRect, img: ImageSize): number {
  const max = maxCropSize(img);
  const min = minCropSize(img);
  if (max <= min) return 0;
  return clamp(Math.log(max / rect.size) / Math.log(max / min), 0, 1);
}

export function cropAtZoomLevel(rect: CropRect, level: number, img: ImageSize): CropRect {
  const max = maxCropSize(img);
  const min = minCropSize(img);
  const size = max / Math.pow(max / min, clamp(level, 0, 1));
  return zoomCrop(rect, rect.size / size, img);
}

/**
 * Starting crop: around a detected face when there is one, else where the portrait sits on a
 * US driver's license (left third, lower two thirds), else the centre of the photo.
 */
export function initialCrop(img: ImageSize, opts: { face?: FaceBox | null; license?: boolean } = {}): CropRect {
  const { face, license } = opts;
  if (face && face.width > 0 && face.height > 0) {
    const size = Math.max(face.width, face.height) * 1.9;
    const cx = face.x + face.width / 2;
    const cy = face.y + face.height / 2 - face.height * 0.08;
    return clampCrop({ size, x: cx - size / 2, y: cy - size / 2 }, img);
  }
  if (license && img.w > img.h) {
    const size = Math.min(img.w * 0.3, img.h * 0.55);
    return clampCrop({ size, x: img.w * 0.19 - size / 2, y: img.h * 0.58 - size / 2 }, img);
  }
  const size = maxCropSize(img) * 0.8;
  return clampCrop({ size, x: (img.w - size) / 2, y: (img.h - size) / 2 }, img);
}
