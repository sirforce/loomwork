// Light and dark screenshots of home, a post and the FAQ at desktop and mobile widths.
// Usage (site running on :4300): node starters/aspnetcore/scripts/screenshots.mjs [baseUrl] [postPath]
// Needs Playwright; from the repo root: pnpm --filter admin exec node ../starters/aspnetcore/scripts/screenshots.mjs
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

// Resolve Playwright from the current directory (admin/ has @playwright/test installed).
const { chromium } = createRequire(path.join(process.cwd(), 'package.json'))('@playwright/test');

const base = process.argv[2] ?? 'http://localhost:4300';
const outDir = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'screenshots');

async function firstPostPath(page) {
  await page.goto(base + '/');
  const blog = await page.$$eval('.site-nav a', (as) => as.map((a) => a.getAttribute('href')));
  for (const href of blog) {
    await page.goto(base + href);
    const post = await page.$('.post-grid .card__title a');
    if (post) return post.getAttribute('href');
  }
  throw new Error('no post found');
}

const browser = await chromium.launch();
const probe = await browser.newPage();
const postPath = process.argv[3] ?? (await firstPostPath(probe));
await probe.close();

const pages = { home: '/', post: postPath, faq: '/faq' };
const viewports = { desktop: { width: 1280, height: 900 }, mobile: { width: 390, height: 844 } };
for (const scheme of ['light', 'dark']) {
  for (const [vpName, viewport] of Object.entries(viewports)) {
    const ctx = await browser.newContext({ viewport, colorScheme: scheme, deviceScaleFactor: 1 });
    const page = await ctx.newPage();
    for (const [name, p] of Object.entries(pages)) {
      await page.goto(base + p, { waitUntil: 'networkidle' });
      // Scroll through so lazy images load, then back to the top.
      await page.evaluate(async () => {
        for (let y = 0; y < document.body.scrollHeight; y += 600) { window.scrollTo(0, y); await new Promise((r) => setTimeout(r, 250)); }
        window.scrollTo(0, 0);
      });
      await page.waitForLoadState('networkidle');
      await page.waitForFunction(() => [...document.images].every((i) => i.complete), null, { timeout: 15000 }).catch(() => {});
      // A sticky header would be drawn mid-page in a full-page capture.
      await page.addStyleTag({ content: '.site-header { position: static !important; }' });
      const file = path.join(outDir, `${name}-${vpName}-${scheme}.jpg`);
      await page.screenshot({ path: file, type: 'jpeg', quality: 80, fullPage: true });
      console.log(file);
    }
    await ctx.close();
  }
}
await browser.close();
