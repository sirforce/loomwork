#!/usr/bin/env node
/**
 * Light and dark screenshots of the home page, a post and the FAQ page at
 * desktop and mobile widths, saved to ./screenshots/.
 *
 *   BASE_URL=http://localhost:4200 node scripts/screenshots.mjs [postPath] [faqPath]
 *
 * Uses Playwright from the repository's Admin UI (no extra dependency here).
 * Without arguments the post is the newest one on the blog index and the FAQ
 * page is the one linked as "FAQ" in the navigation.
 */
import { createRequire } from 'node:module';
import { mkdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const require = createRequire(join(here, '../../../admin/package.json'));
const { chromium } = require('@playwright/test');

const base = (process.env.BASE_URL ?? 'http://localhost:4200').replace(/\/$/, '');
const out = join(here, '..', 'screenshots');
mkdirSync(out, { recursive: true });

const browser = await chromium.launch();
try {
  const probe = await browser.newPage();
  await probe.goto(`${base}/`);
  const links = await probe.$$eval('header nav a', (as) => as.map((a) => ({ text: a.textContent.trim(), href: a.getAttribute('href') })));
  const faq = process.argv[3] ?? links.find((l) => /faq/i.test(l.text))?.href ?? '/faq';
  const blog = links.find((l) => /blog|journal|news|stories/i.test(l.text))?.href ?? '/blog';
  await probe.goto(`${base}${blog}`);
  const post = process.argv[2] ?? (await probe.$eval('.cards .card-link', (a) => a.getAttribute('href')));
  await probe.close();

  const targets = { home: '/', post, faq };
  const widths = { desktop: { width: 1280, height: 900 }, mobile: { width: 390, height: 844 } };
  for (const scheme of ['light', 'dark']) {
    for (const [device, viewport] of Object.entries(widths)) {
      const ctx = await browser.newContext({ viewport, colorScheme: scheme, deviceScaleFactor: device === 'mobile' ? 2 : 1 });
      const page = await ctx.newPage();
      for (const [name, path] of Object.entries(targets)) {
        await page.goto(`${base}${path}`, { waitUntil: 'networkidle' });
        // Load lazy images before the full-page capture.
        await page.evaluate(async () => {
          for (const img of document.querySelectorAll('img[loading="lazy"]')) img.loading = 'eager';
          for (let y = 0; y < document.body.scrollHeight; y += 600) {
            window.scrollTo(0, y);
            await new Promise((r) => setTimeout(r, 50));
          }
          window.scrollTo(0, 0);
          await Promise.all([...document.images].map((i) => i.decode().catch(() => null)));
        });
        await page.waitForLoadState('networkidle');
        const file = join(out, `${name}-${device}-${scheme}.jpg`);
        await page.screenshot({ path: file, type: 'jpeg', quality: 80, fullPage: true });
        console.log(`saved ${file}`);
      }
      await ctx.close();
    }
  }
} finally {
  await browser.close();
}
