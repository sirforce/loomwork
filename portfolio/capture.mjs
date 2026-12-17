/**
 * Capture portfolio and launch screenshots from a local demo stack (demo content only).
 *
 *   scripts/demo-stack.sh                         # API :3960, Admin :3961, ember-and-oak loaded
 *   pnpm --filter website build && pnpm --filter website preview --port 4321 &
 *   node portfolio/capture.mjs                    # → portfolio/media/*.jpg
 *
 * Signs in with the demo stack's default admin (LOOMWORK_ADMIN_EMAIL / LOOMWORK_ADMIN_PASSWORD to override).
 * Uses @playwright/test from the admin package.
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
const OUT = path.join(here, 'media');
mkdirSync(OUT, { recursive: true });

/** name, url, optional action before the shot, schemes to capture */
const ADMIN_SHOTS = [
  ['admin-dashboard', '/dashboard', null, ['light', 'dark']],
  ['admin-pages', '/content/pages', null, ['light', 'dark']],
  ['admin-page-editor', '/content/pages/landing-page/about', null, ['light', 'dark']],
  ['admin-page-seo', '/content/pages/landing-page/about', async (p) => p.getByRole('tab', { name: /seo/i }).click(), ['light', 'dark']],
  ['admin-post-editor', '/content/posts/decaf-done-properly', null, ['light']],
  ['admin-collections', '/content/collections', null, ['light']],
  ['admin-media', '/content/media', null, ['light', 'dark']],
  ['admin-environments', '/settings/environments', null, ['light']],
  ['admin-backups', '/settings/backups', null, ['light', 'dark']],
  ['admin-seo-settings', '/settings/seo', null, ['light']],
  ['admin-redirects', '/settings/redirects', null, ['light']],
];

async function settle(page) {
  await page.waitForLoadState('networkidle', { timeout: 20_000 }).catch(() => {});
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
  // Demo tenant, Development environment
  const tenants = await (await login.request.get('/api/session/tenants')).json();
  const list = tenants.tenants ?? tenants.data ?? tenants;
  const demo = list.find((t) => t.name === 'Demo') ?? list[0];
  const envs = demo.environments ?? (await (await login.request.get(`/api/tenants/${demo.id}/environments`)).json()).environments;
  const dev = envs.find((e) => e.name === 'Development');
  await login.request.post('/api/session/switch', { data: { tenantId: demo.id, environmentId: dev.id } });
  const state = await login.context().storageState();
  await login.close();

  for (const scheme of ['light', 'dark']) {
    const ctx = await browser.newContext({ baseURL: ADMIN, storageState: state, viewport: { width: 1440, height: 900 }, colorScheme: scheme });
    await ctx.addInitScript((s) => localStorage.setItem('theme', s), scheme);
    const page = await ctx.newPage();
    console.log(`Admin UI (${scheme})`);
    for (const [name, url, action, schemes] of ADMIN_SHOTS) {
      if (!schemes.includes(scheme)) continue;
      try {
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
