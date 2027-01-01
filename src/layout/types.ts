/** A recognised word. Coordinates are pixels in the image that was read. */
export interface Word {
  text: string;
  x0: number;
  y0: number;
  x1: number;
  y1: number;
  /** 0 to 100. */
  confidence: number;
}

/** Stands for ink that OCR noticed at the start of a line but couldn't read. */
export const UNREAD = '\ufffc';

export interface LayoutOptions {
  /** Words within this fraction of the median word height share a line. */
  lineTolerance: number;
  /**
   * Distance between lines, as a multiple of the page's usual line spacing,
   * that counts as a paragraph gap. A full blank line measures 2.0, so the
   * default sits a little below to catch it reliably.
   */
  paragraphGap: number;
  /** Scales indents and wide gaps. Above 1 adds space, below 1 removes it. */
  spacing: number;
  /** Words below this confidence are left out. */
  minConfidence: number;
  normaliseBullets: boolean;
  columns: 'auto' | 'single';
}

export const DEFAULT_LAYOUT: Readonly<LayoutOptions> = Object.freeze({
  lineTolerance: 0.6,
  paragraphGap: 1.7,
  spacing: 1,
  minConfidence: 0,
  normaliseBullets: true,
  columns: 'auto',
});

export interface Line {
  words: Word[];
  x0: number;
  x1: number;
  /** Vertical centre. */
  cy: number;
}

/** Page-wide measurements shared by every step. */
export interface Metrics {
  wordHeight: number;
  charWidth: number;
  /** Usual gap between two words in running text. */
  wordGap: number;
}
