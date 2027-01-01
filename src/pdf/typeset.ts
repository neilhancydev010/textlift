/** Turns plain text into positioned, shaped pieces. No PDF objects here. */
import { displayWidth } from '../layout/width.ts';
import { graphemes } from '../lib/graphemes.ts';
import { DEVANAGARI, type FontKey, type LoadedFont, type ShapedGlyph } from './fonts.ts';

export type Fonts = Record<FontKey, LoadedFont>;

export interface Run {
  font: FontKey;
  text: string;
  glyphs: ShapedGlyph[];
  /** Points, at the line's font size. */
  width: number;
}

export interface PlacedRun extends Run {
  x: number;
}

export interface TypesetLine {
  runs: PlacedRun[];
  width: number;
}

const MONO_ADVANCE = 0.6;
export const columnWidth = (fontSize: number): number => MONO_ADVANCE * fontSize;

function fontFor(cluster: string, fonts: Fonts): FontKey {
  if (DEVANAGARI.test(cluster)) return 'deva';
  const cp = cluster.codePointAt(0)!;
  return !fonts.mono.covers(cp) && fonts.deva.covers(cp) ? 'deva' : 'mono';
}

const INVISIBLE = /[\u200b-\u200f\u2028-\u202e\u2060\ufeff]/u;

/** Printable characters that neither embedded font can draw. */
export function findMissing(text: string, fonts: Fonts): string[] {
  const missing = new Set<string>();
  for (const ch of new Set(text.normalize('NFC'))) {
    if (/\s/u.test(ch) || INVISIBLE.test(ch)) continue;
    const cp = ch.codePointAt(0)!;
    if (cp < 0x20 || (cp >= 0x7f && cp < 0xa0)) continue;
    if (!fonts.mono.covers(cp) && !fonts.deva.covers(cp)) missing.add(ch);
  }
  return [...missing];
}

export function shapeWord(word: string, fonts: Fonts, fontSize: number): Run[] {
  const runs: { font: FontKey; text: string }[] = [];
  for (const g of graphemes(word)) {
    const font = fontFor(g, fonts);
    const last = runs[runs.length - 1];
    if (last && last.font === font) last.text += g;
    else runs.push({ font, text: g });
  }
  return runs.map(({ font, text }) => {
    const glyphs = fonts[font].shape(text);
    const units = glyphs.reduce((sum, g) => sum + g.advance, 0);
    return { font, text, glyphs, width: (units * fontSize) / fonts[font].upem };
  });
}

/** Strips what must not reach the page: control characters, tabs as tabs. */
export function cleanLine(line: string): string {
  return line
    .normalize('NFC')
    .replace(/\t/g, '    ')
    .replace(/[\u00a0\u2000-\u200a\u202f\u3000]/gu, ' ')
    // eslint-disable-next-line no-control-regex
    .replace(/[\u0000-\u001f\u007f-\u009f\u200b\u200e\u200f\u2028-\u202e\u2060\ufeff]/gu, '')
    .trimEnd();
}

const MARKER = /^(?:[•◦▪‣*–—-]|\(?[\p{L}\p{N}]{1,4}[.)]|[Qq]\.?\s?\d+[.)]?)\s+/u;

interface Word {
  text: string;
  /** Column where the word starts in the original line. */
  column: number;
  /** True if two or more spaces (or the indent) come before it. */
  anchored: boolean;
}

function splitWords(line: string): Word[] {
  const words: Word[] = [];
  const re = /\S+/gu;
  for (let m = re.exec(line); m; m = re.exec(line)) {
    const before = line.slice(0, m.index);
    const gap = before.length - before.trimEnd().length;
    words.push({ text: m[0], column: displayWidth(before), anchored: gap !== 1 });
  }
  return words;
}

/**
 * Lays out one line of text, wrapping it if it's wider than maxWidth.
 * Words after a single space follow the previous word. Words after a wider gap
 * are anchored to their column, which keeps tables and indents aligned even
 * when a proportional Devanagari word comes before them.
 */
export function typesetLine(raw: string, fonts: Fonts, fontSize: number, maxWidth: number): TypesetLine[] {
  const line = cleanLine(raw);
  if (!line.trim()) return [{ runs: [], width: 0 }];
  const cw = columnWidth(fontSize);
  const words = splitWords(line);

  const lead = line.length - line.trimStart().length;
  const marker = MARKER.exec(line.slice(lead));
  const hangColumns = displayWidth(line.slice(0, lead + (marker?.[0].length ?? 0)));
  // A deep indent on a narrow page must still leave room for text.
  const hang = Math.min(hangColumns * cw, maxWidth * 0.5);
  const firstIndent = Math.min(words[0]!.column * cw, maxWidth * 0.5);

  const lines: TypesetLine[] = [];
  let current: TypesetLine = { runs: [], width: 0 };
  let pen = firstIndent;
  let wrapped = false;
  const flush = (): void => {
    lines.push(current);
    current = { runs: [], width: 0 };
    pen = hang;
    wrapped = true;
  };
  const place = (runs: Run[], x: number): void => {
    let at = x;
    for (const r of runs) {
      current.runs.push({ ...r, x: at });
      at += r.width;
    }
    pen = at;
    current.width = at;
  };
  const widthOf = (runs: Run[]): number => runs.reduce((s, r) => s + r.width, 0);
  const EPS = 0.01;

  for (const word of words) {
    const runs = shapeWord(word.text, fonts, fontSize);
    const width = widthOf(runs);
    let x = pen;
    if (current.runs.length) {
      x = pen + cw;
      if (word.anchored && !wrapped) x = Math.max(x, word.column * cw);
    }
    if (x + width <= maxWidth + EPS) {
      place(runs, x);
      continue;
    }
    if (current.runs.length) {
      flush();
      if (pen + width <= maxWidth + EPS) {
        place(runs, pen);
        continue;
      }
    }
    // One word wider than the page: break it between characters.
    let piece = '';
    for (const g of graphemes(word.text)) {
      if (piece && pen + widthOf(shapeWord(piece + g, fonts, fontSize)) > maxWidth + EPS) {
        place(shapeWord(piece, fonts, fontSize), pen);
        flush();
        piece = '';
      }
      piece += g;
    }
    place(shapeWord(piece, fonts, fontSize), pen);
  }
  lines.push(current);
  return lines;
}

/** Widest line in points at the given size, before any wrapping. */
export function naturalWidth(text: string, fonts: Fonts, fontSize: number): number {
  let max = 0;
  for (const line of text.split(/\r\n?|\n/)) {
    for (const l of typesetLine(line, fonts, fontSize, 1e6)) max = Math.max(max, l.width);
  }
  return max;
}
