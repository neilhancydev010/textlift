import subsetWasmUrl from 'harfbuzzjs/dist/harfbuzz-subset.wasm?url';
import { WorkerClient } from '../lib/worker.ts';
import type { PdfOptions } from './document.ts';
import type { FontFiles } from './fonts.ts';
import workerUrl from './pdf.worker.ts?worker&url';

let client: WorkerClient | null = null;
let sent = false;

async function bytes(url: string): Promise<Uint8Array> {
  const res = await fetch(new URL(url, document.baseURI));
  if (!res.ok) throw new Error(`The PDF fonts could not be loaded (${res.status}). Check your connection and try again.`);
  return new Uint8Array(await res.arrayBuffer());
}

async function call<T>(message: object): Promise<T> {
  client ??= new WorkerClient(workerUrl, (_, detail) => {
    sent = false; // the worker may have been restarted, so send the fonts again
    return new Error(detail || 'The PDF could not be made.');
  });
  let files: FontFiles | undefined;
  if (!sent) {
    const [mono, deva, subsetWasm] = await Promise.all([bytes('fonts/NotoSansMono-Regular.ttf'), bytes('fonts/NotoSansDevanagari-Regular.ttf'), bytes(subsetWasmUrl)]);
    files = { mono, deva, subsetWasm };
    sent = true;
  }
  return client.call<T>({ ...message, files });
}

/** Characters the PDF fonts can't draw. */
export const missingCharacters = (texts: string[]): Promise<string[]> => call({ kind: 'check', texts });
export const makePdf = (texts: string[], options: PdfOptions): Promise<Uint8Array<ArrayBuffer>> => call({ kind: 'build', texts, options });
