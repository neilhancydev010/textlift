import { readFileSync } from 'node:fs';
import { getDocument } from 'pdfjs-dist/legacy/build/pdf.mjs';
import { expect, image, outline, savedAs, test, truth } from './app.ts';

test('reads the test pages with their layout', async ({ app }) => {
  const names = ['bullets', 'questions', 'columns', 'table', 'skewed'];
  await app.add(...names.map((n) => `${n}.png`));
  await app.readAll();
  for (const n of names) {
    await app.open(`${n}.png`);
    expect.soft(outline(await app.text.inputValue()), n).toBe(outline(truth(n === 'skewed' ? 'bullets' : n)));
  }
});

test('reads Nepali, and a page that mixes English and Nepali', async ({ app }) => {
  await app.languages('nep');
  await app.add('nepali.png');
  await app.readAll();
  // OCR may give the other spelling of the nasal sign in काठमाडौं.
  const clean = (t: string): string => outline(t).replaceAll('ौँ', 'ौं');
  expect(clean(await app.text.inputValue())).toBe(outline(truth('nepali')));
  await app.languages('eng', 'nep');
  await app.add('mixed.png');
  await app.readAll();
  await app.open('mixed.png');
  expect(clean(await app.text.inputValue())).toBe(outline(truth('mixed')));
});

test('turns a sideways photo the right way up', async ({ app, page }) => {
  await app.add('exif-6.jpg');
  const box = (await page.locator('#canvas').boundingBox())!;
  expect(box.width).toBeGreaterThan(box.height);
  await page.click('#read-one');
  await expect(app.text).toHaveValue(/Q1\./);
  expect(outline(await app.text.inputValue())).toBe(outline(truth('questions')));
});

test('sorts, reorders, removes and brings back images', async ({ app, page }) => {
  const buffer = readFileSync(image('table.png'));
  await page.setInputFiles('#file-input', ['10.png', '2.png', '1.png', '33.png'].map((name) => ({ name, mimeType: 'image/png', buffer })));
  await expect(page.locator('#page-list li')).toHaveCount(4);
  await page.click('#sort');
  await expect.poll(() => app.names()).toEqual(['1.png', '2.png', '10.png', '33.png']);

  await app.item('33.png').locator('.grip').focus();
  await page.keyboard.press('ArrowUp');
  await expect.poll(() => app.names()).toEqual(['1.png', '2.png', '33.png', '10.png']);
  await page.keyboard.press('Home');
  await expect.poll(() => app.names()).toEqual(['33.png', '1.png', '2.png', '10.png']);
  await expect(app.item('33.png').locator('.grip')).toBeFocused();

  const from = (await app.item('33.png').locator('.grip').boundingBox())!;
  const to = (await app.item('10.png').boundingBox())!;
  await page.mouse.move(from.x + 10, from.y + 10);
  await page.mouse.down();
  await page.mouse.move(from.x + 10, to.y + to.height - 8, { steps: 12 });
  await page.mouse.up();
  await expect.poll(() => app.names()).toEqual(['1.png', '2.png', '10.png', '33.png']);

  await app.item('2.png').getByRole('button', { name: 'Remove 2.png' }).click();
  await expect.poll(() => app.names()).toEqual(['1.png', '10.png', '33.png']);
  await page.getByRole('button', { name: 'Undo' }).click();
  await expect.poll(() => app.names()).toEqual(['1.png', '2.png', '10.png', '33.png']);
});

test('cancel keeps finished pages, and reading can carry on', async ({ app, page }) => {
  await app.add('bullets.png', 'questions.png', 'columns.png', 'table.png');
  await page.click('#read-all');
  await expect(app.item('questions.png').locator('.page-status')).toHaveText(/Reading/);
  await page.click('#cancel');
  await expect(page.locator('#cancel')).toBeHidden();
  await expect(app.item('bullets.png').locator('.page-status')).toHaveText('Done');
  await expect(app.item('table.png').locator('.page-status')).toHaveText('Not read yet');
  expect(outline(await app.text.inputValue())).toBe(outline(truth('bullets')));
  await expect(page.locator('#read-all')).toHaveText(/OCR remaining [23]/);
  await app.readAll();
  await expect(app.item('table.png').locator('.page-status')).toHaveText('Done');
});

