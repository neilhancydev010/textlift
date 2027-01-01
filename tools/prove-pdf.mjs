// Evidence script: how does plain pdf-lib + fontkit render Devanagari?
// Usage: node tools/prove-pdf.mjs <output.pdf>
import fs from 'node:fs';
// fontkit 1.1.1 throws "regeneratorRuntime is not defined" on Devanagari without this polyfill.
import 'regenerator-runtime/runtime.js';
import { PDFDocument } from 'pdf-lib';
import fontkit from '@pdf-lib/fontkit';
const LINES = ['नेपाली भाषामा लेखिएको पाठ', 'क्षेत्र, ज्ञान, श्री, विद्यार्थी, प्रश्न, कार्यक्रम'];
const doc = await PDFDocument.create();
doc.registerFontkit(fontkit);
const font = await doc.embedFont(fs.readFileSync(new URL('../public/fonts/NotoSansDevanagari-Regular.ttf', import.meta.url)), { subset: process.argv[3] !== 'full' });
const page = doc.addPage([520, 130]);
LINES.forEach((l, i) => page.drawText(l, { x: 20, y: 80 - i * 45, size: 22, font }));
fs.writeFileSync(process.argv[2], await doc.save());
