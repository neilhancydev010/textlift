import { ImageError } from '../image/pipeline.ts';
import { DownloadError } from '../lib/assets.ts';
import { OcrError } from '../ocr/engine.ts';
import { languageByCode } from '../ocr/languages.ts';

/** Says what went wrong and what to do about it. */
export function describeError(e: unknown, name: string): string {
  if (e instanceof ImageError) {
    switch (e.code) {
      case 'unsupported':
        if (e.detail === 'PDF') return `${name} is a PDF, not an image. Export its pages as PNG or JPG, then add those.`;
        if (e.detail) return `${name} is a ${e.detail} image, which TextLift can't open. Save it as JPG or PNG and add it again.`;
        return `${name} isn't an image TextLift can open. Use PNG, JPG or WEBP.`;
      case 'corrupt':
        return `${name} is damaged or incomplete, so it can't be opened. Export or photograph it again.`;
      case 'too-large':
        return `${name} is too large to open safely (${e.detail}). Resize it to under 15,000 pixels a side, or crop it into parts.`;
      case 'memory':
        return `There isn't enough memory to open ${name}. Close other tabs, or use a smaller copy of the image.`;
    }
  }
  if (e instanceof DownloadError) {
    const language = languageByCode(e.file.split('.')[0]!);
    return language
      ? `The ${language.name} language file could not be downloaded. Check your connection, then read the page again. It's only needed once.`
      : 'The text recognition engine could not be downloaded. Check your connection, then read the page again.';
  }
  if (e instanceof OcrError && e.outOfMemory) {
    return `The browser ran out of memory while reading ${name}. Close other tabs, turn off "Enlarge small images", or use a smaller copy.`;
  }
  const detail = e instanceof Error ? e.message : String(e);
  return `${name} could not be read. Try again, and reload the page if it keeps happening. (${detail})`;
}

export const isEngineFailure = (e: unknown): boolean => e instanceof DownloadError;
