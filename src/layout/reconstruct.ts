/**
 * Rebuilds a page's text from word boxes. Pure: no DOM, no OCR library.
 *
 *   words → level → columns → lines → list markers → columns of text → string
 */
import { splitColumns, type Block } from './columns.ts';
import { estimateSlope, groupLines, level, measure, median, medianHeight, quantile, toLine } from './lines.ts';
import { findBullets, isMarker, repairMarker, repairSequence, unglueBullets } from './markers.ts';
import { DEFAULT_LAYOUT, UNREAD, type LayoutOptions, type Line, type Metrics, type Word } from './types.ts';
import { displayWidth } from './width.ts';

export interface LayoutResult {
  text: string;
  /** More than 1 when the page was read as separate columns. */
  blocks: number;
}

/** A piece of a line that starts at a measured position, such as a table cell. */
interface Cell {
  x: number;
  text: string;
  /** Column in the output text. */
  column: number;
}

interface Row {
  cells: Cell[];
  cy: number;
}

function clean(words: Word[], minConfidence: number): Word[] {
  const out: Word[] = [];
  for (const w of words) {
    // OCR adds an invisible joiner after a final halant; it serves no purpose there.
    const text = w.text.normalize('NFC').replace(/\u094d\u200c(?![\p{L}])/gu, '\u094d').replace(/\s+/gu, ' ').trim();
    if (!text || !(w.x1 > w.x0) || !(w.y1 > w.y0) || w.confidence < minConfidence) continue;
    out.push({ ...w, text });
  }
  const h = out.length ? medianHeight(out) : 0;
  // Table borders read as letters: a tall upright stroke.
  return out.filter((w) => !(/^[|¦]+$/.test(w.text) && w.y1 - w.y0 > h * 1.5));
}

/** A lone mark OCR wasn't sure of, usually the page's edge or a speck of dirt. */
const isStray = (words: Word[]): boolean =>
  words.length === 1 && words[0]!.confidence < 70 && words[0]!.text.length <= 2 && !/[\p{L}\p{N}•]/u.test(words[0]!.text);

/** Snaps line starts that are nearly equal to one shared position. */
function snapIndents(xs: number[], tolerance: number): number[] {
  const order = xs.map((x, i) => ({ x, i })).sort((a, b) => a.x - b.x);
  const out = [...xs];
  for (let i = 0; i < order.length; ) {
    let j = i + 1;
    while (j < order.length && order[j]!.x - order[j - 1]!.x <= tolerance * 0.5 && order[j]!.x - order[i]!.x <= tolerance) j++;
    const mid = median(order.slice(i, j).map((o) => o.x));
    for (let k = i; k < j; k++) out[order[k]!.i] = mid;
    i = j;
  }
  return out;
}

/** The text edge, ignoring a stray speck in the margin. */
function leftEdge(lines: Line[], xs: number[], m: Metrics): number {
  const order = xs.map((x, i) => ({ x, line: lines[i]! })).sort((a, b) => a.x - b.x);
  for (const [i, { x, line }] of order.entries()) {
    const w = line.words[0]!;
    const speck = line.words.length === 1 && displayWidth(w.text) <= 1 && w.confidence < 50;
    if (!speck || i === order.length - 1) return x;
    if (order[i + 1]!.x - x < m.charWidth) return x;
  }
  return 0;
}

/** Joins words into cells. A new cell starts wherever the gap is clearly more than a space. */
function toRow(line: Line, x0: number, bullet: boolean, m: Metrics): Row {
  const wide = Math.max(m.charWidth * 1.9, m.wordGap * 2.2);
  const cells: Cell[] = [];
  line.words.forEach((w, i) => {
    const text = i === 0 ? (bullet ? '•' : repairMarker(w.text)) : w.text;
    const prev = line.words[i - 1];
    const cell = cells[cells.length - 1];
    if (!prev || !cell) {
      cells.push({ x: x0, text, column: 0 });
      return;
    }
    const gap = w.x0 - prev.x1;
    // The gap after a list marker is part of the list's style, not a table.
    const afterMarker = i === 1 && isMarker(cell.text) && gap < m.charWidth * 5;
    if (gap > wide && !afterMarker) cells.push({ x: w.x0, text, column: 0 });
    else cell.text += ` ${text}`;
  });
  return { cells, cy: line.cy };
}

/**
 * Gives every cell a text column. Within a run of rows that have cells, the
 * same x always gets the same column, and a stop moves right (taking later
 * ones with it) when any row's text is too long to reach it. So tables stay
 * aligned and words never collide.
 */
