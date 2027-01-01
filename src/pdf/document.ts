import {
  PDFDocument,
  PDFName,
  PDFString,
  type PDFContext,
  type PDFRef,
} from 'pdf-lib';
import { loadFont, subsetFont, type FontFiles, type FontKey, type LoadedFont } from './fonts.ts';
import { columnWidth, findMissing, naturalWidth, typesetLine, type Fonts, type PlacedRun, type TypesetLine } from './typeset.ts';

export interface PdfOptions {
  pageSize: 'a4' | 'letter';
  /** Points, or 'auto' to shrink each image's text until its longest line fits. */
  fontSize: number | 'auto';
  /** Points. */
  margin: number;
  pageNumbers: boolean;
}

export const PAGE_SIZES = { a4: [595.28, 841.89], letter: [612, 792] } as const;
const AUTO_MAX = 11;
const AUTO_MIN = 7;
/** Line height as a multiple of font size. Devanagari needs the room for marks. */
const LEADING = 1.4;

const hex4 = (n: number): string => n.toString(16).padStart(4, '0').toUpperCase();
const utf16 = (s: string): string => Array.from({ length: s.length }, (_, i) => hex4(s.charCodeAt(i))).join('');
const num = (n: number): string => {
  const s = n.toFixed(3).replace(/\.?0+$/, '');
  return s === '-0' || s === '' ? '0' : s;
};

/**
 * Collects the glyphs a font needs. A code is given to each (glyph, text) pair
 * instead of each glyph, because one glyph can stand for different characters
 * depending on its cluster, and ToUnicode allows only one answer per code.
 */
class FontUse {
  private codes = new Map<string, number>();
  readonly entries: { gid: number; text: string }[] = [{ gid: 0, text: '' }];
  readonly font: LoadedFont;
  constructor(font: LoadedFont) {
    this.font = font;
  }
  code(gid: number, text: string): number {
    const key = `${gid}|${text}`;
    let code = this.codes.get(key);
    if (code === undefined) {
      code = this.entries.length;
      this.entries.push({ gid, text });
      this.codes.set(key, code);
    }
    return code;
  }
}

function runOperators(run: PlacedRun, use: FontUse, x: number, y: number, size: number): string {
  const { upem } = use.font;
  const ops: string[] = [`/${run.font === 'mono' ? 'FM' : 'FD'} ${num(size)} Tf`, `1 0 0 1 ${num(x)} ${num(y)} Tm`];
  let array = '';
  let hex = '';
  let rise = 0;
  let drift = 0; // where the viewer's pen is, minus where it should be
  const endHex = (): void => {
    if (hex) array += `<${hex}>`;
    hex = '';
  };
  const endArray = (): void => {
    endHex();
    if (array) ops.push(`[${array}] TJ`);
    array = '';
  };
  for (const g of run.glyphs) {
    if (g.dy !== rise) {
      endArray();
      ops.push(`${num((g.dy * size) / upem)} Ts`);
      rise = g.dy;
    }
    const adjust = drift - g.dx;
    if (adjust !== 0) {
      endHex();
      array += num((adjust * 1000) / upem);
    }
    hex += hex4(use.code(g.gid, g.text));
    drift = g.dx + use.font.glyphWidth(g.gid) - g.advance;
  }
  endArray();
  if (rise !== 0) ops.push('0 Ts');
  return ops.join('\n');
}

const touches = (a: PlacedRun, b: PlacedRun): boolean => b.x - (a.x + a.width) < 0.01;

function lineOperators(line: TypesetLine, uses: Record<FontKey, FontUse>, x0: number, y: number, size: number): string[] {
  const out: string[] = [];
  const cw = columnWidth(size);
  const space = uses.mono.font.shape(' ')[0]!;
  for (let i = 0; i < line.runs.length; ) {
    const first = line.runs[i]!;
    const prev = line.runs[i - 1];
    if (prev) {
      // A real space character, so copied words stay apart in every viewer.
      const s: PlacedRun = { font: 'mono', text: ' ', glyphs: [space], width: cw, x: prev.x + prev.width };
      out.push(runOperators(s, uses.mono, x0 + s.x, y, size));
    }
    // Runs that touch belong to one word, such as "क्षेत्र" and its comma.
    const word = [first];
    while (line.runs[++i] && touches(word[word.length - 1]!, line.runs[i]!)) word.push(line.runs[i]!);
    const ops = word.map((run) => runOperators(run, uses[run.font], x0 + run.x, y, size));
    // Where marks are shifted or a glyph has no text of its own, some viewers
    // guess at spaces or order, so state the text outright.
    const ambiguous = word.some((r) => r.glyphs.some((g) => g.text === '' || g.dx !== 0 || g.dy !== 0));
    if (ambiguous) out.push(`/Span <</ActualText <FEFF${utf16(word.map((r) => r.text).join(''))}>>> BDC`, ...ops, 'EMC');
    else out.push(...ops);
  }
  return out;
}

function toUnicodeCMap(use: FontUse): string {
  const rows = use.entries
    .map((e, code) => ({ ...e, code }))
    .filter((e) => e.code > 0 && e.text !== '')
    .map((e) => `<${hex4(e.code)}> <${utf16(e.text)}>`);
  const blocks: string[] = [];
  for (let i = 0; i < rows.length; i += 100) {
    const part = rows.slice(i, i + 100);
    blocks.push(`${part.length} beginbfchar\n${part.join('\n')}\nendbfchar`);
  }
  return `/CIDInit /ProcSet findresource begin
12 dict begin
begincmap
/CIDSystemInfo <</Registry (Adobe) /Ordering (UCS) /Supplement 0>> def
/CMapName /Adobe-Identity-UCS def
/CMapType 2 def
1 begincodespacerange
<0000> <FFFF>
endcodespacerange
${blocks.join('\n')}
endcmap
CMapName currentdict /CMap defineresource pop
end
end`;
}

