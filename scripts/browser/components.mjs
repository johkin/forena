import { chromium } from '@playwright/test';
import assert from 'node:assert/strict';

const base = new URL(process.env.FORENA_BROWSER_BASE_URL ?? 'http://127.0.0.1:3000');
assert.ok(['localhost', '127.0.0.1'].includes(base.hostname));
export const origin = base.origin;

export function launchBrowser() {
  return chromium.launch({ headless: true, executablePath: process.env.FORENA_BROWSER_EXECUTABLE });
}

export async function checkComponents(widths, check) {
  const browser = await launchBrowser();
  try {
    for (const width of widths) {
      console.log(`Checking ${origin}/components at ${width}px`);
      const page = await browser.newPage({ viewport: { width, height: 900 } });
      const errors = [];
      page.on('pageerror', error => errors.push(error.message));
      // The gallery uses local fixtures. Never send a real invitation or attendance update.
      await page.route('**/api/**', route => {
        const request = route.request();
        if (request.method() === 'GET') return route.continue();
        errors.push(`Unexpected gallery request: ${request.method()} ${request.url()}`);
        return route.abort();
      });
      await page.goto(`${origin}/components`);
      await page.evaluate(() => document.fonts.ready);
      await check(page, width);
      assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), `Page overflows at ${width}px`);
      assert.deepEqual(errors, []);
      await page.close();
    }
  } finally {
    await browser.close();
  }
}
