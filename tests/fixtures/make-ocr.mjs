// Saves Tesseract's real output for the test pages, for the layout unit tests.
// Run: node tests/fixtures/make-ocr.mjs
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { createWorker } from 'tesseract.js';
import { toWords } from '../../src/ocr/words.ts';

const here = new URL('.', import.meta.url).pathname;
const require = createRequire(import.meta.url);
fs.mkdirSync(`${here}ocr`, { recursive: true });
const jobs = { eng: ['bullets', 'questions', 'columns', 'table', 'skewed'], nep: ['nepali'] };
await Promise.all(
  Object.entries(jobs).map(async ([lang, names]) => {
    const langPath = path.join(path.dirname(require.resolve(`@tesseract.js-data/${lang}/package.json`)), '4.0.0_best_int');
    const worker = await createWorker(lang, 1, { langPath, cacheMethod: 'none' });
    await worker.setParameters({ tessedit_pageseg_mode: '3' });
    for (const name of names) {
      const { data } = await worker.recognize(`${here}images/${name}.png`, {}, { blocks: true, text: false });
      const words = toWords(data.blocks).map((w) => ({ ...w, confidence: Math.round(w.confidence) }));
      fs.writeFileSync(`${here}ocr/${name}.json`, `[\n${words.map((w) => '  ' + JSON.stringify(w)).join(',\n')}\n]\n`);
    }
    await worker.terminate();
  }),
);
