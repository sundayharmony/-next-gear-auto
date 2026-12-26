/**
 * Loads the ID scanner in the browser. Everything is free, pinned to an exact version, cached by
 * the browser after the first use, and runs on this device: ID photos are not sent to any reader.
 */
import type { FaceBox } from "@/lib/customers/profile-crop";
import type { RgbaImage } from "@/lib/license/card-flatten";
import { loadFaceModel, portraitSquare } from "@/lib/license/face-find";
import { ENGLISH_CHARACTERS, type OrtSession } from "@/lib/license/text-reader";
import type { ScanTools } from "@/lib/license/scan-id";

const CDN = "https://cdn.jsdelivr.net/npm";
const ORT = `${CDN}/onnxruntime-web@1.31.1/dist/`;
const ZXING = `${CDN}/zxing-wasm@3.1.9/dist`;
const MODELS = `${CDN}/@gutenye/ocr-models@1.4.2/assets`;
const ENGLISH_READER = `${CDN}/paddle-ocr-onnx-models@0.2.0/models/en_PP-OCRv4_rec.onnx`;

interface OrtGlobal {
  env: { wasm: { wasmPaths: string; numThreads: number } };
  InferenceSession: { create(model: ArrayBuffer): Promise<OrtSession> };
  Tensor: new (type: "float32", data: Float32Array, dims: number[]) => { data: unknown; dims: readonly number[] };
}
interface ZxingGlobal {
  prepareZXingModule(opts: { overrides: { locateFile: (path: string, prefix: string) => string } }): void;
  readBarcodes(image: ImageData, opts: { formats: string[]; tryHarder: boolean; textMode: string }): Promise<{ isValid: boolean; text: string; orientation: number }[]>;
}

function loadScript(src: string, integrity: string): Promise<void> {
  return new Promise((resolve, reject) => {
    const s = document.createElement("script");
    s.src = src;
    s.integrity = integrity;
    s.crossOrigin = "anonymous";
    const nonce = document.querySelector<HTMLScriptElement>("script[nonce]")?.nonce;
    if (nonce) s.nonce = nonce;
    s.onload = () => resolve();
    s.onerror = () => { s.remove(); reject(new Error("The ID reader could not load. Check the connection and try again.")); };
    document.head.appendChild(s);
  });
}

async function download(url: string): Promise<ArrayBuffer> {
  const res = await fetch(url);
  if (!res.ok) throw new Error("The ID reader could not load. Check the connection and try again.");
  return res.arrayBuffer();
}

async function load(): Promise<ScanTools> {
  const [detectModel, readModel, englishModel, keys, faceData] = await Promise.all([
    download(`${MODELS}/ch_PP-OCRv4_det_infer.onnx`),
    download(`${MODELS}/ch_PP-OCRv4_rec_infer.onnx`),
    download(ENGLISH_READER),
    download(`${MODELS}/ppocr_keys_v1.txt`),
    download("/id-scan/facefinder.bin"),
    loadScript(`${ORT}ort.wasm.min.js`, "sha384-tNxIwEqSlcdvKtUte98AsccPbDKM958LBXB/+3BLS42TTihXHKTWgdqPqXI/lot8"),
    loadScript(`${ZXING}/iife/reader/index.js`, "sha384-4bgR7L4gLLFj4JAqkIitb1UdvY6YljSWi2e40joYsNNWINRFTKQuWvMBMVIeFOgh"),
  ]);
  const { ort, ZXingWASM } = window as unknown as { ort: OrtGlobal; ZXingWASM: ZxingGlobal };
  ort.env.wasm.wasmPaths = ORT;
  ort.env.wasm.numThreads = 1;
  ZXingWASM.prepareZXingModule({
    overrides: { locateFile: (path, prefix) => (path.endsWith(".wasm") ? `${ZXING}/reader/${path}` : prefix + path) },
  });
  // One at a time: the runtime starts up during the first call.
  const detect = await ort.InferenceSession.create(detectModel);
  const reader = await ort.InferenceSession.create(readModel);
  const english = await ort.InferenceSession.create(englishModel);
  return {
    text: {
      detect,
      readers: [
        { session: reader, characters: new TextDecoder().decode(keys).replace(/\n$/, "").split("\n") },
        { session: english, characters: ENGLISH_CHARACTERS.split("") },
      ],
      pause: () => new Promise((resolve) => setTimeout(resolve, 0)),
      tensor: (data, dims) => new ort.Tensor("float32", data, dims),
    },
    face: loadFaceModel(faceData),
    barcode: async (img) => {
      const image = new ImageData(new Uint8ClampedArray(img.data), img.width, img.height);
      const found = await ZXingWASM.readBarcodes(image, { formats: ["PDF417"], tryHarder: true, textMode: "Plain" });
      const hit = found.find((b) => b.isValid && b.text);
      return hit ? { text: hit.text, degrees: hit.orientation } : null;
    },
  };
}

let tools: Promise<ScanTools> | null = null;
export function getScanTools(): Promise<ScanTools> {
  tools ??= load().catch((err) => {
    tools = null; // let the next press try again
    throw err;
  });
  return tools;
}

/** Decodes a photo the way it was taken (phone rotation applied), capped to a size phones can handle. */
export async function decodePhoto(blob: Blob): Promise<RgbaImage> {
  if (blob.type === "application/pdf") throw new Error("That file is a PDF. Upload a photo or screenshot of the ID instead.");
  let bitmap: ImageBitmap;
  try {
    bitmap = await createImageBitmap(blob, { imageOrientation: "from-image" });
  } catch {
    throw new Error("That photo could not be opened. Use a JPG, PNG or WebP photo.");
  }
  const scale = Math.min(1, 3600 / Math.max(bitmap.width, bitmap.height));
  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, Math.round(bitmap.width * scale));
  canvas.height = Math.max(1, Math.round(bitmap.height * scale));
  const ctx = canvas.getContext("2d", { willReadFrequently: true });
  if (!ctx) throw new Error("This browser could not open the photo.");
  ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  bitmap.close();
  const { data, width, height } = ctx.getImageData(0, 0, canvas.width, canvas.height);
  return { data, width, height };
}

function toCanvas(img: RgbaImage): HTMLCanvasElement {
  const canvas = document.createElement("canvas");
  canvas.width = img.width;
  canvas.height = img.height;
  canvas.getContext("2d")!.putImageData(new ImageData(new Uint8ClampedArray(img.data), img.width, img.height), 0, 0);
  return canvas;
}

const encode = (canvas: HTMLCanvasElement, quality: number) =>
  new Promise<Blob>((resolve, reject) => canvas.toBlob((b) => (b ? resolve(b) : reject(new Error("Could not save the photo"))), "image/jpeg", quality));

export const cardJpeg = (card: RgbaImage) => encode(toCanvas(card), 0.9);

/** The square profile picture cut from the card's portrait. */
export async function portraitJpeg(card: RgbaImage, face: FaceBox): Promise<Blob> {
  const { x, y, size } = portraitSquare(card, face);
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = 512;
  const ctx = canvas.getContext("2d")!;
  ctx.imageSmoothingQuality = "high";
  ctx.drawImage(toCanvas(card), x, y, size, size, 0, 0, 512, 512);
  return encode(canvas, 0.9);
}
