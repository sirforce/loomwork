/**
 * Capture portfolio and launch screenshots from a local demo stack (fictional sample data only).
 *
 *   scripts/demo-stack.sh                         # API :3960, Admin :3961, ember-and-oak in Development
 *   node samples/tools/load-pack.mjs harbor-table --api http://localhost:3960 --key <Staging write key> --mode replace
 *   pnpm --filter website build && pnpm --filter website preview --port 4321 &
 *   node portfolio/capture.mjs                    # → portfolio/media/*.jpg
 *
 * Development (Ember & Oak) gives the content, commerce and settings shots; Staging (Harbor Table) gives the
 * forms shots, which read best with a few catering-inquiry entries submitted through the public forms API.
 * Orders, team members and nightly backups only exist once something has created them: shots that find none
 * still capture the empty state, so check the images before using them.
 *
 * Signs in with the demo stack's default admin (LOOMWORK_ADMIN_EMAIL / LOOMWORK_ADMIN_PASSWORD to override).
 * ONLY=name,name captures a subset. Uses @playwright/test from the admin package.
 */
import { createRequire } from 'node:module';
import { mkdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const here = path.dirname(fileURLToPath(import.meta.url));
const { chromium } = createRequire(path.join(here, '../admin/package.json'))('@playwright/test');

const ADMIN = process.env.ADMIN_URL ?? 'http://localhost:3961';
const API = process.env.API_URL ?? 'http://localhost:3960';
const SITE = process.env.SITE_URL ?? 'http://localhost:4321';
const EMAIL = process.env.LOOMWORK_ADMIN_EMAIL ?? 'admin@loomwork.local';
const PASSWORD = process.env.LOOMWORK_ADMIN_PASSWORD ?? 'demo-password-change-me';
const ONLY = process.env.ONLY ? new Set(process.env.ONLY.split(',')) : null;
const OUT = path.join(here, 'media');
mkdirSync(OUT, { recursive: true });

const LIGHT = ['light'];
const BOTH = ['light', 'dark'];

/** Open the catering form from the forms list, then one of its tabs. */
const cateringForm = (tab) => async (p) => {
  await p.getByText('Catering and private events').first().click();
  await p.waitForURL(/\/content\/forms\/[^/]+$/);
  if (tab) await p.getByRole('link', { name: new RegExp(`^${tab}`) }).first().click();
};

/** Scroll the main content (not the window: the Admin scrolls its own pane) to a piece of text. */
const scrollTo = (text) => async (p) => {
  await p.getByText(text, { exact: false }).first().evaluate((el) => el.scrollIntoView({ block: 'start' }));
  await p.mouse.move(0, 0);
};

/** name, url, environment, optional action before the shot, schemes to capture */
const ADMIN_SHOTS = [
  // Content (Ember & Oak)
  ['admin-dashboard', '/dashboard', 'Development', null, BOTH],
  ['admin-pages', '/content/pages', 'Development', null, BOTH],
  ['admin-page-editor', '/content/pages/landing-page/about', 'Development', null, BOTH],
  ['admin-page-seo', '/content/pages/landing-page/about', 'Development', async (p) => p.getByRole('tab', { name: /seo/i }).click(), BOTH],
  ['admin-post-editor', '/content/posts/decaf-done-properly', 'Development', null, LIGHT],
  ['admin-collections', '/content/collections', 'Development', null, LIGHT],
  ['admin-media', '/content/media', 'Development', null, BOTH],
  ['admin-media-credits', '/content/media', 'Development', async (p) => {
    await p.getByPlaceholder(/search/i).first().fill('beans-burlap');
    await p.waitForTimeout(1500);
    await p.getByText('beans-burlap.jpg').first().click();
    await p.getByRole('dialog').waitFor();
    await p.waitForTimeout(800);
    await p.getByRole('dialog').getByText(/credit/i).first().evaluate((el) => el.scrollIntoView({ block: 'center' }));
  }, BOTH],
  // Commerce (Ember & Oak)
  ['admin-products', '/content/collections/products', 'Development', null, LIGHT],
  ['admin-product-variants', '/content/collections/products', 'Development', async (p) => {
    await p.getByText(/^Boquete Gesha/).first().click();
    await p.waitForURL(/\/content\/collections\/products\/.+/);
    await p.waitForLoadState('networkidle').catch(() => {});
    await p.waitForTimeout(1000);
    // Fold each variant's option rows so SKU, price and stock of both variants fit on screen
    await p.evaluate(() => {
      for (const span of document.querySelectorAll('span.font-medium')) {
        if (!/^Item \d+$/.test(span.textContent ?? '')) continue;
        // nested: some ancestor (above this item's own header) is another repeater item's content
        const isItem = (e) => e instanceof HTMLElement && e.style.opacity !== '';
        let el = span.parentElement;
        while (el && !isItem(el)) el = el.parentElement;
        el = el?.parentElement;
        let nested = false;
        while (el && !nested) {
          if (isItem(el) && /^Item \d+$/.test(el.querySelector('span.font-medium')?.textContent ?? '')) nested = true;
          el = el.parentElement;
        }
        if (nested) span.nextElementSibling?.click();
      }
    });
    await p.waitForTimeout(500);
    await scrollTo('Variants')(p);
  }, BOTH],
  ['admin-orders', '/commerce/orders', 'Development', null, BOTH],
  ['admin-order', '/commerce/orders', 'Development', async (p) => p.getByRole('link', { name: /^#/ }).nth(3).click(), LIGHT],
  ['admin-commerce-settings', '/settings/commerce', 'Development', null, LIGHT],
  // Site settings (Ember & Oak)
  ['admin-theme', '/settings/theme', 'Development', null, BOTH],
  ['admin-banners', '/settings/banners', 'Development', null, BOTH],
  ['admin-social', '/settings/social', 'Development', null, LIGHT],
  ['admin-seo-settings', '/settings/seo', 'Development', null, LIGHT],
  ['admin-redirects', '/settings/redirects', 'Development', null, LIGHT],
  // Operations
  ['admin-environments', '/settings/environments', 'Development', null, LIGHT],
  ['admin-team', '/settings/team', 'Development', null, BOTH],
  ['admin-audit-log', '/settings/audit-log', 'Development', async (p) => {
    // One editor's changes: content and entry updates with field names, no API key rows
    await p.getByPlaceholder('Email or key').fill('marisol.vega@example.com');
    await p.getByRole('button', { name: 'Apply filters' }).click();
    await p.waitForTimeout(1500);
    await scrollTo('Activity')(p);
    await p.getByRole('list', { name: 'Audit entries' }).getByRole('button', { name: /content\.page\.updated/ }).first().click();
  }, BOTH],
  ['admin-backups', '/settings/backups', 'Development', null, BOTH],
  ['admin-samples', '/settings/samples', 'Development', null, BOTH],
  // Forms (Harbor Table)
  ['admin-forms', '/content/forms', 'Staging', null, LIGHT],
  ['admin-form-builder', '/content/forms', 'Staging', cateringForm(null), BOTH],
  ['admin-form-pipeline', '/content/forms', 'Staging', cateringForm('Pipeline'), BOTH],
  ['admin-form-entries', '/content/forms', 'Staging', cateringForm('Entries'), BOTH],
  ['admin-form-entry', '/content/forms', 'Staging', async (p) => {
    await cateringForm('Entries')(p);
    await p.waitForLoadState('networkidle').catch(() => {});
    await p.getByText('Avery Lindqvist').first().click();
  }, LIGHT],
  ['admin-form-reports', '/content/forms', 'Staging', cateringForm('Reports'), BOTH],
];

async function settle(page) {
  await page.waitForLoadState('networkidle', { timeout: 20_000 }).catch(() => {});
  await page.mouse.move(1430, 890);
  await page.waitForTimeout(800);
}

async function shot(page, name, scheme) {
  const file = path.join(OUT, `${name}${scheme === 'dark' ? '-dark' : ''}.jpg`);
  await page.screenshot({ path: file, type: 'jpeg', quality: 82 });
  console.log('  ', path.relative(process.cwd(), file));
}

const browser = await chromium.launch();
try {
  // Sign in once
  const login = await browser.newPage({ baseURL: ADMIN });
  await login.goto('/login');
  await login.getByLabel('Email').fill(EMAIL);
  await login.getByLabel('Password').fill(PASSWORD);
  await login.getByRole('button', { name: 'Sign in' }).click();
  await login.waitForURL((u) => !u.pathname.startsWith('/login'), { timeout: 30_000 });
  const tenants = await (await login.request.get('/api/session/tenants')).json();
  const list = tenants.tenants ?? tenants.data ?? tenants;
  const demo = list.find((t) => t.name === 'Demo') ?? list[0];
  const envs = demo.environments ?? (await (await login.request.get(`/api/tenants/${demo.id}/environments`)).json()).environments;
  const state = await login.context().storageState();
  await login.close();

  for (const scheme of ['light', 'dark']) {
    const ctx = await browser.newContext({ baseURL: ADMIN, storageState: state, viewport: { width: 1440, height: 900 }, colorScheme: scheme });
    await ctx.addInitScript((s) => localStorage.setItem('theme', s), scheme);
    const page = await ctx.newPage();
    console.log(`Admin UI (${scheme})`);
    let current = null;
    for (const [name, url, envName, action, schemes] of ADMIN_SHOTS) {
      if (!schemes.includes(scheme) || (ONLY && !ONLY.has(name))) continue;
      try {
        if (envName !== current) {
          const env = envs.find((e) => e.name === envName);
          await page.request.post('/api/session/switch', { data: { tenantId: demo.id, environmentId: env.id } });
          current = envName;
        }
        await page.goto(url);
        await settle(page);
        if (action) { await action(page); await settle(page); }
        await shot(page, name, scheme);
      } catch (e) {
        console.log(`   skipped ${name}: ${e.message.split('\n')[0]}`);
      }
    }
    await ctx.close();
  }

  // API reference and the marketing website
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  const page = await ctx.newPage();
  console.log('API reference and website');
  for (const [name, url] of [
    ['api-docs', `${API}/docs`],
    ['website-home', `${SITE}/`],
    ['website-guide', `${SITE}/docs/`],
  ]) {
    if (ONLY && !ONLY.has(name)) continue;
    try {
      await page.goto(url);
      await settle(page);
      await shot(page, name, 'light');
    } catch (e) {
      console.log(`   skipped ${name}: ${e.message.split('\n')[0]}`);
    }
  }
  await ctx.close();
} finally {
  await browser.close();
}
