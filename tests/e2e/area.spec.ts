import type { Page } from '@playwright/test';
import { expect, test } from './app.ts';

/** Drags over a part of the page given in source pixels, whatever the zoom. */
async function dragArea(page: Page, sourceWidth: number, x: number, y: number, w: number, h: number): Promise<void> {
  const box = (await page.locator('#canvas').boundingBox())!;
  const k = box.width / sourceWidth;
  await page.mouse.move(box.x + x * k, box.y + y * k);
  await page.mouse.down();
  await page.mouse.move(box.x + (x + w / 2) * k, box.y + (y + h / 2) * k);
  await page.mouse.move(box.x + (x + w) * k, box.y + (y + h) * k);
  await page.mouse.up();
  await expect(page.locator('#selection')).toBeVisible();
}

test('reads a dragged area at different zooms', async ({ app, page }) => {
  await app.add('questions.png');
  await dragArea(page, 1100, 80, 350, 480, 48);
  await page.click('#area-read');
  await expect(page.locator('#area-text')).toHaveValue('Q2. Name two sources of energy.');
  await page.locator('#area-text').fill('changed by hand');
  await page.click('#area-copy');
  await expect(page.locator('#area-message')).toHaveText('Copied.');
  await page.click('#area-clear');
  await expect(page.locator('#selection')).toBeHidden();

  await page.click('#zoom-in');
  await page.click('#zoom-in');
  await page.locator('#stage').evaluate((s) => s.scrollTo(0, 0));
  await dragArea(page, 1100, 140, 262, 240, 46);
  await page.click('#area-read');
  await expect(page.locator('#area-text')).toHaveValue('(b) 100 degrees');
});

test('adjusts, moves and resizes an area with mouse and keyboard', async ({ app, page }) => {
  await app.add('questions.png');
  await page.locator('#select-area').focus();
  await page.keyboard.press('Enter');
  const area = page.locator('#selection');
  await expect(area).toBeFocused();
  const a = (await area.boundingBox())!;
  for (let i = 0; i < 5; i++) await page.keyboard.press('ArrowDown');
  await expect.poll(async () => (await area.boundingBox())!.y).toBeGreaterThan(a.y + 5);
  for (let i = 0; i < 5; i++) await page.keyboard.press('Shift+ArrowLeft');
  await expect.poll(async () => (await area.boundingBox())!.width).toBeLessThan(a.width - 5);

  const before = (await area.boundingBox())!;
  await page.mouse.move(before.x + before.width, before.y + before.height);
  await page.mouse.down();
  await page.mouse.move(before.x + before.width - 60, before.y + before.height + 30, { steps: 4 });
  await page.mouse.up();
  const after = (await area.boundingBox())!;
  expect(Math.abs(after.width - (before.width - 60))).toBeLessThan(3);
  expect(Math.abs(after.height - (before.height + 30))).toBeLessThan(3);
  expect(Math.abs(after.x - before.x)).toBeLessThan(2);

  await page.keyboard.press('Enter');
  await expect(page.locator('#area-text')).toHaveValue(/degrees|What/);
  await area.focus();
  await page.keyboard.press('Escape');
  await expect(area).toBeHidden();
});

test('maps areas on the straightened picture and on an EXIF-rotated photo', async ({ app, page }) => {
  await app.add('skewed.png');
  await page.getByText('Image cleanup').click();
  await page.getByLabel('Show the cleaned-up image').check();
  await expect(page.locator('#preview-note')).toContainText('straightened by 3°');
  await page.getByText('Image cleanup').click();
  // "Read pages 40 to 52…" sits near source (81, 564)–(581, 610), tilted by 3°.
  const box = (await page.locator('#canvas').boundingBox())!;
  const size = await page.locator('#image').evaluate((i: HTMLImageElement) => i.naturalWidth);
  const k = box.width / size;
  await page.mouse.move(box.x + 225 * k, box.y + 1320 * k);
  await page.mouse.down();
  await page.mouse.move(box.x + 1400 * k, box.y + 1425 * k, { steps: 3 });
  await page.mouse.up();
  await page.click('#area-read');
  await expect(page.locator('#area-text')).toHaveValue(/^Read pages 40 to 52 before the next class.$/);

  await app.add('exif-6.jpg');
  await app.open('exif-6.jpg');
  await expect(page.locator('#preview-note')).not.toContainText('straightened');
  await expect(page.locator('#stage-message')).toBeHidden();
  await dragArea(page, 1100, 80, 395, 500, 50);
  await page.click('#area-read');
  await expect(page.locator('#area-text')).toHaveValue('Q3. Explain why ice floats on water.');
});

test.describe('on a high-density screen', () => {
  test.use({ deviceScaleFactor: 2 });
  test('reads the right area', async ({ app, page }) => {
    await app.add('table.png');
    await dragArea(page, 1100, 80, 70, 320, 50);
    await page.click('#area-read');
    await expect(page.locator('#area-text')).toHaveValue('Price list for March');
  });
});
