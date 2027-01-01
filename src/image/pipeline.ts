/** Opening and preparing images. Runs in a worker, or on the page where workers can't draw. */
import { apply, chain, corners, mapBounds, processingMatrix, translation, type Matrix, type Rect } from '../lib/geometry.ts';
import { blackAndWhite, estimateSkew, improveContrast, toGray } from './filters.ts';
import { nameUnsupported, readHeader, sniffType } from './header.ts';

export interface ProcessSettings {
  grayscale: boolean;
  contrast: boolean;
  threshold: boolean;
  upscale: boolean;
  deskew: boolean;
}

export const DEFAULT_PROCESS: Readonly<ProcessSettings> = Object.freeze({
  grayscale: true,
  contrast: true,
  threshold: false,
  upscale: true,
  deskew: true,
});

export interface Inspected {
  width: number;
  height: number;
  thumbnail: Blob;
  /** Set when the image is over the safe size and will be read at a smaller one. */
  reducedTo: { width: number; height: number } | null;
}

export interface Processed {
  image: Blob;
  width: number;
  height: number;
  /** Source pixels → pixels of `image`. */
  matrix: Matrix;
  /** Degrees of skew removed. */
  angle: number;
  scale: number;
}

/** Codes, not sentences: the page turns them into messages. */
export type ImageErrorCode = 'unsupported' | 'corrupt' | 'too-large' | 'memory';
export class ImageError extends Error {
  readonly code: ImageErrorCode;
  readonly detail: string;
  constructor(code: ImageErrorCode, detail = '') {
    super(code);
    this.name = 'ImageError';
    this.code = code;
    this.detail = detail;
  }
}

/** Safe for canvas in every supported browser, and plenty for OCR (A4 at 400 dpi). */
export const MAX_PIXELS = 16_000_000;
/** Decoding needs 4 bytes a pixel, so beyond this it's likely to take the tab down. */
const MAX_DECODE_PIXELS = 250_000_000;
const UPSCALE_TARGET = 2400;
const UPSCALE_MAX = 3;
const THUMB = 240;

type Canvas = OffscreenCanvas | HTMLCanvasElement;
type Context = OffscreenCanvasRenderingContext2D | CanvasRenderingContext2D;

function makeCanvas(width: number, height: number): { canvas: Canvas; ctx: Context } {
  const canvas: Canvas =
    typeof OffscreenCanvas !== 'undefined' ? new OffscreenCanvas(width, height) : Object.assign(document.createElement('canvas'), { width, height });
  const ctx = canvas.getContext('2d', { willReadFrequently: true }) as Context | null;
  if (!ctx) throw new ImageError('memory');
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';
  return { canvas, ctx };
}

async function toBlob(canvas: Canvas, type: string, quality?: number): Promise<Blob> {
  const blob = 'convertToBlob' in canvas ? await canvas.convertToBlob({ type, quality }) : await new Promise<Blob | null>((r) => canvas.toBlob(r, type, quality));
  // Shrinking to nothing frees the pixels now instead of at the next collection.
  canvas.width = canvas.height = 0;
  if (!blob) throw new ImageError('memory');
  return blob;
}

async function open(file: Blob): Promise<ImageBitmap> {
  const head = new Uint8Array(await file.slice(0, 1 << 20).arrayBuffer());
  if (!sniffType(head)) throw new ImageError(head.length ? 'unsupported' : 'corrupt', nameUnsupported(head) ?? '');
  const header = readHeader(head);
  if (header && header.width * header.height > MAX_DECODE_PIXELS) throw new ImageError('too-large', `${header.width} × ${header.height}`);
  // Firefox opens a PNG that was cut short and shows the rest as blank.
  if (header?.type === 'png' && !new TextDecoder('latin1').decode(await file.slice(-4096).arrayBuffer()).includes('IEND')) throw new ImageError('corrupt');
  try {
    return await createImageBitmap(file, { imageOrientation: 'from-image' });
  } catch (e) {
    throw new ImageError(header && /memory|alloc/i.test(String(e)) ? 'memory' : 'corrupt');
  }
}

const fit = (w: number, h: number, maxPixels: number): number => Math.min(1, Math.sqrt(maxPixels / (w * h)));

