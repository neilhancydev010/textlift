import { readFileSync } from 'node:fs';
import { getDocument, OPS } from 'pdfjs-dist/legacy/build/pdf.mjs';
import { expect, savedAs, test } from './app.ts';

test('puts each image on its own page without OCR', async ({ app, page, browserName }) => {
  const requests: string[] = [];
  page.on('request', (r) => requests.push(r.url()));
  await app.add('bullets.png', 'exif-6.jpg', 'table.png');
  await app.item('table.png').locator('.grip').focus();
  await page.keyboard.press('Home');
  await page.click('#make-scans');
  await page.selectOption('#scans-margin', '36');
  const [download] = await Promise.all([page.waitForEvent('download'), page.click('#scans-go')]);
  expect(download.suggestedFilename()).toBe(savedAs('table and 2 more (scanned).pdf', browserName));
  await expect(page.locator('#scans')).toBeHidden();

  const bytes = readFileSync((await download.path())!);
  expect(bytes.includes('Exif')).toBe(false); // no camera details left
  const doc = await getDocument({ data: new Uint8Array(bytes), verbosity: 0 }).promise;
  expect(doc.numPages).toBe(3);
  for (let i = 1; i <= 3; i++) {
    const p = await doc.getPage(i);
    const { width, height } = p.getViewport({ scale: 1 });
    expect([Math.round(width), Math.round(height)]).toEqual([842, 595]); // all three look wide, the sideways photo too
    expect((await p.getTextContent()).items).toHaveLength(0);
    expect((await p.getOperatorList()).fnArray.filter((f) => f === OPS.paintImageXObject)).toHaveLength(1);
  }
  // Nothing was read, and no language was downloaded.
  await expect(app.item('table.png').locator('.page-status')).toHaveText('Not read yet');
  expect(requests.filter((u) => u.endsWith('.gz'))).toEqual([]);

  // Text PDF still works after it, from the same worker.
  await page.click('#read-one');
  await expect(app.text).toHaveValue(/./);
  await page.click('#make-pdf');
  const [text] = await Promise.all([page.waitForEvent('download'), page.click('#pdf-go')]);
  expect(text.suggestedFilename()).toBe(savedAs('table and 2 more.pdf', browserName));
});

test('cancelling saves nothing and it can be started again', async ({ app, page }) => {
  await app.add('bullets.png', 'table.png', 'columns.png', 'questions.png');
  let downloads = 0;
  page.on('download', () => downloads++);
  await page.click('#make-scans');
  await page.evaluate(() => {
    document.getElementById('scans-go')!.click();
    document.getElementById('scans-cancel')!.click();
  });
  await expect(page.locator('#scans')).toBeHidden();
  await page.waitForTimeout(1500);
  expect(downloads).toBe(0);
  await page.click('#make-scans');
  await Promise.all([page.waitForEvent('download'), page.click('#scans-go')]);
});
