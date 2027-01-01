import { groupLines, median } from './lines.ts';
import { isMarker } from './markers.ts';
import type { Line, Metrics, Word } from './types.ts';
import { displayWidth } from './width.ts';

/** Needed on each side of the gutter before it's believed to be a text column. */
const MIN_LINES = 4;
const MIN_WORDS_PER_LINE = 3;
const MIN_CHARS_PER_LINE = 13;
const MIN_FILL = 0.55;

export interface Block {
  words: Word[];
  /** Where indents are measured from, if not the block's own left edge. */
  left?: number;
}

interface Side {
  x0: number;
  x1: number;
  rows: Word[][];
}

const side = (rows: Word[][]): Side => ({
  rows,
  x0: Math.min(...rows.flat().map((w) => w.x0)),
  x1: Math.max(...rows.flat().map((w) => w.x1)),
});

/**
 * Running text fills its column: several words a line, most lines nearly full
 * width. Table cells don't, and nor does the gap after a list marker.
 */
function looksLikeProse(s: Side): boolean {
  if (s.rows.length < MIN_LINES) return false;
  const width = s.x1 - s.x0;
  const fill = s.rows.map((r) => (Math.max(...r.map((w) => w.x1)) - Math.min(...r.map((w) => w.x0))) / width);
  const chars = s.rows.map((r) => r.reduce((n, w) => n + displayWidth(w.text), 0));
  const numeric = s.rows.filter((r) => r.every((w) => /^[\p{N}\p{P}\p{S}]+$/u.test(w.text))).length;
  return (
    median(s.rows.map((r) => r.length)) >= MIN_WORDS_PER_LINE &&
    median(chars) >= MIN_CHARS_PER_LINE &&
    median(fill) >= MIN_FILL &&
    numeric / s.rows.length < 0.3
  );
}

/** Options laid out as "(a) … (b) …" read across, so they must stay on one line. */
function readsAcross(left: Side, right: Side): boolean {
  const marked = (s: Side): number => s.rows.filter((r) => /^\(?[a-dA-D][.)]$|^\(?[क-घ][.)]$/u.test(r[0]!.text)).length / s.rows.length;
  return marked(left) > 0.3 && marked(right) > 0.5;
}

function findGutter(lines: Line[], m: Metrics): number | null {
  const x0 = Math.min(...lines.map((l) => l.x0));
  const x1 = Math.max(...lines.map((l) => l.x1));
  const width = x1 - x0;
  const minGap = Math.max(m.charWidth * 2, m.wordGap * 2.5);
  let best: { x: number; score: number } | null = null;
  for (let x = x0 + width * 0.2; x <= x1 - width * 0.2; x += m.charWidth / 2) {
    let crossing = 0;
    const left: Word[][] = [];
    const right: Word[][] = [];
    const gaps: number[] = [];
    for (const l of lines) {
      const before = l.words.filter((w) => w.x1 <= x);
      const after = l.words.filter((w) => w.x0 >= x);
      const hit = before.length + after.length < l.words.length;
      const gap = before.length && after.length ? after[0]!.x0 - before[before.length - 1]!.x1 : Infinity;
      if (hit || gap < minGap) {
        crossing++;
        continue;
      }
      if (before.length) left.push(before);
      if (after.length) right.push(after);
      if (gap !== Infinity) gaps.push(gap);
    }
    if (crossing > Math.max(2, lines.length * 0.25) || gaps.length < MIN_LINES - 1) continue;
    if (left.length < MIN_LINES || right.length < MIN_LINES) continue;
    const a = side(left);
    const b = side(right);
    if (b.x0 - a.x1 < minGap * 0.8) continue;
    if (!looksLikeProse(a) || !looksLikeProse(b) || readsAcross(a, b)) continue;
    const score = (b.x0 - a.x1) / m.charWidth - crossing * 2;
    if (!best || score > best.score) best = { x: (a.x1 + b.x0) / 2, score };
  }
  return best ? best.x : null;
}

/**
 * Splits words into blocks in reading order. Lines that run across the gutter,
 * such as a title, end one pair of columns and start the next. Returns a single
 * block unless the page clearly has columns.
 */
export function splitColumns(words: Word[], m: Metrics, tolerance: number): Block[] {
  const lines = groupLines(words, tolerance, m.wordHeight);
  if (lines.length < MIN_LINES) return [{ words }];
  const gutter = findGutter(lines, m);
  if (gutter === null) return [{ words }];
  const pageLeft = Math.min(...lines.map((l) => l.x0));

  const blocks: Block[] = [];
  let left: Word[] = [];
  let right: Word[] = [];
  let across: Word[] = [];
  const flushAcross = (): void => {
    if (across.length) blocks.push({ words: across, left: pageLeft });
    across = [];
  };
  const flushColumns = (): void => {
    for (const col of [left, right]) if (col.length) blocks.push(...splitColumns(col, m, tolerance));
    left = [];
    right = [];
  };
  for (const l of lines) {
    const before = l.words.filter((w) => (w.x0 + w.x1) / 2 < gutter);
    const after = l.words.filter((w) => (w.x0 + w.x1) / 2 >= gutter);
    const last = before[before.length - 1];
    const crosses =
      l.words.some((w) => w.x0 < gutter && w.x1 > gutter) ||
      (last !== undefined && after.length > 0 && after[0]!.x0 - last.x1 < m.wordGap * 2 && !isMarker(last.text));
    if (crosses) {
      flushColumns();
      across.push(...l.words);
    } else {
      flushAcross();
      left.push(...before);
      right.push(...after);
    }
  }
  flushAcross();
  flushColumns();
  return blocks;
}