function assignColumns(rows: Row[], left: number, unit: number): void {
  const natural = (x: number): number => Math.max(0, Math.round((x - left) / unit));
  for (let i = 0; i < rows.length; ) {
    let j = i + 1;
    if (rows[i]!.cells.length > 1) while (j < rows.length && rows[j]!.cells.length > 1) j++;
    const block = rows.slice(i, j);
    const cells = block
      .flatMap((row) => row.cells.map((cell, index) => ({ cell, previous: row.cells[index - 1] })))
      .sort((a, b) => a.cell.x - b.cell.x);
    let offset = 0;
    for (let a = 0; a < cells.length; ) {
      let b = a + 1;
      while (b < cells.length && cells[b]!.cell.x - cells[a]!.cell.x <= unit * 0.7) b++;
      const stop = cells.slice(a, b);
      const at = natural(median(stop.map((s) => s.cell.x))) + offset;
      const needed = Math.max(...stop.map(({ previous }) => (previous ? previous.column + displayWidth(previous.text) + 2 : 0)));
      if (needed > at) offset += needed - at;
      for (const s of stop) s.cell.column = Math.max(at, needed);
      a = b;
    }
    i = j;
  }
}

/**
 * Rounding can turn equal steps of 4.7 columns into 5 then 4. If every indent
 * is close to a multiple of the smallest one, use exact multiples instead.
 */
function evenIndents(rows: Row[], starts: number[], left: number, unit: number): void {
  const indents = rows.map((r, i) => (r.cells.length === 1 ? (starts[i]! - left) / unit : 0));
  const real = indents.filter((n) => n >= 1.5);
  if (!real.length) return;
  const step = Math.min(...real);
  if (!real.every((n) => Math.abs(n / step - Math.round(n / step)) < 0.15)) return;
  const columns = Math.round(step);
  rows.forEach((row, i) => {
    if (indents[i]! >= 1.5) row.cells[0]!.column = Math.round(indents[i]! / step) * columns;
  });
}

/** A wrapped list item lines up with the text above it, not the marker. */
function alignWrappedItems(rows: Row[], lines: Line[], starts: number[], m: Metrics): void {
  let item: { textX: number; column: number } | null = null;
  rows.forEach((row, i) => {
    const words = lines[i]!.words;
    const first = row.cells[0]!;
    if (words.length > 1 && isMarker(first.text.split(' ')[0]!)) {
      item = { textX: words[1]!.x0, column: first.column + displayWidth(first.text.split(' ')[0]!) + 1 };
    } else if (item && row.cells.length === 1 && Math.abs(starts[i]! - item.textX) <= m.charWidth * 0.9) {
      first.column = item.column;
    } else {
      item = null;
    }
  });
}

function blockText({ words, left: edge }: Block, m: Metrics, o: LayoutOptions): string[] {
  let lines = groupLines(words, o.lineTolerance, m.wordHeight);
  if (o.normaliseBullets) lines = unglueBullets(lines, m);
  const isBullet = o.normaliseBullets ? findBullets(lines, m) : lines.map(() => false);
  // Unread ink that didn't prove to be a bullet must not affect indents.
  const kept = lines.flatMap((l, i) => {
    const words = l.words.filter((w, k) => w.text !== UNREAD || (k === 0 && isBullet[i]));
    if (!words.length || isStray(words)) return [];
    return [{ line: toLine(words), bullet: isBullet[i]! }];
  });
  lines = repairSequence(kept.map((k) => k.line), m);
  const bullets = kept.map((k) => k.bullet);
  const starts = snapIndents(lines.map((l) => l.x0), m.charWidth);
  const left = edge ?? leftEdge(lines, starts, m);
  const rows = lines.map((l, i) => toRow(l, starts[i]!, bullets[i]!, m));
  const unit = m.charWidth / o.spacing;
  assignColumns(rows, left, unit);
  evenIndents(rows, starts, left, unit);
  alignWrappedItems(rows, lines, starts, m);

  const steps = lines.slice(1).map((l, i) => l.cy - lines[i]!.cy);
  // The lower part of the range is the spacing inside paragraphs. The cap stops
  // a page of widely spaced single lines from setting its own norm.
  const spacing = Math.min(quantile(steps, 0.3), m.wordHeight * 2.4);

  const out: string[] = [];
  rows.forEach((row, i) => {
    if (i > 0 && steps[i - 1]! > spacing * o.paragraphGap) out.push('');
    let line = '';
    for (const cell of row.cells) line += ' '.repeat(Math.max(line ? 1 : 0, cell.column - displayWidth(line))) + cell.text;
    out.push(line);
  });
  return out;
}

export function reconstruct(input: Word[], options: Partial<LayoutOptions> = {}): LayoutResult {
  const o: LayoutOptions = { ...DEFAULT_LAYOUT, ...options };
  let words = clean(input, o.minConfidence);
  if (!words.length) return { text: '', blocks: 0 };
  words = level(words, estimateSlope(words, o.lineTolerance));
  const m = measure(words, groupLines(words, o.lineTolerance));
  const blocks = o.columns === 'auto' ? splitColumns(words, m, o.lineTolerance) : [{ words }];
  return { text: blocks.map((b) => blockText(b, m, o).join('\n')).join('\n\n'), blocks: blocks.length };
}
