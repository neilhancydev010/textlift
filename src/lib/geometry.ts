/**
 * Coordinates. Three spaces are in play:
 *
 *   source     pixels of the original image, after EXIF rotation
 *   processed  pixels of the image given to OCR (scaled and straightened)
 *   view       CSS pixels inside the viewer
 *
 * Selections are stored in source space and mapped with the matrices here, so
 * zoom, pixel ratio and preprocessing never touch the stored value.
 */
export interface Point {
  x: number;
  y: number;
}
export interface Rect extends Point {
  width: number;
  height: number;
}

/** [a b c d e f], the same order as CSS matrix() and DOMMatrix. */
export type Matrix = readonly [number, number, number, number, number, number];

export const scaling = (s: number): Matrix => [s, 0, 0, s, 0, 0];
export const translation = (x: number, y: number): Matrix => [1, 0, 0, 1, x, y];
export const rotation = (radians: number): Matrix => {
  const c = Math.cos(radians);
  const s = Math.sin(radians);
  return [c, s, -s, c, 0, 0];
};

/** The matrix that applies `first`, then `second`. */
export function chain(first: Matrix, second: Matrix): Matrix {
  const [a, b, c, d, e, f] = first;
  const [A, B, C, D, E, F] = second;
  return [A * a + C * b, B * a + D * b, A * c + C * d, B * c + D * d, A * e + C * f + E, B * e + D * f + F];
}

export function invert([a, b, c, d, e, f]: Matrix): Matrix {
  const det = a * d - b * c;
  if (!det) throw new Error('Matrix cannot be inverted');
  return [d / det, -b / det, -c / det, a / det, (c * f - d * e) / det, (b * e - a * f) / det];
}

export const apply = ([a, b, c, d, e, f]: Matrix, p: Point): Point => ({ x: a * p.x + c * p.y + e, y: b * p.x + d * p.y + f });

export const corners = (r: Rect): [Point, Point, Point, Point] => [
  { x: r.x, y: r.y },
  { x: r.x + r.width, y: r.y },
  { x: r.x + r.width, y: r.y + r.height },
  { x: r.x, y: r.y + r.height },
];

/** Smallest upright rectangle around a mapped rectangle. */
export function mapBounds(m: Matrix, r: Rect): Rect {
  const ps = corners(r).map((p) => apply(m, p));
  const x = Math.min(...ps.map((p) => p.x));
  const y = Math.min(...ps.map((p) => p.y));
  return { x, y, width: Math.max(...ps.map((p) => p.x)) - x, height: Math.max(...ps.map((p) => p.y)) - y };
}

export function rectFrom(a: Point, b: Point): Rect {
  return { x: Math.min(a.x, b.x), y: Math.min(a.y, b.y), width: Math.abs(a.x - b.x), height: Math.abs(a.y - b.y) };
}

export function clampRect(r: Rect, width: number, height: number): Rect {
  const x = Math.min(Math.max(0, r.x), width);
  const y = Math.min(Math.max(0, r.y), height);
  return {
    x,
    y,
    width: Math.max(0, Math.min(r.x + r.width, width) - x),
    height: Math.max(0, Math.min(r.y + r.height, height) - y),
  };
}

/** Moves a rectangle without changing its size, stopping at the edges. */
export function moveRect(r: Rect, dx: number, dy: number, width: number, height: number): Rect {
  return { ...r, x: Math.min(Math.max(0, r.x + dx), width - r.width), y: Math.min(Math.max(0, r.y + dy), height - r.height) };
}

/**
 * Source → processed: scale, then rotate about the centre into a canvas just
 * large enough to hold the turned page.
 */
export function processingMatrix(
  source: { width: number; height: number },
  scale: number,
  radians: number,
): { matrix: Matrix; width: number; height: number } {
  const w = source.width * scale;
  const h = source.height * scale;
  const cos = Math.abs(Math.cos(radians));
  const sin = Math.abs(Math.sin(radians));
  const width = Math.max(1, Math.round(w * cos + h * sin));
  const height = Math.max(1, Math.round(w * sin + h * cos));
  const matrix = chain(chain(chain(scaling(scale), translation(-w / 2, -h / 2)), rotation(radians)), translation(width / 2, height / 2));
  return { matrix, width, height };
}
