import http from 'node:http';
import type { AddressInfo } from 'node:net';
import AxeBuilder from '@axe-core/playwright';
import { expect, outline, test, truth } from './app.ts';

const engineKept = async (): Promise<boolean> => {
  const keys = await (await caches.open('textlift-ocr')).keys();
  return keys.some((k) => k.url.includes('wasm')) && keys.some((k) => k.url.includes('worker.js'));
};

test.describe('offline', () => {
  test.use({ allowed: [/./] }); // the server is switched off, so requests fail
  test('works after the first load, with the languages already used', async ({ app, page, site }) => {
    await page.evaluate(() => navigator.serviceWorker.ready.then(() => undefined));
    await expect.poll(() => page.evaluate(engineKept)).toBe(true);
    await app.add('bullets.png');
    await app.readAll();

    await site.stop(); // really offline: nothing is listening any more
    await page.reload();
    await expect(page.locator('#choose')).toBeVisible();
    await app.add('questions.png');
    await app.readAll();
    expect(outline(await app.text.inputValue())).toBe(outline(truth('questions')));
    await page.click('#make-pdf');
    await Promise.all([page.waitForEvent('download'), page.click('#pdf-go')]);

    await app.languages('deu');
    await page.click('#read-one');
    await expect(page.locator('#notices')).toContainText('The German language file could not be downloaded. Check your connection');
    // The text from before is still there, and the app recovers.
    await expect(app.text).toHaveValue(/Q1/);
    await app.languages('eng');
    await app.readAll();
    await expect(app.item('questions.png').locator('.page-status')).toHaveText('Done');
  });
});

test('offers a new version, and waits for the user to take it', async ({ app, page, site }) => {
  await page.evaluate(() => navigator.serviceWorker.ready.then(() => undefined));
  await page.reload();
  site.edit('index.html', (t) => t.replace('<title>', '<title>New '));
  site.edit('sw.js', (t) => t.replace(/(url:"index\.html",revision:")[^"]+|(revision:")[^"]+(",url:"index\.html")/, (_, a, b, c) => (a ? `${a}new` : `${b}new${c}`)));
  await page.evaluate(() => navigator.serviceWorker.getRegistration().then((r) => r?.update()));
  const button = page.getByRole('button', { name: 'Update now' });
  await expect(button).toBeVisible();
  expect(await page.title()).not.toMatch(/^New/);
  await button.click();
  await expect(page).toHaveTitle(/^New/);
  void app;
});

test('only keeps the language that was used', async ({ app, page }) => {
  await app.add('table.png');
  const list = (): Promise<string[]> => page.evaluate(async () => (await (await caches.open('textlift-ocr')).keys()).map((k) => k.url.split('/').pop()!).filter((n) => n.endsWith('.gz')));
  expect(await list()).toEqual([]);
  await app.readAll();
  expect(await list()).toEqual(['eng.traineddata.gz']);
});

test.describe('privacy', () => {
  test.use({ allowed: [/./] }); // the browser logs each blocked attempt
  test('the browser blocks other origins, in the page and in workers', async ({ app, page }) => {
    const hits: string[] = [];
    const other = http.createServer((q, r) => {
      hits.push(q.url!);
      r.writeHead(200, { 'access-control-allow-origin': '*' }).end('x');
    });
    await new Promise<void>((r) => other.listen(0, 'localhost', r));
    const target = `http://localhost:${(other.address() as AddressInfo).port}`;
    const result = await page.evaluate(async (url) => {
      const attempt = `fetch(${JSON.stringify(url)} + '/worker').then(() => 'sent', () => 'blocked').then((r) => postMessage(r))`;
      const w = new Worker(URL.createObjectURL(new Blob([attempt], { type: 'text/javascript' })));
      const inWorker = await new Promise((r) => (w.onmessage = (e) => r(e.data)));
      const inPage = await fetch(`${url}/page`).then(() => 'sent', () => 'blocked');
      return { inPage, inWorker };
    }, target);
    expect(result).toEqual({ inPage: 'blocked', inWorker: 'blocked' });
    expect(hits).toEqual([]);
    other.close();
    void app;
  });
});

test('the page stays responsive during OCR', async ({ app, page }) => {
  await app.add('bullets.png', 'columns.png', 'questions.png');
  await page.evaluate(() => {
    const w = window as unknown as { worst: number };
    w.worst = 0;
    let last = performance.now();
    setInterval(() => {
      const now = performance.now();
      w.worst = Math.max(w.worst, now - last);
      last = now;
    }, 10);
  });
  await app.readAll();
  expect(await page.evaluate(() => (window as unknown as { worst: number }).worst)).toBeLessThan(400);
});

test('theme follows the system, can be changed, and is remembered', async ({ app, page }) => {
  const scheme = (): Promise<string> => page.evaluate(() => getComputedStyle(document.body).backgroundColor);
  await page.emulateMedia({ colorScheme: 'light' });
  const light = await scheme();
  await page.emulateMedia({ colorScheme: 'dark' });
  const dark = await scheme();
  expect(dark).not.toBe(light);
  await page.click('#theme');
  expect(await scheme()).toBe(light);
  await page.reload();
  expect(await scheme()).toBe(light);
  void app;
});

for (const colorScheme of ['light', 'dark'] as const) {
  test.describe(`accessibility, ${colorScheme}`, () => {
    test.use({ colorScheme });
    test('has no WCAG A or AA problems', async ({ app, page, browserName }) => {
      test.skip(browserName !== 'chromium', 'the rules give the same answer in every browser');
      const check = async (state: string): Promise<void> => {
        const { violations } = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa']).analyze();
        expect.soft(violations.map((v) => `${v.id}: ${v.nodes.map((n) => `${n.target} ${n.any[0]?.message ?? ''}`).join(' | ')}`), state).toEqual([]);
      };
      await check('empty');
      await app.add('bullets.png', 'table.png');
      await app.readAll();
      await page.getByText('Image cleanup').click();
      await page.getByText('Advanced: layout').click();
      await page.locator('#select-area').focus();
      await page.keyboard.press('Enter');
      await check('working');
      await page.locator('#language-menu summary').click();
      await check('languages');
      await page.keyboard.press('Escape');
      await page.click('#make-scans');
      await check('scanned pages');
      await page.click('#scans-cancel');
      await app.text.fill('漢');
      await page.click('#make-pdf');
      await expect(page.locator('#pdf-glyphs')).toBeVisible();
      await check('PDF');
    });
  });
}
