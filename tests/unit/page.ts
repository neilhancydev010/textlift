import type { Word } from '../../src/layout/types.ts';
import { displayWidth } from '../../src/layout/width.ts';

/**
 * Builds OCR-like words: 24 px letters about 12 px wide, 8 px spaces, boxes
 * whose height depends on the letters in them, and a little jitter.
 */
export class Page {
  words: Word[] = [];
  private n = 0;
  readonly char = 12;
  readonly pitch = 44;

  private jitter(size: number): number {
    this.n = (this.n * 7 + 3) % 11;
    return ((this.n - 5) / 5) * size;
  }

  word(text: string, x: number, line: number, box: Partial<Word> = {}): number {
    const baseline = 100 + line * this.pitch;
    const width = displayWidth(text) * this.char;
    const tall = /[A-Z0-9bdfhklt()\u0900-\u097f]/u.test(text);
    const deep = /[gjpqy(),]/u.test(text);
    const w: Word = {
      text,
      x0: x + this.jitter(1),
      x1: x + width + this.jitter(1),
      y0: baseline - (tall ? 20 : 14) + this.jitter(1),
      y1: baseline + (deep ? 6 : 0),
      confidence: 90,
      ...box,
    };
    this.words.push(w);
    return x + width;
  }

  /** Words separated by ordinary spaces. Returns the right edge. */
  text(text: string, x: number, line: number): number {
    let at = x;
    for (const t of text.split(' ')) at = this.word(t, at, line) + 8;
    return at - 8;
  }

  /** A round bullet as OCR reports it: wrong character, tiny box, wide gap. */
  bullet(read: string, text: string, x: number, line: number, gap = 24): void {
    const y = 100 + line * this.pitch;
    this.word(read, x, line, { x0: x, x1: x + 7, y0: y - 13, y1: y - 6, confidence: 35 });
    this.text(text, x + 7 + gap, line);
  }

  /** Full-size character followed by a gap. */
  lead(read: string, text: string, x: number, line: number, gap: number): void {
    const end = this.word(read, x, line);
    this.text(text, end + gap, line);
  }

  skew(degrees: number): Word[] {
    const s = Math.sin((degrees * Math.PI) / 180);
    const c = Math.cos((degrees * Math.PI) / 180);
    return this.words.map((w) => {
      const cx = (w.x0 + w.x1) / 2;
      const cy = (w.y0 + w.y1) / 2;
      const width = (w.x1 - w.x0) * c;
      const height = w.y1 - w.y0 + (w.x1 - w.x0) * Math.abs(s);
      const x = cx * c - cy * s + 200;
      const y = cx * s + cy * c;
      return { ...w, x0: x - width / 2, x1: x + width / 2, y0: y - height / 2, y1: y + height / 2 };
    });
  }
}