test('never overwrites edits without asking, and can go back', async ({ app, page }) => {
  await app.add('bullets.png');
  await app.readAll();
  const original = await app.text.inputValue();
  await app.text.fill(`MY EDIT\n${original}`);
  await page.getByText('Advanced: layout').click();
  const gap = page.getByLabel('Paragraph gap');
  await gap.fill('2.6');
  await expect(page.locator('#offer')).toBeVisible();
  await expect(app.text).toHaveValue(/^MY EDIT/);
  await page.click('#offer-decline');
  await expect(app.text).toHaveValue(/^MY EDIT/);

  // Reading the page again must ask as well.
  await gap.fill('1.7');
  await page.click('#offer-decline');
  await gap.fill('2.6');
  await page.click('#offer-decline');
  await gap.fill('1.7');
  await page.click('#offer-accept');
  await expect(app.text).toHaveValue(original);
  await page.click('#restore');
  await expect(app.text).toHaveValue(/^MY EDIT/);
  await app.readAll();
  await expect(app.text).toHaveValue(/^MY EDIT/);
});

test('layout settings rebuild the text without OCR', async ({ app, page }) => {
  await app.add('bullets.png');
  await app.readAll();
  expect(await app.text.inputValue()).toContain('\n\n');
  await page.getByText('Advanced: layout').click();
  await page.getByLabel('Paragraph gap').fill('3');
  await expect(app.text).not.toHaveValue(/\n\n/);
  await page.getByRole('button', { name: 'Reset to defaults' }).click();
  await expect(app.text).toHaveValue(/\n\n/);
  await expect(page.locator('#progress')).toBeHidden();
});

test('exports PDF and text in the chosen order', async ({ app, page, browserName }) => {
  await app.languages('eng', 'nep');
  await app.add('nepali.png', 'bullets.png', 'table.png');
  await app.item('bullets.png').locator('.grip').focus();
  await page.keyboard.press('ArrowUp');
  await page.click('#make-pdf');
  await expect(page.locator('#pdf-error')).toContainText('at least one image');
  await expect(page.locator('#pdf-go')).toBeDisabled();
  await page.click('#pdf-cancel');

  await app.open('bullets.png');
  await page.click('#read-one');
  await expect(app.text).toHaveValue(/next class/);
  await app.open('nepali.png');
  await page.click('#read-one');
  await expect(app.text).toHaveValue(/शिक्षक/);
  await app.text.fill((await app.text.inputValue()) + '\nEdited line 漢');

  await page.click('#make-pdf');
  await expect(page.locator('#pdf-missing-title')).toHaveText('1 image has no text yet');
  await expect(page.locator('#pdf-glyphs')).toContainText('漢 (U+6F22)');
  const [pdf] = await Promise.all([page.waitForEvent('download'), page.click('#pdf-go')]);
  expect(pdf.suggestedFilename()).toBe(savedAs('bullets and 2 more.pdf', browserName));
  const doc = await getDocument({ data: new Uint8Array(readFileSync((await pdf.path())!)), verbosity: 0 }).promise;
  const pages: string[] = [];
  for (let i = 1; i <= doc.numPages; i++) {
    const { items } = await (await doc.getPage(i)).getTextContent();
    pages.push(items.map((t) => ('str' in t ? t.str + (t.hasEOL ? '\n' : '') : '')).join(''));
  }
  expect(pages).toHaveLength(2);
  expect(pages[0]).toContain('• Made mostly of cellulose');
  expect(pages[0]).toContain('Page 1');
  expect(pages[1]).toContain('शिक्षक र विद्यार्थी मिलेर कार्यक्रम गरे।');
  expect(pages[1]).toContain('Edited line');

  await page.click('#save-txt');
  const [txt] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: 'Leave them out' }).click()]);
  const text = readFileSync((await txt.path())!, 'utf8');
  expect(text).toContain('Edited line 漢');
  expect(text.indexOf('Plant Cells')).toBeLessThan(text.indexOf('नेपाली'));
});

