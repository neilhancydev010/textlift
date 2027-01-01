// Text of a PDF as pdf.js (Firefox's viewer) sees it. Usage: node tools/extract-pdf.mjs <pdf>
import fs from 'node:fs';
import { getDocument } from 'pdfjs-dist/legacy/build/pdf.mjs';
const pdf = await getDocument({ data: new Uint8Array(fs.readFileSync(process.argv[2])), verbosity: 0 }).promise;
for (let i = 1; i <= pdf.numPages; i++) {
  const { items } = await (await pdf.getPage(i)).getTextContent();
  process.stdout.write(items.map((t) => t.str + (t.hasEOL ? '\n' : '')).join('') + '\n\f');
}
