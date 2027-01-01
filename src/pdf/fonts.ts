import * as hb from 'harfbuzzjs';

export type FontKey = 'mono' | 'deva';

export interface FontFiles {
  mono: Uint8Array;
  deva: Uint8Array;
  /** harfbuzz-subset.wasm */
  subsetWasm: Uint8Array;
}

/** One glyph placed relative to the pen, in font units. */
export interface ShapedGlyph {
  gid: number;
  /** The logical characters this glyph stands for when text is copied. */
  text: string;
  dx: number;
  dy: number;
  advance: number;
}

export interface LoadedFont {
  key: FontKey;
  data: Uint8Array;
  upem: number;
  ascent: number;
  descent: number;
  covers(codePoint: number): boolean;
  glyphWidth(gid: number): number;
  shape(text: string): ShapedGlyph[];
}

export const DEVANAGARI = /[\u0900-\u097f\ua8e0-\ua8ff\u1cd0-\u1cff]/u;

/**
 * Shares a cluster's characters among its glyphs, in drawing order. HarfBuzz
 * moves the vowel sign "ि" before its consonant; giving the first glyph the
 * first character means a viewer that reads glyph by glyph still gets "कि"
 * rather than "िक".
 */
export function shareText(cluster: string, glyphCount: number): string[] {
  const chars = [...cluster];
  if (glyphCount <= 1) return [cluster];
  const out: string[] = [];
  for (let i = 0; i < glyphCount; i++) {
    if (i === glyphCount - 1) out.push(chars.slice(i).join(''));
    else out.push(chars[i] ?? '');
  }
  return out;
}

export function loadFont(key: FontKey, data: Uint8Array): LoadedFont {
  const face = new hb.Face(new hb.Blob(data));
  const font = new hb.Font(face);
  const coverage = new Set(face.collectUnicodes());
  const extents = font.hExtents();
  const cache = new Map<string, ShapedGlyph[]>();

  const shape = (text: string): ShapedGlyph[] => {
    const hit = cache.get(text);
    if (hit) return hit;
    const buffer = new hb.Buffer();
    buffer.addText(text);
    buffer.setDirection(hb.Direction.LTR);
    buffer.setScript(key === 'deva' ? 'Deva' : 'Latn');
    buffer.setLanguage(key === 'deva' ? 'ne' : 'en');
    hb.shape(font, buffer);
    const infos = buffer.getGlyphInfos();
    const positions = buffer.getGlyphPositions();
    const starts = [...new Set(infos.map((g) => g.cluster))].sort((a, b) => a - b);
    const out: ShapedGlyph[] = [];
    for (let i = 0; i < infos.length; ) {
      const cluster = infos[i]!.cluster;
      let j = i;
      while (j < infos.length && infos[j]!.cluster === cluster) j++;
      const end = starts[starts.indexOf(cluster) + 1] ?? text.length;
      const shares = shareText(text.slice(cluster, end), j - i);
      for (let k = i; k < j; k++) {
        const p = positions[k]!;
        out.push({
          gid: infos[k]!.codepoint,
          text: shares[k - i]!,
          dx: p.xOffset,
          dy: p.yOffset,
          advance: p.xAdvance,
        });
      }
      i = j;
    }
    cache.set(text, out);
    return out;
  };

  return {
    key,
    data,
    upem: face.upem,
    ascent: extents.ascender,
    descent: extents.descender,
    covers: (cp) => coverage.has(cp),
    glyphWidth: (gid) => font.glyphHAdvance(gid),
    shape,
  };
}

/* ---------- Subsetting ---------- */

interface SubsetExports {
  memory: WebAssembly.Memory;
  _initialize?(): void;
  malloc(n: number): number;
  free(p: number): void;
  hb_blob_create(data: number, len: number, mode: number, user: number, destroy: number): number;
  hb_blob_destroy(b: number): void;
  hb_blob_get_length(b: number): number;
  hb_blob_get_data(b: number, len: number): number;
  hb_face_create(b: number, index: number): number;
  hb_face_destroy(f: number): void;
  hb_face_reference_blob(f: number): number;
  hb_set_add(s: number, v: number): void;
  hb_subset_input_create_or_fail(): number;
  hb_subset_input_destroy(i: number): void;
  hb_subset_input_glyph_set(i: number): number;
  hb_subset_input_set_flags(i: number, flags: number): void;
  hb_subset_or_fail(face: number, input: number): number;
}

const HB_MEMORY_MODE_WRITABLE = 2;
const HB_SUBSET_FLAGS_RETAIN_GIDS = 2;

/** Keeps only the used glyphs. Glyph ids stay the same, so nothing needs renumbering. */
export async function subsetFont(
  wasm: Uint8Array,
  font: Uint8Array,
  gids: Iterable<number>,
): Promise<Uint8Array> {
  const { instance } = await WebAssembly.instantiate(wasm as Uint8Array<ArrayBuffer>, {});
  const x = instance.exports as unknown as SubsetExports;
  x._initialize?.();
  const ptr = x.malloc(font.length);
  new Uint8Array(x.memory.buffer).set(font, ptr);
  const blob = x.hb_blob_create(ptr, font.length, HB_MEMORY_MODE_WRITABLE, 0, 0);
  const face = x.hb_face_create(blob, 0);
  const input = x.hb_subset_input_create_or_fail();
  if (!input) throw new Error('Could not prepare the font for the PDF.');
  const set = x.hb_subset_input_glyph_set(input);
  for (const g of gids) x.hb_set_add(set, g);
  x.hb_subset_input_set_flags(input, HB_SUBSET_FLAGS_RETAIN_GIDS);
  const result = x.hb_subset_or_fail(face, input);
  if (!result) throw new Error('Could not embed the font in the PDF.');
  const outBlob = x.hb_face_reference_blob(result);
  const len = x.hb_blob_get_length(outBlob);
  const at = x.hb_blob_get_data(outBlob, 0);
  // The instance is dropped after this call, which frees everything else.
  return new Uint8Array(x.memory.buffer).slice(at, at + len);
}
