import { readFileSync } from 'node:fs';
import { expect, test as base, type Locator, type Page } from '@playwright/test';
import { serve } from './server.mjs';

const images = new URL('../fixtures/images/', import.meta.url).pathname;
export const image = (name: string): string => images + name;
export const truth = (name: string): string => readFileSync(`${images}${name}.txt`, 'utf8').trimEnd();

/** Lines with their nesting level, ignoring the exact size of an indent. */
export const outline = (text: string): string => {
  const indent = (l: string): number => l.length - l.trimStart().length;
  const widths = [...new Set(text.split('\n').filter(Boolean).map(indent))].sort((a, b) => a - b);
  return text.trimEnd().split('\n').map((l) => (l ? `${widths.indexOf(indent(l))}|${l.trim().replace(/ +/g, ' ')}` : '')).join('\n');
};

/** The name a download gets. WebKit's Linux build swaps spaces for underscores. */
export const savedAs = (name: string, browserName: string): string =>
  browserName === 'webkit' && process.platform === 'linux' ? name.replaceAll(' ', '_') : name;

interface Fixtures {
  site: Awaited<ReturnType<typeof serve>>;
  app: App;
  /** Messages a test expects the browser to log. */
  allowed: RegExp[];
}

export class App {
  readonly page: Page;
  readonly text: Locator;
  constructor(page: Page) {
    this.page = page;
    this.text = page.locator('#page-text');
  }
  item(name: string): Locator {
    return this.page.locator('#page-list li', { hasText: name });
  }
  async add(...names: string[]): Promise<void> {
    await this.page.setInputFiles('#file-input', names.map(image));
    for (const n of names) await expect(this.item(n).locator('img')).toHaveAttribute('src', /^blob:/);
  }
  async open(name: string): Promise<void> {
    await this.item(name).locator('.page-pick').click();
    await expect(this.page.locator('#viewer-title')).toHaveText(name);
  }
  names(): Promise<string[]> {
    return this.page.locator('.page-name').allTextContents();
  }
  async languages(...codes: string[]): Promise<void> {
    await this.page.locator('#language-menu summary').click();
    for (const c of codes) await this.page.check(`#languages input[value=${c}]`);
    const checked = await this.page.locator('#languages input:checked').evaluateAll((els) => els.map((e) => (e as HTMLInputElement).value));
    for (const c of checked) if (!codes.includes(c)) await this.page.uncheck(`#languages input[value=${c}]`);
    await this.page.keyboard.press('Escape');
  }
  async readAll(): Promise<void> {
    await this.page.click('#read-all');
    // The screen is drawn a frame after the click.
    await this.page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));
    await expect(this.page.locator('#cancel')).toBeHidden();
  }
}

/** Every test also checks for console errors, failed requests and other origins. */
export const test = base.extend<Fixtures>({
  allowed: [[], { option: true }],
  site: async ({}, use) => {
    const s = await serve();
    await use(s);
    await s.stop();
  },
  app: async ({ page, site, allowed }, use) => {
    const problems: string[] = [];
    const origin = new URL(site.url).origin;
    page.on('console', (m) => (m.type() === 'error' || m.type() === 'warning') && problems.push(`console: ${m.text()}`));
    page.on('pageerror', (e) => problems.push(`exception: ${e.message}`));
    page.on('requestfailed', (r) => problems.push(`failed: ${r.url()} ${r.failure()?.errorText}`));
    page.on('response', (r) => r.status() >= 400 && problems.push(`${r.status()}: ${r.url()}`));
    page.on('request', (r) => {
      const u = r.url();
      if (!u.startsWith(`${origin}/`) && !u.startsWith('blob:') && !u.startsWith('data:')) problems.push(`other origin: ${u}`);
    });
    await page.goto(site.url);
    await use(new App(page));
    expect(problems.filter((p) => !allowed.some((a) => a.test(p)))).toEqual([]);
  },
});
export { expect };
