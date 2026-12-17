#!/usr/bin/env node
/**
 * Light and dark screenshots of the home page, a post and the FAQ page at desktop and
 * mobile widths. Run against a running site:
 *
 *   node scripts/screenshots.mjs [baseUrl] [postPath]
 *
 * Uses Playwright from this package or, in the Loomwork monorepo, from the Admin UI.
 */
import { createRequire } from 'node:module';
import { mkdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
let playwright;
const candidates = [
  [join(here, '..', '..', '..', 'admin', 'package.json'), '@playwright/test'],
  [join(here, '..', 'package.json'), '@playwright/test'],
  [join(here, '..', 'package.json'), 'playwright'],
];
for (const [from, name] of candidates) {
  try {
    playwright = createRequire(from)(name);
    break;
  } catch {
    /* try the next location */
  }
}
if (!playwright) {
  console.error('Playwright not found: pnpm add -D playwright && npx playwright install chromium');
  process.exit(1);
}

const base = (process.argv[2] ?? process.env.SITE_URL ?? 'http://localhost:4100').replace(/\/+$/, '');
const out = join(here, '..', 'screenshots');
mkdirSync(out, { recursive: true });

async function firstPostPath(page) {
  if (process.argv[3]) return process.argv[3];
  const res = await page.request.get(`${base}/rss.xml`);
  const link = /<item>[\s\S]*?<link>([^<]+)<\/link>/.exec(await res.text())?.[1];
  return link ? new URL(link).pathname : '/';
}

const browser = await playwright.chromium.launch();
try {
  const probe = await browser.newPage();
  const targets = [
    ['home', '/'],
    ['post', await firstPostPath(probe)],
    ['faq', '/faq'],
  ];
  await probe.close();
  const viewports = [
    ['desktop', { width: 1280, height: 800 }],
    ['mobile', { width: 390, height: 844 }],
  ];
  for (const scheme of ['light', 'dark']) {
    for (const [device, viewport] of viewports) {
      const context = await browser.newContext({ viewport, colorScheme: scheme, deviceScaleFactor: 1 });
      const page = await context.newPage();
      for (const [name, path] of targets) {
        await page.goto(`${base}${path}`, { waitUntil: 'networkidle' });
        // Load lazy images before the full-page capture
        await page.evaluate(async () => {
          for (const img of document.querySelectorAll('img[loading="lazy"]')) img.loading = 'eager';
          await Promise.all([...document.images].map((i) => (i.complete ? null : new Promise((r) => { i.onload = i.onerror = r; }))));
        });
        const file = join(out, `${name}-${device}-${scheme}.jpg`);
        await page.screenshot({ path: file, fullPage: true, type: 'jpeg', quality: 80 });
        console.log(`saved ${file}`);
      }
      await context.close();
    }
  }
} finally {
  await browser.close();
}
