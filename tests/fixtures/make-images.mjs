// Renders the test pages from known text. Run: node tests/fixtures/make-images.mjs
// The pictures are committed, so this is only needed when a page changes.
import fs from 'node:fs';
import { chromium } from '@playwright/test';

const dir = new URL('./images/', import.meta.url).pathname;
const FONT = { serif: "'Liberation Serif','Noto Serif Devanagari',serif", sans: "'Liberation Sans','Noto Sans Devanagari',sans-serif" };

/** Lines placed by indent level, so the expected text is known exactly. */
const list = (lines, { font = 'serif', size = 30, indent = 60 } = {}) =>
  `<div style="font:${size}px/1.5 ${FONT[font]}">` +
  lines
    .map(([level, text, marker]) =>
      text === ''
        ? `<div style="height:${size * 1.5}px"></div>`
        : `<div style="margin-left:${level * indent}px;white-space:nowrap">${marker ? `<span style="display:inline-block;width:${indent * 0.55}px">${marker}</span>` : ''}${text}</div>`,
    )
    .join('') + '</div>';

const COL_A = ['The river rises in the high', 'mountains, where snow melts', 'slowly through the spring.', 'By early summer the water', 'is fast and very cold, and', 'the valley farms depend on', 'it for their first crops.', 'Small canals carry it from', 'field to field until the', 'rains arrive in the south.'];
const COL_B = ['Most villages share one', 'main channel. A committee', 'decides who may open the', 'gates and for how long.', 'Disputes are settled at a', 'meeting held each month,', 'and the rules are written', 'down so that newcomers', 'can learn them quickly and', 'nobody is treated unfairly.'];

const PAGES = {
  bullets: list([
    [0, 'Chapter 4: Plant Cells'],
    [0, ''],
    [0, 'Main parts of the cell', '•'],
    [1, 'The nucleus controls the cell', '•'],
    [1, 'The cell wall gives it shape', '•'],
    [2, 'Made mostly of cellulose', '•'],
    [2, 'Not found in animal cells', '•'],
    [0, 'Things to remember', '•'],
    [1, 'Chloroplasts make food from light', '•'],
    [1, 'Vacuoles store water and salts', '•'],
    [0, ''],
    [0, 'Read pages 40 to 52 before the next class.'],
  ]),
  questions: list([
    [0, 'Science Test, Second Term'],
    [0, ''],
    [0, 'Q1. What is the boiling point of water?'],
    [1, '(a) 50 degrees'],
    [1, '(b) 100 degrees'],
    [1, '(c) 150 degrees'],
    [0, 'Q2. Name two sources of energy.'],
    [0, 'Q3. Explain why ice floats on water.'],
    [0, ''],
    [0, '1. Answer every question.'],
    [0, '2. Write clearly in blue ink.'],
  ], { font: 'sans' }),
  columns: `<div style="display:flex;gap:90px;font:28px/1.5 ${FONT.serif}">${[COL_A, COL_B]
    .map((c) => `<div style="width:410px;white-space:nowrap">${c.map((l) => `<div>${l}</div>`).join('')}</div>`)
    .join('')}</div>`,
  table: `<div style="font:28px/1.6 ${FONT.sans}"><div>Price list for March</div><br><table style="border-spacing:0">${[
    ['Item', 'Quantity', 'Price', 'Total'],
    ['Pencils', '24', '5.00', '120.00'],
    ['Notebooks', '10', '45.50', '455.00'],
    ['Rulers', '8', '12.00', '96.00'],
    ['Erasers', '30', '4.25', '127.50'],
    ['Staplers', '2', '180.00', '360.00'],
  ]
    .map((r) => `<tr>${r.map((c) => `<td style="width:230px;padding:0">${c}</td>`).join('')}</tr>`)
    .join('')}</table></div>`,
  nepali: list([
    [0, 'नेपाली भाषामा लेखिएको पाठ'],
    [0, ''],
    [0, '१. नेपालको राजधानी काठमाडौं हो।'],
    [0, '२. सगरमाथा संसारको सबैभन्दा अग्लो हिमाल हो।'],
    [1, '(क) यो नेपालमा पर्छ।'],
    [1, '(ख) यसको उचाइ धेरै छ।'],
    [0, '३. विद्यार्थीहरूले प्रश्नको उत्तर लेख्नुहोस्।'],
    [0, ''],
    [0, 'शिक्षक र विद्यार्थी मिलेर कार्यक्रम गरे।'],
  ], { font: 'sans', size: 34 }),
};
PAGES.mixed = list([
  [0, 'Science Worksheet विज्ञान'],
  [0, ''],
  [0, '1. Write the meaning of these words.'],
  [1, '(a) Water पानी'],
  [1, '(b) Plant बिरुवा'],
  [0, '2. तलका प्रश्नको उत्तर दिनुहोस्।'],
  [1, 'What do plants need to grow?', '•'],
  [1, 'हामी किन पानी पिउँछौं?', '•'],
], { font: 'sans', size: 32 });

