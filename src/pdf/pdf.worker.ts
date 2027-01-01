import { buildPdf, findMissing, openFonts, type PdfOptions } from './document.ts';
import type { FontFiles } from './fonts.ts';
import { buildScanPdf, type ScanOptions } from './scans.ts';
import type { Fonts } from './typeset.ts';

export type PdfRequest =
  | { id: number; kind: 'check'; texts: string[]; files?: FontFiles }
  | { id: number; kind: 'build'; texts: string[]; options: PdfOptions; files?: FontFiles }
  | { id: number; kind: 'scans'; jpegs: Blob[]; options: ScanOptions };

let files: FontFiles | null = null;
let fonts: Fonts | null = null;

self.onmessage = async ({ data }: MessageEvent<PdfRequest>): Promise<void> => {
  try {
    if (data.kind === 'scans') {
      self.postMessage({ id: data.id, result: await buildScanPdf(data.jpegs, data.options) });
      return;
    }
    if (data.files) {
      files = data.files;
      fonts = openFonts(files);
    }
    if (!files || !fonts) throw new Error('Fonts were not loaded');
    const result = data.kind === 'check' ? findMissing(data.texts.join('\n'), fonts) : await buildPdf(data.texts, data.options, files, fonts);
    self.postMessage({ id: data.id, result });
  } catch (e) {
    self.postMessage({ id: data.id, error: { code: 'pdf', detail: e instanceof Error ? e.message : String(e) } });
  }
};
