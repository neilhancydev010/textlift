/** Self-hosted OCR files: where they are, and keeping the used ones for offline. */
import { relaxedSimd, simd } from 'wasm-feature-detect';

declare const __CORE_VERSION__: string;
declare const __LANG_VERSION__: string;

export const CACHE_NAME = 'textlift-ocr';
const at = (path: string): string => new URL(path, document.baseURI).href;

// The version is part of the path, so a cached file can be trusted forever.
const CORE = `ocr/core-${__CORE_VERSION__}`;
const LANG = `ocr/lang-${__LANG_VERSION__}`;

export const workerPath = at(`${CORE}/worker.js`);
export const langPath = at(LANG);
const langFile = (code: string): string => at(`${LANG}/${code}.traineddata.gz`);

let core: Promise<string> | undefined;
/** The build of Tesseract this browser runs fastest. Same order tesseract.js uses. */
export function corePath(): Promise<string> {
  return (core ??= (async () => {
    const variant = (await relaxedSimd()) ? 'relaxedsimd-lstm' : (await simd()) ? 'simd-lstm' : 'lstm';
    return at(`${CORE}/tesseract-core-${variant}.wasm.js`);
  })());
}

export class DownloadError extends Error {
  readonly file: string;
  constructor(file: string) {
    super(`Could not download ${file}`);
    this.name = 'DownloadError';
    this.file = file;
  }
}

/**
 * Puts a file in the offline cache if it isn't there. Done by the page, not
 * left to the service worker, because on the very first visit the service
 * worker may not be in control yet when OCR starts.
 */
async function keep(url: string, onProgress?: (fraction: number) => void, signal?: AbortSignal): Promise<void> {
  const cache = typeof caches === 'undefined' ? null : await caches.open(CACHE_NAME).catch(() => null);
  if (await cache?.match(url)) return;
  let blob: Blob;
  let type: string;
  try {
    const res = await fetch(url, { signal });
    if (!res.ok || !res.body) throw new Error(String(res.status));
    type = res.headers.get('content-type') ?? 'application/octet-stream';
    // With content-encoding the length is the compressed size, so no fraction.
    const total = res.headers.has('content-encoding') ? 0 : Number(res.headers.get('content-length'));
    const parts: Uint8Array<ArrayBuffer>[] = [];
    let got = 0;
    const reader = res.body.getReader();
    for (let r = await reader.read(); !r.done; r = await reader.read()) {
      parts.push(r.value);
      got += r.value.length;
      if (total) onProgress?.(Math.min(1, got / total));
    }
    blob = new Blob(parts);
  } catch (e) {
    if (signal?.aborted) throw e;
    throw new DownloadError(url.split('/').pop()!);
  }
  // Storage can be full or blocked. OCR still works then, just not offline.
  await cache?.put(url, new Response(blob, { headers: { 'content-type': type } })).catch(() => undefined);
}

export async function prepareLanguages(codes: readonly string[], onProgress: (fraction: number) => void, signal?: AbortSignal): Promise<void> {
  const files = codes.map(langFile);
  const done = files.map(() => 0);
  await Promise.all(
    files.map((f, i) =>
      keep(f, (p) => {
        done[i] = p;
        onProgress(done.reduce((a, b) => a + b, 0) / files.length);
      }, signal),
    ),
  );
}

/** Fetches the engine (not any language) so OCR works offline after the first visit. */
export async function prepareEngine(signal?: AbortSignal): Promise<void> {
  await Promise.all([keep(workerPath, undefined, signal), keep(await corePath(), undefined, signal)]);
}

/** Drops files left behind by older versions of the app. */
export async function dropOldFiles(): Promise<void> {
  if (typeof caches === 'undefined') return;
  const cache = await caches.open(CACHE_NAME);
  for (const req of await cache.keys()) if (!req.url.startsWith(at(CORE)) && !req.url.startsWith(at(LANG))) await cache.delete(req);
}