export const TRUTH = {
  mixed: `Science Worksheet विज्ञान

1. Write the meaning of these words.
    (a) Water पानी
    (b) Plant बिरुवा
2. तलका प्रश्नको उत्तर दिनुहोस्।
    • What do plants need to grow?
    • हामी किन पानी पिउँछौं?`,
  bullets: `Chapter 4: Plant Cells

• Main parts of the cell
    • The nucleus controls the cell
    • The cell wall gives it shape
        • Made mostly of cellulose
        • Not found in animal cells
• Things to remember
    • Chloroplasts make food from light
    • Vacuoles store water and salts

Read pages 40 to 52 before the next class.`,
  questions: `Science Test, Second Term

Q1. What is the boiling point of water?
    (a) 50 degrees
    (b) 100 degrees
    (c) 150 degrees
Q2. Name two sources of energy.
Q3. Explain why ice floats on water.

1. Answer every question.
2. Write clearly in blue ink.`,
  columns: [...COL_A, '', ...COL_B].join('\n'),
  table: `Price list for March

Item Quantity Price Total
Pencils 24 5.00 120.00
Notebooks 10 45.50 455.00
Rulers 8 12.00 96.00
Erasers 30 4.25 127.50
Staplers 2 180.00 360.00`,
  nepali: `नेपाली भाषामा लेखिएको पाठ

१. नेपालको राजधानी काठमाडौं हो।
२. सगरमाथा संसारको सबैभन्दा अग्लो हिमाल हो।
    (क) यो नेपालमा पर्छ।
    (ख) यसको उचाइ धेरै छ।
३. विद्यार्थीहरूले प्रश्नको उत्तर लेख्नुहोस्।

शिक्षक र विद्यार्थी मिलेर कार्यक्रम गरे।`,
};

/** Adds an EXIF block with the given orientation to a JPEG. */
function withOrientation(jpeg, orientation) {
  const tiff = Buffer.from([0x4d, 0x4d, 0, 0x2a, 0, 0, 0, 8, 0, 1, 0x01, 0x12, 0, 3, 0, 0, 0, 1, 0, orientation, 0, 0, 0, 0, 0, 0]);
  const body = Buffer.concat([Buffer.from('Exif\0\0', 'latin1'), tiff]);
  const head = Buffer.from([0xff, 0xe1, (body.length + 2) >> 8, (body.length + 2) & 255]);
  return Buffer.concat([jpeg.subarray(0, 2), head, body, jpeg.subarray(2)]);
}

if (process.argv[1] === new URL(import.meta.url).pathname) {
  const browser = await chromium.launch();
  const page = await browser.newPage({ viewport: { width: 1100, height: 800 } });
  const shot = async (html, css, opts) => {
    await page.setContent(`<!doctype html><body style="margin:0;background:#fff;color:#111"><div id="p" style="width:1100px;height:800px;box-sizing:border-box;padding:80px 90px;${css}">${html}</div></body>`);
    return page.screenshot(opts);
  };
  for (const [name, html] of Object.entries(PAGES)) {
    fs.writeFileSync(`${dir}${name}.png`, await shot(html, ''));
    fs.writeFileSync(`${dir}${name}.txt`, TRUTH[name] + '\n');
  }
  fs.writeFileSync(`${dir}skewed.png`, await shot(PAGES.bullets, 'transform:rotate(3deg)'));
  // A sideways phone photo: pixels rotated, EXIF says how to turn it back.
  await page.setViewportSize({ width: 800, height: 1100 });
  const turned = await shot(PAGES.questions, 'transform-origin:0 0;transform:translateY(1100px) rotate(-90deg)', { type: 'jpeg', quality: 85 });
  fs.writeFileSync(`${dir}exif-6.jpg`, withOrientation(turned, 6));
  await browser.close();
}
