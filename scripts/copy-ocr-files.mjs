// Copies Tesseract and its language files from node_modules into public/ocr,
// so the site serves everything itself. Runs before dev and build.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const modules = path.join(root, 'node_modules');
const version = (name) => JSON.parse(fs.readFileSync(path.join(modules, name, 'package.json'), 'utf8')).version;

// The list in src/ocr/languages.ts is the single source of truth.
const languages = [...fs.readFileSync(path.join(root, 'src/ocr/languages.ts'), 'utf8').matchAll(/code: '(\w+)'/g)].map((m) => m[1]);
export const coreVersion = version('tesseract.js-core');
export const langVersion = version(`@tesseract.js-data/${languages[0]}`);

const out = path.join(root, 'public/ocr');
const jobs = [
  ['tesseract.js/dist/worker.min.js.LICENSE.txt', `core-${coreVersion}/worker.min.js.LICENSE.txt`],
  // LSTM builds only: the language files have no data for the older engine.
  ...['lstm', 'simd-lstm', 'relaxedsimd-lstm'].map((v) => [`tesseract.js-core/tesseract-core-${v}.wasm.js`, `core-${coreVersion}/tesseract-core-${v}.wasm.js`]),
  ...languages.map((l) => [`@tesseract.js-data/${l}/4.0.0_best_int/${l}.traineddata.gz`, `lang-${langVersion}/${l}.traineddata.gz`]),
];

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  fs.rmSync(out, { recursive: true, force: true });
  for (const [from, to] of jobs) {
    const target = path.join(out, to);
    fs.mkdirSync(path.dirname(target), { recursive: true });
    fs.copyFileSync(path.join(modules, from), target);
  }
  // Tesseract prints harmless notes ("Parameter not found") as console errors.
  // Real failures are sent as messages, so nothing is lost by turning these down.
  const worker = fs.readFileSync(path.join(modules, 'tesseract.js/dist/worker.min.js'), 'utf8').replace(/\n\/\/# sourceMappingURL=.*/, '');
  fs.writeFileSync(path.join(out, `core-${coreVersion}/worker.js`), `/* TextLift: one line added before the original file. */\nconsole.error = console.debug;\n${worker}\n`);
  // The licences travel with the site, not just with the source.
  fs.copyFileSync(path.join(root, 'NOTICE'), path.join(out, 'NOTICE.txt'));
  console.log(`Copied ${jobs.length + 1} OCR files to public/ocr`);
}
