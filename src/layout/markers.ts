/** Recognising list markers: real bullets, misread bullets, and numbering. */
import { UNREAD, type Line, type Metrics, type Word } from './types.ts';

const TRUE_BULLET = /^[•●○◦▪▫■□‣⁃∙·]$/u;
/** Symbols OCR often gives for a bullet. Rarely the first word of a sentence. */
const SYMBOL = /^[*+«»©®¢°~>@§¤"“”'’]$/u;
const DASH = /^[-–—]$/u;
/** Letters and digits OCR gives for a bullet. Often real text, so held to a higher standard. */
const LETTER = /^[eoO0०]$/u;
const GLUED = /^([•●○◦▪■‣∙*«])(?=\p{L})(.+)$/u;

const NUMBER = /^(?:[Qq]\.?\s?\d{1,3}[.):]?|\d{1,3}[.)]|[०-९]{1,3}[.)।]|\((?:\d{1,3}|[०-९]{1,3}|[a-zA-Z]|[ivxIVX]{1,4}|[\u0905-\u0939]\p{M}*)\)|[a-zA-Z]\)|[\u0905-\u0939]\p{M}*\)|[ivx]{2,4}[.)])$/u;

export const isNumberMarker = (text: string): boolean => NUMBER.test(text);
export const isMarker = (text: string): boolean => text === '•' || isNumberMarker(text);

interface Candidate {
  kind: 'true' | 'symbol' | 'dash' | 'letter' | 'unread';
  x: number;
  /** Gap to the next word as a multiple of the usual word gap. */
  gap: number;
  /** Box much smaller than a letter, and roughly round. */
  dot: boolean;
  next: string;
}

function candidate(line: Line, m: Metrics): Candidate | null {
  const [first, second] = line.words;
  if (!first || !second) return null;
  const kind = first.text === UNREAD ? 'unread' : TRUE_BULLET.test(first.text) ? 'true' : SYMBOL.test(first.text) ? 'symbol' : DASH.test(first.text) ? 'dash' : LETTER.test(first.text) ? 'letter' : null;
  if (!kind) return null;
  const w = first.x1 - first.x0;
  const h = first.y1 - first.y0;
  return {
    kind,
    x: first.x0,
    gap: (second.x0 - first.x1) / Math.max(1, m.wordGap),
    dot: h <= m.wordHeight * 0.55 && w <= m.wordHeight * 0.55 && w <= h * 2 && h <= w * 2,
    next: second.text,
  };
}

const WIDE = 1.6;

/**
 * Decides, per line, whether its first word is a bullet. Each kind of evidence
 * (shape, gap, neighbours) is weak alone, so how much is needed depends on how
 * likely the character is to be real text.
 */
export function findBullets(lines: Line[], m: Metrics): boolean[] {
  const cands = lines.map((l) => candidate(l, m));
  const near = m.charWidth * 0.9;

  const sibling = (i: number, accept: (c: Candidate) => boolean): boolean => {
    // Look past wrapped lines, but not far.
    for (const step of [-1, 1]) {
      for (let j = i + step, seen = 0; lines[j] && seen < 3; j += step, seen++) {
        const c = cands[j];
        if (c && Math.abs(c.x - cands[i]!.x) <= near && accept(c)) return true;
      }
    }
    return false;
  };

  const sure = cands.map((c, i): boolean => {
    if (!c) return false;
    const wide = c.gap >= WIDE;
    switch (c.kind) {
      case 'true':
        return true;
      case 'symbol': {
        const rest = lines[i]!.words.slice(1).map((w) => w.text).join(' ');
        if (lines[i]!.words[0]!.text === '«' && rest.includes('»')) return false; // « a quotation »
        return c.dot || wide || sibling(i, (s) => s.kind !== 'letter');
      }
      case 'dash':
        // "-  5" may be a negative number; "- the" may be a sentence that wrapped.
        if (/^\p{N}/u.test(c.next)) return wide && sibling(i, (s) => s.gap >= WIDE && !/^\p{N}/u.test(s.next));
        if (lines[i]!.words[0]!.text === '—') return wide; // dialogue often starts with a dash
        return wide || c.dot || sibling(i, (s) => s.kind === 'dash' || s.dot);
      case 'unread':
        return sibling(i, (s) => s.kind !== 'unread' && (s.dot || s.gap >= WIDE || s.kind === 'true'));
      case 'letter':
        return wide && (c.dot || sibling(i, (s) => s.gap >= WIDE));
    }
  });

  // A lone nested "o" is believable right below a confirmed, shallower bullet.
  return sure.map((yes, i) => {
    const c = cands[i];
    if (yes || !c || c.kind !== 'letter' || c.gap < WIDE) return yes;
    const above = cands[i - 1];
    return sure[i - 1] === true && above!.x < c.x - near;
  });
}

