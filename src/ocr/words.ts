import { UNREAD, type Word } from '../layout/types.ts';

interface Box {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
}
/** The part of Tesseract's `blocks` output used here. */
export interface OcrBlock {
  paragraphs: { lines: { bbox: Box; words: { text: string; confidence: number; bbox: Box }[] }[] }[];
}

/**
 * Flattens Tesseract's blocks to words. Tesseract sometimes sees a bullet but
 * can't name it, and returns no word for it. The line's box still starts at the
 * bullet, so that gap is passed on as unread ink for the layout step to judge.
 */
export function toWords(blocks: readonly OcrBlock[] | null): Word[] {
  const out: Word[] = [];
  for (const block of blocks ?? []) {
    for (const { lines } of block.paragraphs) {
      for (const line of lines) {
        const first = line.words[0];
        if (!first) continue;
        const h = line.bbox.y1 - line.bbox.y0;
        const gap = first.bbox.x0 - line.bbox.x0;
        if (gap > h * 0.5 && gap < h * 4) {
          const mid = (first.bbox.y0 + first.bbox.y1) / 2;
          const r = h * 0.13;
          out.push({ text: UNREAD, x0: line.bbox.x0, x1: line.bbox.x0 + r * 2, y0: mid - r, y1: mid + r, confidence: 0 });
        }
        for (const w of line.words) out.push({ text: w.text, ...w.bbox, confidence: w.confidence });
      }
    }
  }
  return out;
}
