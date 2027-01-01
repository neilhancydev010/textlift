import { readFileSync } from 'node:fs';
import { getDocument } from 'pdfjs-dist/legacy/build/pdf.mjs';
import { describe, expect, it } from 'vitest';
import { LANGUAGES } from '../../src/ocr/languages.ts';
import { autoFontSize, buildPdf, openFonts, PAGE_SIZES, type PdfOptions } from '../../src/pdf/document.ts';
import { shareText } from '../../src/pdf/fonts.ts';
import { columnWidth, findMissing, typesetLine } from '../../src/pdf/typeset.ts';

const read = (p: string): Uint8Array => new Uint8Array(readFileSync(new URL(`../../${p}`, import.meta.url)));
const files = {
  mono: read('public/fonts/NotoSansMono-Regular.ttf'),
  deva: read('public/fonts/NotoSansDevanagari-Regular.ttf'),
  subsetWasm: read('node_modules/harfbuzzjs/dist/harfbuzz-subset.wasm'),
};
const fonts = openFonts(files);
const base: PdfOptions = { pageSize: 'a4', fontSize: 10, margin: 50, pageNumbers: false };
const width = PAGE_SIZES.a4[0] - 100;

interface Item { str: string; x: number; y: number; page: number }
async function extract(pdf: Uint8Array): Promise<{ pages: string[]; items: Item[] }> {
  const doc = await getDocument({ data: pdf, verbosity: 0 }).promise;
  const pages: string[] = [];
  const items: Item[] = [];
  for (let i = 1; i <= doc.numPages; i++) {
    const { items: its } = await (await doc.getPage(i)).getTextContent();
    let text = '';
    for (const t of its) {
      if (!('str' in t)) continue;
      text += t.str + (t.hasEOL ? '\n' : '');
      items.push({ str: t.str, x: t.transform[4], y: t.transform[5], page: i });
    }
    pages.push(text);
  }
  return { pages, items };
}

describe('PDF text', () => {
  it('gives back exactly the Devanagari that went in', async () => {
    const text = 'नेपाली भाषामा लेखिएको पाठ\nक्षेत्र, ज्ञान, श्री, विद्यार्थी, प्रश्न, कार्यक्रम\n१. ट्रक, हिन्दी, छः, रूँ, हृदय, दृष्टि, र्‍याल';
    expect((await extract(await buildPdf([text], base, files))).pages[0]!.trim()).toBe(text);
  });
  it('shares characters so copied text stays in logical order', () => {
    expect(shareText('कि', 2)).toEqual(['क', 'ि']);
    expect(shareText('र्थी', 3).join('')).toBe('र्थी');
    expect(shareText('क', 2)).toEqual(['क', '']);
  });
  it('starts each text on a new page and overflows when full', async () => {
    const long = Array.from({ length: 130 }, (_, i) => `line ${i + 1}`).join('\n');
    const { pages } = await extract(await buildPdf([long, 'second image'], { ...base, pageNumbers: true }, files));
    expect(pages).toHaveLength(4);
    expect(pages[3]).toContain('second image');
    expect(pages[2]).toContain('Page 3');
    expect(pages.join('').match(/line \d+/g)).toHaveLength(130);
  });
  it('keeps an empty text as an empty page', async () => {
    expect((await extract(await buildPdf(['a', '', 'b'], base, files))).pages).toHaveLength(3);
  });
});

describe('placement', () => {
  const cw = columnWidth(10);
  it('puts text at its column, whatever script comes before it', async () => {
    const { items } = await extract(await buildPdf(['सुन्तला       १०    250\napple      12    340'], base, files));
    const x = (s: string): number => items.find((i) => i.str.includes(s))!.x;
    expect(x('250')).toBeCloseTo(x('340'), 1);
    expect(x('१०')).toBeCloseTo(x('12'), 1);
  });
  it('indents by column', () => {
    const [line] = typesetLine('        deep', fonts, 10, width);
    expect(line!.runs[0]!.x).toBeCloseTo(8 * cw);
  });
  it('wraps with the indent kept, under the text of a list item', () => {
    const lines = typesetLine(`    • ${'word '.repeat(40)}`, fonts, 10, width);
    expect(lines.length).toBeGreaterThan(1);
    for (const l of lines.slice(1)) expect(l.runs[0]!.x).toBeCloseTo(6 * cw);
    for (const l of lines) expect(l.width).toBeLessThanOrEqual(width + 0.02);
  });
  it('breaks a word wider than the page between characters', () => {
    const word = 'विद्यार्थी'.repeat(40);
    const lines = typesetLine(word, fonts, 10, width);
    expect(lines.length).toBeGreaterThan(1);
    expect(lines.flatMap((l) => l.runs.map((r) => r.text)).join('')).toBe(word);
    for (const l of lines) expect(l.width).toBeLessThanOrEqual(width + 0.02);
  });
  it('never lets a long Devanagari cell run into the next one', () => {
    const [line] = typesetLine('क्षक्षक्षक्षक्षक्ष  next', fonts, 10, width);
    const [a, b] = line!.runs;
    expect(b!.x).toBeGreaterThanOrEqual(a!.x + a!.width + cw - 0.01);
  });
  it('auto size shrinks wide pages and leaves narrow ones alone', () => {
    expect(autoFontSize('short', fonts, width)).toBe(11);
    const size = autoFontSize('x'.repeat(95), fonts, width);
    expect(size).toBeLessThan(10);
    expect(typesetLine('x'.repeat(95), fonts, size, width)).toHaveLength(1);
  });
});

describe('fonts', () => {
  it('names characters that cannot be drawn', () => {
    expect(findMissing('ok 漢 नेपाली • – “quote” 漢', fonts)).toEqual(['漢']);
  });
  it.each(LANGUAGES.map((l) => [l.name, l.sample]))('%s can be exported', (_, sample) => {
    expect(findMissing(sample, fonts)).toEqual([]);
  });
});

describe('language files', () => {
  it.each(LANGUAGES.map((l) => [l.code, l.megabytes]))('%s is the size the menu says', (code, mb) => {
    const file = read(`node_modules/@tesseract.js-data/${code}/4.0.0_best_int/${code}.traineddata.gz`);
    expect(file.length / 1048576).toBeCloseTo(Number(mb), 0);
  });
});
