import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { blackAndWhite, estimateSkew, improveContrast, otsu, type Gray } from '../../src/image/filters.ts';
import { nameUnsupported, readHeader, sniffType } from '../../src/image/header.ts';

const file = (n: string): Uint8Array => new Uint8Array(readFileSync(new URL(`../fixtures/images/${n}`, import.meta.url)));
const text = (s: string): Uint8Array => Uint8Array.from(s, (c) => c.charCodeAt(0));

/** Dashed "text" lines on paper, tilted by some degrees. */
function page(deg: number, paper: (x: number, y: number) => number = () => 240): Gray {
  const width = 600;
  const height = 500;
  const data = new Uint8ClampedArray(width * height);
  const slope = Math.tan((deg * Math.PI) / 180);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const line = y - (x - width / 2) * slope;
      const ink = x > 80 && x < 520 && line > 80 && line < 420 && line % 30 < 9 && x % 11 < 6;
      data[y * width + x] = paper(x, y) * (ink ? 0.25 : 1);
    }
  }
  return { data, width, height };
}

describe('estimateSkew', () => {
  it.each([-6, -2.5, 0, 1, 4, 7])('finds a tilt of %s degrees', (deg) => {
    expect(Math.abs(estimateSkew(page(deg)) - deg)).toBeLessThanOrEqual(0.3);
  });
  it('leaves a blank page alone', () => {
    expect(estimateSkew({ data: new Uint8ClampedArray(40000).fill(250), width: 200, height: 200 })).toBe(0);
  });
});

describe('contrast and threshold', () => {
  it('evens out a shadow so one threshold separates ink from paper', () => {
    const shadow = (x: number): number => 235 - (x / 600) * 150;
    const g = page(0, shadow);
    const clean = page(0);
    improveContrast(g);
    blackAndWhite(g);
    let wrong = 0;
    for (let i = 0; i < g.data.length; i++) if (g.data[i]! < 128 !== clean.data[i]! < 128) wrong++;
    expect(wrong / g.data.length).toBeLessThan(0.005);
  });
  it('does not turn a blank page into noise', () => {
    const data = new Uint8ClampedArray(40000).map((_, i) => 245 + (i % 3));
    improveContrast({ data, width: 200, height: 200 });
    expect(Math.min(...data)).toBeGreaterThan(200);
  });
  it('puts the threshold between two levels', () => {
    const t = otsu(new Uint8ClampedArray(1000).map((_, i) => (i % 5 ? 220 : 30)));
    expect(t).toBeGreaterThan(30);
    expect(t).toBeLessThan(220);
  });
});

describe('file headers', () => {
  it('reads size and EXIF orientation', () => {
    expect(readHeader(file('table.png'))).toMatchObject({ type: 'png', width: 1100, orientation: 1 });
    expect(readHeader(file('exif-6.jpg'))).toMatchObject({ type: 'jpeg', orientation: 6 });
  });
  it('copes with files cut short at any point', () => {
    const jpg = file('exif-6.jpg');
    for (let n = 0; n < 400; n += 7) expect(() => readHeader(jpg.slice(0, n))).not.toThrow();
  });
  it('goes by content, and names what it cannot open', () => {
    expect(sniffType(text('hello there'))).toBeNull();
    expect(nameUnsupported(text('\0\0\0\x18ftypheic'))).toBe('HEIC');
    expect(nameUnsupported(text('%PDF-1.7    '))).toBe('PDF');
  });
});
