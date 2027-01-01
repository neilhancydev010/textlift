// The approach TextLift ships: HarfBuzz shaping, glyphs placed by its positions.
// Usage: node tools/prove-pdf-shaped.mjs <output.pdf> [text file ...]
import fs from 'node:fs';
import { buildPdf } from '../src/pdf/document.ts';
const read = (p) => new Uint8Array(fs.readFileSync(new URL(p, import.meta.url)));
const files = {
  mono: read('../public/fonts/NotoSansMono-Regular.ttf'),
  deva: read('../public/fonts/NotoSansDevanagari-Regular.ttf'),
  subsetWasm: read('../node_modules/harfbuzzjs/dist/harfbuzz-subset.wasm'),
};
const [out, ...inputs] = process.argv.slice(2);
const texts = inputs.length
  ? inputs.map((f) => fs.readFileSync(f, 'utf8'))
  : ['नेपाली भाषामा लेखिएको पाठ\nक्षेत्र, ज्ञान, श्री, विद्यार्थी, प्रश्न, कार्यक्रम'];
fs.writeFileSync(out, await buildPdf(texts, { pageSize: 'a4', fontSize: inputs.length ? 'auto' : 14, margin: 50, pageNumbers: true }, files));