export async function inspect(file: Blob): Promise<Inspected> {
  const bitmap = await open(file);
  try {
    const { width, height } = bitmap;
    const s = Math.min(1, THUMB / Math.max(width, height));
    const { canvas, ctx } = makeCanvas(Math.max(1, Math.round(width * s)), Math.max(1, Math.round(height * s)));
    ctx.fillStyle = '#fff';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    const k = fit(width, height, MAX_PIXELS);
    return {
      width,
      height,
      thumbnail: await toBlob(canvas, 'image/jpeg', 0.75),
      reducedTo: k < 1 ? { width: Math.round(width * k), height: Math.round(height * k) } : null,
    };
  } finally {
    bitmap.close();
  }
}

/**
 * The picture as it looks, for putting in a PDF. Drawing it again turns it the
 * right way up and leaves out what cameras hide in files, such as location.
 */
export async function toJpeg(file: Blob): Promise<Blob> {
  const bitmap = await open(file);
  try {
    const k = fit(bitmap.width, bitmap.height, MAX_PIXELS);
    const { canvas, ctx } = makeCanvas(Math.max(1, Math.round(bitmap.width * k)), Math.max(1, Math.round(bitmap.height * k)));
    ctx.fillStyle = '#fff';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    return await toBlob(canvas, 'image/jpeg', 0.92);
  } finally {
    bitmap.close();
  }
}

function skewOf(bitmap: ImageBitmap): number {
  const s = Math.min(1, 1000 / Math.max(bitmap.width, bitmap.height));
  const { canvas, ctx } = makeCanvas(Math.max(1, Math.round(bitmap.width * s)), Math.max(1, Math.round(bitmap.height * s)));
  const { width, height } = canvas;
  ctx.fillStyle = '#fff';
  ctx.fillRect(0, 0, width, height);
  ctx.drawImage(bitmap, 0, 0, width, height);
  const gray = toGray(ctx.getImageData(0, 0, width, height).data, width, height);
  canvas.width = canvas.height = 0;
  improveContrast(gray);
  return estimateSkew(gray);
}

/** Prepares the page, or one region of it given in source pixels. */
export async function processImage(file: Blob, settings: ProcessSettings, region?: Rect): Promise<Processed> {
  const bitmap = await open(file);
  try {
    const source = { width: bitmap.width, height: bitmap.height };
    const angle = settings.deskew ? skewOf(bitmap) : 0;
    const longSide = Math.max(source.width, source.height);
    const enlarge = settings.upscale ? Math.min(UPSCALE_MAX, Math.max(1, UPSCALE_TARGET / longSide)) : 1;
    const scale = enlarge * fit(source.width * enlarge, source.height * enlarge, MAX_PIXELS);

    let { matrix, width, height } = processingMatrix(source, scale, (-angle * Math.PI) / 180);
    if (region) {
      const pad = 12;
      const box = mapBounds(matrix, region);
      matrix = chain(matrix, translation(pad - box.x, pad - box.y));
      width = Math.max(1, Math.ceil(box.width + pad * 2));
      height = Math.max(1, Math.ceil(box.height + pad * 2));
    }
    const { canvas, ctx } = makeCanvas(width, height);
    ctx.fillStyle = '#fff';
    ctx.fillRect(0, 0, width, height);
    if (region) {
      // On a straightened page the selection is a tilted box. Clip to it so
      // slices of the lines above and below don't get read.
      ctx.beginPath();
      corners(region).forEach((c, i) => {
        const p = apply(matrix, c);
        if (i) ctx.lineTo(p.x, p.y);
        else ctx.moveTo(p.x, p.y);
      });
      ctx.clip();
    }
    ctx.setTransform(...matrix);
    ctx.drawImage(bitmap, 0, 0);
    ctx.setTransform(1, 0, 0, 1, 0, 0);

    if (settings.grayscale || settings.contrast || settings.threshold) {
      const pixels = ctx.getImageData(0, 0, width, height);
      const gray = toGray(pixels.data, width, height);
      if (settings.contrast) improveContrast(gray);
      if (settings.threshold) blackAndWhite(gray);
      const out = pixels.data;
      for (let i = 0, j = 0; i < gray.data.length; i++, j += 4) {
        out[j] = out[j + 1] = out[j + 2] = gray.data[i]!;
        out[j + 3] = 255;
      }
      ctx.putImageData(pixels, 0, 0);
    }
    return { image: await toBlob(canvas, 'image/png'), width, height, matrix, angle, scale };
  } catch (e) {
    if (e instanceof ImageError) throw e;
    throw new ImageError(/memory|alloc|size|dimension/i.test(String(e)) ? 'memory' : 'corrupt', String(e));
  } finally {
    bitmap.close();
  }
}