async function embedFont(ctx: PDFContext, ref: PDFRef, use: FontUse, subsetWasm: Uint8Array): Promise<void> {
  const { font, entries } = use;
  const k = 1000 / font.upem;
  const data = await subsetFont(subsetWasm, font.data, new Set(entries.map((e) => e.gid)));
  const name = `TLIFTA+${font.key === 'mono' ? 'NotoSansMono' : 'NotoSansDevanagari'}-Regular`;
  const file = ctx.register(ctx.flateStream(data, { Length1: data.length }));
  const cidToGid = new Uint8Array(entries.length * 2);
  entries.forEach((e, i) => {
    cidToGid[i * 2] = e.gid >> 8;
    cidToGid[i * 2 + 1] = e.gid & 0xff;
  });
  const descriptor = ctx.register(
    ctx.obj({
      Type: 'FontDescriptor',
      FontName: name,
      Flags: font.key === 'mono' ? 33 : 4,
      FontBBox: [-1000, font.descent * k, 2000, font.ascent * k],
      ItalicAngle: 0,
      Ascent: font.ascent * k,
      Descent: font.descent * k,
      CapHeight: 714,
      StemV: 80,
      FontFile2: file,
    }),
  );
  const descendant = ctx.register(
    ctx.obj({
      Type: 'Font',
      Subtype: 'CIDFontType2',
      BaseFont: name,
      CIDSystemInfo: { Registry: PDFString.of('Adobe'), Ordering: PDFString.of('Identity'), Supplement: 0 },
      FontDescriptor: descriptor,
      DW: 0,
      W: [0, entries.map((e) => Number((font.glyphWidth(e.gid) * k).toFixed(2)))],
      CIDToGIDMap: ctx.register(ctx.flateStream(cidToGid)),
    }),
  );
  ctx.assign(
    ref,
    ctx.obj({
      Type: 'Font',
      Subtype: 'Type0',
      BaseFont: name,
      Encoding: 'Identity-H',
      DescendantFonts: [descendant],
      ToUnicode: ctx.register(ctx.flateStream(toUnicodeCMap(use))),
    }),
  );
}

export function openFonts(files: Pick<FontFiles, 'mono' | 'deva'>): Fonts {
  return { mono: loadFont('mono', files.mono), deva: loadFont('deva', files.deva) };
}

export function autoFontSize(text: string, fonts: Fonts, available: number): number {
  const natural = naturalWidth(text, fonts, 10) / 10;
  if (natural === 0) return AUTO_MAX;
  const fit = Math.floor((available / natural) * 10) / 10;
  return Math.max(AUTO_MIN, Math.min(AUTO_MAX, fit));
}

/** One PDF. Each text starts on a new page and runs on to more pages if needed. */
export async function buildPdf(texts: string[], options: PdfOptions, files: FontFiles, fonts = openFonts(files)): Promise<Uint8Array> {
  const doc = await PDFDocument.create({ updateMetadata: false });
  doc.setTitle('Extracted text');
  doc.setCreator('TextLift');
  doc.setProducer('TextLift (pdf-lib, HarfBuzz)');
  doc.setCreationDate(new Date());
  const ctx = doc.context;
  const [pageWidth, pageHeight] = PAGE_SIZES[options.pageSize];
  const { margin } = options;
  const available = pageWidth - margin * 2;
  const footerRoom = options.pageNumbers ? Math.max(0, 30 - margin) : 0;
  const uses: Record<FontKey, FontUse> = { mono: new FontUse(fonts.mono), deva: new FontUse(fonts.deva) };
  const refs: Record<FontKey, PDFRef> = { mono: ctx.nextRef(), deva: ctx.nextRef() };

  let pageCount = 0;
  const addPage = (ops: string[]): void => {
    pageCount++;
    if (options.pageNumbers) {
      const [footer] = typesetLine(`Page ${pageCount}`, fonts, 9, available);
      const y = Math.max(12, margin / 2 - 3);
      ops.push(...lineOperators(footer!, uses, (pageWidth - footer!.width) / 2, y, 9));
    }
    const page = doc.addPage([pageWidth, pageHeight]);
    const content = ctx.register(ctx.flateStream(`BT\n${ops.join('\n')}\nET`));
    page.node.set(PDFName.of('Contents'), content);
    page.node.set(PDFName.of('Resources'), ctx.obj({ Font: { FM: refs.mono, FD: refs.deva } }));
  };

  for (const text of texts) {
    const size = options.fontSize === 'auto' ? autoFontSize(text, fonts, available) : options.fontSize;
    const leading = size * LEADING;
    const top = pageHeight - margin - size;
    const bottom = margin + footerRoom;
    let ops: string[] = [];
    let y = top;
    let empty = true;
    const lines = text.replace(/\s+$/u, '').split(/\r\n?|\n/);
    for (const raw of lines) {
      for (const line of typesetLine(raw, fonts, size, available)) {
        if (y < bottom && !empty) {
          addPage(ops);
          ops = [];
          y = top;
          empty = true;
        }
        if (line.runs.length) ops.push(...lineOperators(line, uses, margin, y, size));
        y -= leading;
        empty = false;
      }
    }
    addPage(ops);
  }

  for (const key of ['mono', 'deva'] as const) await embedFont(ctx, refs[key], uses[key], files.subsetWasm);
  return doc.save({ addDefaultPage: false });
}

export { findMissing };