test('copies all text', async ({ app, page, context, browserName }) => {
  if (browserName === 'chromium') await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  await app.add('questions.png');
  await app.readAll();
  await page.click('#copy-all');
  await expect(page.getByText('Copied the text of every image.')).toBeVisible();
  if (browserName === 'chromium') expect(await page.evaluate(() => navigator.clipboard.readText())).toContain('Q3. Explain why');
});

test.describe('problems with files', () => {
  test('says what is wrong and what to do', async ({ app, page }) => {
    void app;
    const png = readFileSync(image('table.png'));
    const file = (name: string, buffer: Buffer): { name: string; mimeType: string; buffer: Buffer } => ({ name, mimeType: 'image/png', buffer });
    await page.setInputFiles('#file-input', [
      file('notes.txt', Buffer.from('hello')),
      file('phone.heic', Buffer.from('\0\0\0\x18ftypheic\0\0\0\0', 'latin1')),
      file('cut.png', png.subarray(0, 60)),
    ]);
    const notices = page.locator('#notices');
    await expect(notices).toContainText("notes.txt isn't an image TextLift can open. Use PNG, JPG or WEBP.");
    await expect(notices).toContainText('phone.heic is a HEIC image');
    await expect(notices).toContainText('cut.png is damaged or incomplete');
    await expect(page.locator('#start')).toBeVisible();
  });
  test('refuses an image too big to decode, and shrinks a merely huge one', async ({ app, page }) => {
    const bomb = Buffer.from(readFileSync(image('table.png')));
    bomb.writeUInt32BE(40000, 16);
    bomb.writeUInt32BE(40000, 20);
    await page.setInputFiles('#file-input', { name: 'bomb.png', mimeType: 'image/png', buffer: bomb });
    await expect(page.locator('#notices')).toContainText('bomb.png is too large to open safely (40000 × 40000)');
    const huge = Buffer.from(await page.evaluate(async () => {
      const c = new OffscreenCanvas(6400, 4200);
      const x = c.getContext('2d')!;
      x.fillStyle = '#fff';
      x.fillRect(0, 0, 6400, 4200);
      x.fillStyle = '#000';
      x.font = '160px serif';
      x.fillText('Huge page of text', 600, 900);
      return [...new Uint8Array(await (await c.convertToBlob({ type: 'image/jpeg' })).arrayBuffer())];
    }));
    await page.setInputFiles('#file-input', { name: 'huge.jpg', mimeType: 'image/jpeg', buffer: huge });
    await expect(page.locator('#page-notes')).toContainText('very large (6400 × 4200)');
    await app.readAll();
    await expect(app.text).toHaveValue('Huge page of text');
  });
  test('explains a page with no text, and one bad page does not stop the rest', async ({ app, page }) => {
    const blank = Buffer.from(await page.evaluate(async () => {
      const c = new OffscreenCanvas(600, 400);
      const x = c.getContext('2d')!;
      x.fillStyle = '#fff';
      x.fillRect(0, 0, 600, 400);
      return [...new Uint8Array(await (await c.convertToBlob()).arrayBuffer())];
    }));
    await page.setInputFiles('#file-input', { name: 'blank.png', mimeType: 'image/png', buffer: blank });
    await app.add('table.png');
    await app.readAll();
    await expect(app.item('blank.png').locator('.page-status')).toHaveText('No text found');
    await expect(app.text).toHaveAttribute('placeholder', /right language/);
    await expect(app.item('table.png').locator('.page-status')).toHaveText('Done');
  });
});
