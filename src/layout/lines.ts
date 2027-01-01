import type { Line, Metrics, Word } from './types.ts';
import { displayWidth } from './width.ts';

export function median(values: number[]): number {
  return quantile(values, 0.5);
}

export function quantile(values: number[], q: number): number {
  if (!values.length) return 0;
  const s = [...values].sort((a, b) => a - b);
  const at = (s.length - 1) * q;
  const lo = Math.floor(at);
  return s[lo]! + (s[Math.ceil(at)]! - s[lo]!) * (at - lo);
}

const centre = (w: Word): number => (w.y0 + w.y1) / 2;
const hasLetter = (t: string): boolean => /[\p{L}\p{N}]/u.test(t);

export function medianHeight(words: Word[]): number {
  const real = words.filter((w) => hasLetter(w.text) && displayWidth(w.text) >= 2);
  return median((real.length ? real : words).map((w) => w.y1 - w.y0)) || 1;
}

/**
 * Groups words into lines. Words are taken left to right and compared with the
 * nearest words already on each line, so a line that drifts up or down (skew,
 * or a curved page) still holds together.
 */
export function groupLines(words: Word[], tolerance: number, wordHeight = medianHeight(words)): Line[] {
  const limit = tolerance * wordHeight;
  const open: { words: Word[] }[] = [];
  for (const w of [...words].sort((a, b) => a.x0 - b.x0 || a.y0 - b.y0)) {
    let best: { words: Word[] } | null = null;
    let bestDistance = limit;
    for (const line of open) {
      const last = line.words[line.words.length - 1]!;
      // Two words stacked over the same spot can't be on one line.
      const overlap = Math.min(last.x1, w.x1) - Math.max(last.x0, w.x0);
      if (overlap > 0.5 * Math.min(last.x1 - last.x0, w.x1 - w.x0)) continue;
      const recent = line.words.slice(-3);
      const y = recent.reduce((s, r) => s + centre(r), 0) / recent.length;
      const d = Math.abs(centre(w) - y);
      if (d < bestDistance) {
        best = line;
        bestDistance = d;
      }
    }
    if (best) best.words.push(w);
    else open.push({ words: [w] });
  }
  return open.map(({ words: ws }) => toLine(ws)).sort((a, b) => a.cy - b.cy || a.x0 - b.x0);
}

export function toLine(words: Word[]): Line {
  const ws = [...words].sort((a, b) => a.x0 - b.x0);
  const letters = ws.filter((w) => hasLetter(w.text));
  return {
    words: ws,
    x0: ws[0]!.x0,
    x1: Math.max(...ws.map((w) => w.x1)),
    cy: median((letters.length ? letters : ws).map(centre)),
  };
}

/** Slope of the text lines (rise over run), from a straight-line fit to each line. */
export function estimateSlope(words: Word[], tolerance: number): number {
  const wordHeight = medianHeight(words);
  const fits: { slope: number; weight: number }[] = [];
  for (const line of groupLines(words, tolerance, wordHeight)) {
    const ws = line.words.filter((w) => hasLetter(w.text));
    const run = line.x1 - line.x0;
    if (ws.length < 3 || run < wordHeight * 5) continue;
    const xs = ws.map((w) => (w.x0 + w.x1) / 2);
    const ys = ws.map(centre);
    const mx = xs.reduce((a, b) => a + b) / xs.length;
    const my = ys.reduce((a, b) => a + b) / ys.length;
    let top = 0;
    let bottom = 0;
    xs.forEach((x, i) => {
      top += (x - mx) * (ys[i]! - my);
      bottom += (x - mx) ** 2;
    });
    if (bottom > 0) fits.push({ slope: top / bottom, weight: run });
  }
  if (fits.length < 2) return 0;
  // Weighted median: long lines count for more, odd ones don't pull it.
  fits.sort((a, b) => a.slope - b.slope);
  let half = fits.reduce((s, f) => s + f.weight, 0) / 2;
  const slope = fits.find((f) => (half -= f.weight) <= 0)!.slope;
  return Math.abs(slope) < 0.004 || Math.abs(slope) > 0.2 ? 0 : slope;
}

/** Turns the page so lines are level. Box heights lose the part skew added. */
export function level(words: Word[], slope: number): Word[] {
  if (slope === 0) return words;
  const cos = 1 / Math.hypot(1, slope);
  const sin = slope * cos;
  return words.map((w) => {
    const width = w.x1 - w.x0;
    const cx = (w.x0 + w.x1) / 2;
    const cy = centre(w);
    const x = cx * cos + cy * sin;
    const y = cy * cos - cx * sin;
    const h = Math.max((w.y1 - w.y0) * 0.5, w.y1 - w.y0 - width * Math.abs(slope));
    return { ...w, x0: x - width / 2, x1: x + width / 2, y0: y - h / 2, y1: y + h / 2 };
  });
}

export function measure(words: Word[], lines: Line[]): Metrics {
  const wordHeight = medianHeight(words);
  const widths: number[] = [];
  for (const w of words) {
    const n = displayWidth(w.text);
    if (n >= 3 && hasLetter(w.text)) widths.push((w.x1 - w.x0) / n);
  }
  if (!widths.length) for (const w of words) widths.push((w.x1 - w.x0) / Math.max(1, displayWidth(w.text)));
  const charWidth = Math.max(1, median(widths));
  const gaps: number[] = [];
  for (const l of lines) {
    // The gap after a one-character first word may belong to a bullet.
    for (let i = displayWidth(l.words[0]!.text) <= 1 ? 2 : 1; i < l.words.length; i++) {
      const gap = l.words[i]!.x0 - l.words[i - 1]!.x1;
      if (gap > 0 && gap < charWidth * 2.5) gaps.push(gap);
    }
  }
  return { wordHeight, charWidth, wordGap: gaps.length ? median(gaps) : charWidth * 0.8 };
}
