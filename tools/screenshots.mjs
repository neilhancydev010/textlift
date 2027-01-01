// Takes the README screenshots from the running app (build first).
// Usage: node tools/screenshots.mjs [folder]
import fs from 'node:fs';
import path from 'node:path';
import { chromium } from '@playwright/test';
import { serve } from '../tests/e2e/server.mjs';

const out = path.resolve(process.argv[2] ?? 'docs');
fs.mkdirSync(out, { recursive: true });
const images = new URL('../tests/fixtures/images/', import.meta.url).pathname;
const site = await serve();
const browser = await chromium.launch();
const shots = [
  { name: 'desktop-light', colorScheme: 'light', viewport: { width: 1360, height: 820 } },
  { name: 'desktop-dark', colorScheme: 'dark', viewport: { width: 1360, height: 820 } },
  { name: 'phone-light', colorScheme: 'light', viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true, deviceScaleFactor: 2 },
  { name: 'phone-dark', colorScheme: 'dark', viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true, deviceScaleFactor: 2 },
];
await Promise.all(
  shots.map(async ({ name, ...options }) => {
    const page = await (await browser.newContext(options)).newPage();
    await page.goto(site.url);
    await page.waitForTimeout(400);
    const phone = name.startsWith('phone');
    if (name === 'phone-light') await page.screenshot({ path: `${out}/${name}-start.png` });
    await page.click('#language-menu summary');
    await page.check('#languages input[value=nep]');
    await page.keyboard.press('Escape');
    await page.setInputFiles('#file-input', ['bullets.png', 'nepali.png', 'mixed.png', 'table.png'].map((f) => images + f));
    await page.waitForTimeout(900);
    await page.click('#read-all');
    await page.waitForTimeout(300);
    await page.waitForSelector('#cancel', { state: 'hidden' });
    await page.click(`.page-pick:has-text("${name === 'desktop-dark' ? 'nepali' : 'bullets'}")`);
    if (!phone) {
      const k = (await page.locator('#canvas').boundingBox()).width / 1100;
      const box = await page.locator('#canvas').boundingBox();
      await page.mouse.move(box.x + 80 * k, box.y + 76 * k);
      await page.mouse.down();
      await page.mouse.move(box.x + 620 * k, box.y + 145 * k, { steps: 4 });
      await page.mouse.up();
    }
    await page.waitForTimeout(300);
    await page.screenshot({ path: `${out}/${name}.png`, fullPage: phone });
    if (name === 'desktop-light') {
      await page.click('#make-pdf');
      await page.waitForTimeout(400);
      await page.screenshot({ path: `${out}/pdf-dialog.png` });
    }
  }),
);
await browser.close();
await site.stop();
