import { readFileSync } from 'node:fs';
import { PDFDocument } from 'pdf-lib';
import { describe, expect, it } from 'vitest';
import { buildScanPdf, type ScanOptions } from '../../src/pdf/scans.ts';

const bytes = readFileSync(new URL('../fixtures/images/exif-6.jpg', import.meta.url));
const jpeg = new Blob([bytes]);
const sizes = async (options: ScanOptions, n = 1): Promise<[number, number][]> => {
  const doc = await PDFDocument.load(await buildScanPdf(Array<Blob>(n).fill(jpeg), options));
  return doc.getPages().map((p) => [Math.round(p.getWidth()), Math.round(p.getHeight())]);
};

describe('scanned pages PDF', () => {
  it('gives every image one page of the chosen paper', async () => {
    const a4 = await sizes({ pageSize: 'a4', margin: 0 }, 3);
    expect(a4).toHaveLength(3);
    expect([...a4[0]!].sort((a, b) => a - b)).toEqual([595, 842]);
    expect([...(await sizes({ pageSize: 'letter', margin: 36 }))[0]!].sort((a, b) => a - b)).toEqual([612, 792]);
  });
  it('can match the shape of the image', async () => {
    const image = await (await PDFDocument.create()).embedJpg(bytes);
    const [[w, h]] = (await sizes({ pageSize: 'image', margin: 0 })) as [[number, number]];
    expect(w / h).toBeCloseTo(image.width / image.height, 1);
  });
});
