import { describe, expect, it } from 'vitest';
import { apply, chain, clampRect, invert, mapBounds, moveRect, processingMatrix, rectFrom, scaling, type Matrix, type Point } from '../../src/lib/geometry.ts';
import { graphemes } from '../../src/lib/graphemes.ts';
import { compareNatural } from '../../src/lib/naturalSort.ts';

describe('natural sort', () => {
  it('orders numbers by value', () => {
    expect(['10.jpg', '2.jpg', '1.jpg'].sort(compareNatural)).toEqual(['1.jpg', '2.jpg', '10.jpg']);
    expect(['p10-2.png', 'p2-10.png', 'p2-9.png'].sort(compareNatural)).toEqual(['p2-9.png', 'p2-10.png', 'p10-2.png']);
  });
  it('handles case, zeros, long numbers and other scripts', () => {
    expect(['b1', 'A2', 'a1'].sort(compareNatural)).toEqual(['a1', 'A2', 'b1']);
    expect(['img010', 'img9', 'img0011'].sort(compareNatural)).toEqual(['img9', 'img010', 'img0011']);
    expect(['99999999999999999999999', '99999999999999999999998'].sort(compareNatural)[0]).toMatch(/8$/);
    expect(['पाठ 10', 'पाठ 2'].sort(compareNatural)).toEqual(['पाठ 2', 'पाठ 10']);
  });
  it('is a consistent ordering', () => {
    expect(compareNatural('a', 'a')).toBe(0);
    expect(Math.sign(compareNatural('1', '01'))).toBe(-Math.sign(compareNatural('01', '1')));
  });
});

describe('coordinates', () => {
  const near = (a: Point, b: Point): void => {
    expect(a.x).toBeCloseTo(b.x, 6);
    expect(a.y).toBeCloseTo(b.y, 6);
  };
  const source = { width: 3000, height: 4000 };
  it.each([[1, 0], [0.5, 0], [2.4, 0.05], [0.33, -0.12]])('scale %d, turn %d: source to processed and back', (scale, turn) => {
    const { matrix, width, height } = processingMatrix(source, scale, turn);
    for (const p of [{ x: 0, y: 0 }, { x: 3000, y: 4000 }, { x: 1234, y: 567 }]) {
      const q = apply(matrix, p);
      expect(q.x).toBeGreaterThanOrEqual(-1);
      expect(q.y).toBeGreaterThanOrEqual(-1);
      expect(q.x).toBeLessThanOrEqual(width + 1);
      expect(q.y).toBeLessThanOrEqual(height + 1);
      near(apply(invert(matrix), q), p);
    }
  });
  it.each([0.1, 0.37, 1, 4])('a drag at zoom %d selects the same source pixels', (zoom) => {
    const view: Matrix = scaling(zoom);
    const back = invert(view);
    const r = rectFrom(apply(back, { x: 900 * zoom, y: 500 * zoom }), apply(back, { x: 300 * zoom, y: 200 * zoom }));
    near(r, { x: 300, y: 200 });
    near({ x: r.width, y: r.height }, { x: 600, y: 300 });
  });
  it('a drag on the processed picture maps to the same place as on the original', () => {
    const { matrix } = processingMatrix(source, 1.5, 0.04);
    const view = chain(matrix, scaling(0.25));
    const p = { x: 812, y: 2044 };
    near(apply(invert(view), apply(scaling(0.25), apply(matrix, p))), p);
  });
  it('bounds contain a turned rectangle', () => {
    const b = mapBounds(processingMatrix(source, 1, 0.1).matrix, { x: 100, y: 100, width: 1000, height: 50 });
    expect(b.height).toBeGreaterThan(1000 * Math.sin(0.1));
  });
  it('clamps and moves inside the image', () => {
    expect(clampRect({ x: -10, y: 5, width: 50, height: 500 }, 30, 100)).toEqual({ x: 0, y: 5, width: 30, height: 95 });
    expect(moveRect({ x: 10, y: 10, width: 20, height: 20 }, 500, -500, 100, 100)).toEqual({ x: 80, y: 0, width: 20, height: 20 });
  });
});

describe('graphemes', () => {
  it('never splits a conjunct or a vowel sign', () => {
    expect(graphemes('विद्यार्थी')).toEqual(['वि', 'द्या', 'र्थी']);
    expect(graphemes('क्षेत्र a')).toEqual(['क्षे', 'त्र', ' ', 'a']);
    expect(graphemes('र्‍याल')).toEqual(['र्‍या', 'ल']);
  });
});