/** Splits "•Text" into a bullet and a word, when it's clearly a list. */
export function unglueBullets(lines: Line[], m: Metrics): Line[] {
  const starts = lines.map((l) => ({ glued: GLUED.exec(l.words[0]!.text), x: l.x0 }));
  return lines.map((line, i) => {
    const hit = starts[i]!.glued;
    if (!hit) return line;
    const [, mark, rest] = hit;
    const isTrue = TRUE_BULLET.test(mark!);
    const supported = [i - 1, i + 1].some((j) => {
      const s = starts[j];
      if (!s || Math.abs(s.x - starts[i]!.x) > m.charWidth * 0.9) return false;
      if (Math.abs(lines[j]!.cy - line.cy) > m.wordHeight * 3) return false; // not the same list
      return s.glued !== null || TRUE_BULLET.test(lines[j]!.words[0]!.text) || SYMBOL.test(lines[j]!.words[0]!.text);
    });
    if (!isTrue && (!supported || (mark === '«' && line.words.some((w) => w.text.includes('»'))))) return line;
    const w = line.words[0]!;
    const split = w.x0 + Math.min((w.x1 - w.x0) / 2, m.charWidth);
    const bullet: Word = { ...w, text: '•', x1: split };
    const word: Word = { ...w, text: rest!, x0: split + m.wordGap };
    return { ...line, words: [bullet, word, ...line.words.slice(1)] };
  });
}

const LETTERS = ['abcdefghijklmnopqrstuvwxyz', 'कखगघङचछजझञटठडढण'];
/** Never used in brackets after a letter, so they must be a misread letter. */
const MISREAD_LETTER = /^\(?[0689©¢€][)]?$/u;

/**
 * Repairs list letters from their sequence: "(a) … (0) …" can only be (b).
 * Lines must start at the same place and follow each other closely.
 */
export function repairSequence(lines: Line[], m: Metrics): Line[] {
  let last: { set: string; at: number; x: number; line: number } | null = null;
  return lines.map((line, i) => {
    const w = line.words[0]!;
    const inStep: boolean = last !== null && Math.abs(w.x0 - last.x) <= m.charWidth * 0.9 && i - last.line <= 4;
    const letter = /^\((\p{L})\)$/u.exec(w.text)?.[1];
    const set = letter && LETTERS.find((l) => l.includes(letter));
    if (letter && set) {
      last = { set, at: set.indexOf(letter), x: w.x0, line: i };
    } else if (inStep && /[()]/.test(w.text) && MISREAD_LETTER.test(w.text) && last!.at + 1 < last!.set.length) {
      const next = last!.set[last!.at + 1]!;
      last = { set: last!.set, at: last!.at + 1, x: w.x0, line: i };
      return { ...line, words: [{ ...w, text: `(${next})` }, ...line.words.slice(1)] };
    }
    return line;
  });
}

/** Undoes misreadings that only make sense inside a list number. */
export function repairMarker(text: string): string {
  if (text === '(©)') return '(c)';
  return text.replace(/^Q[lI]([.):]?)$/, 'Q1$1');
}
