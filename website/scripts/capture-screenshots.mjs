#!/usr/bin/env node
/**
 * Capture screenshots for loomwork.link's demo gallery: Admin UI screens (light and dark,
 * 1440×900) and starter sites (desktop 1440×900 and mobile 390×844), as JPEG (quality 80).
 *
 *   scripts/demo-stack.sh [sample-set]                   # API :3960, Admin :3961, writes .env.demo
 *   pnpm --filter website screenshots                    # Admin UI only
 *   pnpm --filter website screenshots -- --sites coffee=http://localhost:4100
 *   pnpm --filter website screenshots -- --sites-only --sites travel=http://localhost:4101
 *
 * Output: public/images/screenshots/admin/<screen>-<theme>.jpg and
 * public/images/screenshots/sites/<demo>-<page>-<desktop|mobile>.jpg, plus
 * src/lib/screenshots.generated.json (merged with what is already there, so demos can be
 * captured one at a time: the demo stack holds one sample set at a time).
 *
 * Sign-in: LOOMWORK_ADMIN_EMAIL / LOOMWORK_ADMIN_PASSWORD, else the demo stack's defaults read
 * from scripts/demo-stack.sh. Credentials are never printed. Uses @playwright/test from the
 * admin package; nothing is started or stopped here.
 */
import { createRequire } from 'node:module';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const here = path.dirname(fileURLToPath(import.meta.url));
const WEBSITE = path.resolve(here, '..');
const ROOT = path.resolve(WEBSITE, '..');
const { chromium } = createRequire(path.join(ROOT, 'admin/package.json'))('@playwright/test');
const sharp = createRequire(path.join(WEBSITE, 'package.json'))('sharp');

const args = process.argv.slice(2);
const flag = (name) => args.includes(`--${name}`);
const ADMIN = process.env.ADMIN_URL ?? 'http://localhost:3961';
const OUT = path.join(WEBSITE, 'public', 'images', 'screenshots');
const MANIFEST = path.join(WEBSITE, 'src', 'lib', 'screenshots.generated.json');
const MAX_BYTES = 350 * 1024;

/** The demo stack's default admin, from the environment or scripts/demo-stack.sh. */
function credentials() {
  const script = readFileSync(path.join(ROOT, 'scripts', 'demo-stack.sh'), 'utf8');
  const def = (name) => script.match(new RegExp(`${name}=\\$\\{${name}:-([^}]+)\\}`))?.[1];
  return {
    email: process.env.LOOMWORK_ADMIN_EMAIL ?? def('LOOMWORK_ADMIN_EMAIL'),
    password: process.env.LOOMWORK_ADMIN_PASSWORD ?? def('LOOMWORK_ADMIN_PASSWORD'),
  };
}

/** Sample set loaded in the demo stack (from .env.demo), for alt text. */
function demoSet() {
  for (const dir of [ROOT, path.resolve(ROOT, '..', '..', '..')]) {
    const f = path.join(dir, '.env.demo');
    if (existsSync(f)) return readFileSync(f, 'utf8').match(/^LOOMWORK_SAMPLE_SET=(.+)$/m)?.[1]?.trim();
  }
  return undefined;
}

const SET_NAMES = {
  'ember-and-oak': 'Ember & Oak Coffee',
  'wayfarer-journal': 'Wayfarer Journal',
  'harbor-table': 'Harbor Table',
  relay: 'Relay',
  'northlight-studio': 'Northlight Studio',
};

/** [file name, path, description, optional action] */
const ADMIN_SHOTS = [
  ['dashboard', '/dashboard', 'the dashboard'],
  ['pages', '/content/pages', 'the pages list'],
  ['page-editor', '/content/pages/landing-page/about', 'the page editor'],
  ['page-seo', '/content/pages/landing-page/about', 'the SEO tab of the page editor', async (p) => p.getByRole('tab', { name: /seo/i }).click()],
  ['posts', '/content/posts', 'the blog posts list'],
  ['collections', '/content/collections', 'collections'],
  ['media', '/content/media', 'the media library'],
  ['environments', '/settings/environments', 'environment settings'],
  ['api-keys', '/settings/api-keys', 'API keys (values masked)'],
  ['backups', '/settings/backups', 'backups, export and import'],
  ['seo-settings', '/settings/seo', 'site SEO settings'],
  ['seo-audit', '/settings/seo/audit', 'the SEO audit'],
];

/** Demo sites: --sites coffee=http://localhost:4100,travel=http://localhost:4101 */
const DEMOS = {
  coffee: { set: 'ember-and-oak', framework: 'Next.js', pages: [['home', '/'], ['product', '/shop/guji-highlands'], ['brew-guide', '/brew-guides/pour-over']] },
  travel: { set: 'wayfarer-journal', framework: 'Astro', pages: [['home', '/'], ['destination', '/destinations'], ['itinerary', '/itineraries/lofoten-by-road-and-ferry']] },
  restaurant: { set: 'harbor-table', framework: 'Nuxt', pages: [['home', '/'], ['menu', '/menu'], ['events', '/events']] },
  saas: { set: 'relay', framework: 'SvelteKit', pages: [['home', '/'], ['features', '/features'], ['pricing', '/pricing']] },
  agency: { set: 'northlight-studio', framework: 'ASP.NET Core', pages: [['home', '/'], ['work', '/work'], ['case-study', '/work/fenwick-mutual-rebrand']] },
};
const siteArgs = () => {
  const i = args.indexOf('--sites');
  if (i < 0) return [];
  return args[i + 1].split(',').map((pair) => {
    const [demo, url] = pair.split('=');
    if (!DEMOS[demo]) throw new Error(`Unknown demo "${demo}". Demos: ${Object.keys(DEMOS).join(', ')}`);
    return { demo, url: url.replace(/\/$/, '') };
  });
};

async function settle(page) {
  await page.waitForLoadState('networkidle', { timeout: 20_000 }).catch(() => {});
  await page.waitForTimeout(800);
}

const manifest = existsSync(MANIFEST) ? JSON.parse(readFileSync(MANIFEST, 'utf8')) : [];
function record(entry) {
  const i = manifest.findIndex((m) => m.id === entry.id && m.theme === entry.theme);
  if (i >= 0) manifest[i] = entry;
  else manifest.push(entry);
}

/** Screenshot to JPEG q80; lower the quality if the file is over 350 KB. */
async function shoot(page, file) {
  const png = await page.screenshot({ type: 'png' });
  let q = 80;
  let buf;
  do {
    buf = await sharp(png).jpeg({ quality: q, mozjpeg: true }).toBuffer();
    q -= 6;
  } while (buf.length > MAX_BYTES && q > 40);
  mkdirSync(path.dirname(file), { recursive: true });
  writeFileSync(file, buf);
  const meta = await sharp(buf).metadata();
  console.log(`   ${path.relative(WEBSITE, file)} (${Math.round(buf.length / 1024)} KB)`);
  return { width: meta.width, height: meta.height };
}

const browser = await chromium.launch();
try {
  if (!flag('sites-only')) {
    const { email, password } = credentials();
    if (!email || !password) throw new Error('No admin credentials: set LOOMWORK_ADMIN_EMAIL and LOOMWORK_ADMIN_PASSWORD');
    const set = demoSet();
    const login = await browser.newPage({ baseURL: ADMIN });
    await login.goto('/login');
    await login.getByLabel('Email').fill(email);
    await login.getByLabel('Password').fill(password);
    await login.getByRole('button', { name: 'Sign in' }).click();
    await login.waitForURL((u) => !u.pathname.startsWith('/login'), { timeout: 30_000 });
    const tenants = await (await login.request.get('/api/session/tenants')).json();
    const list = tenants.tenants ?? tenants.data ?? tenants;
    const demo = list.find((t) => t.name === 'Demo') ?? list[0];
    const envs = demo.environments ?? (await (await login.request.get(`/api/tenants/${demo.id}/environments`)).json()).environments;
    const dev = envs.find((e) => e.name === 'Development') ?? envs[0];
    await login.request.post('/api/session/switch', { data: { tenantId: demo.id, environmentId: dev.id } });
    const state = await login.context().storageState();
    await login.close();

    for (const theme of ['light', 'dark']) {
      const ctx = await browser.newContext({ baseURL: ADMIN, storageState: state, viewport: { width: 1440, height: 900 }, colorScheme: theme });
      await ctx.addInitScript((s) => localStorage.setItem('theme', s), theme);
      const page = await ctx.newPage();
      console.log(`Admin UI (${theme})`);
      for (const [name, url, what, action] of ADMIN_SHOTS) {
        try {
          const res = await page.goto(url);
          if (res && res.status() >= 400) throw new Error(`HTTP ${res.status()}`);
          await settle(page);
          if (page.url().includes('/login')) throw new Error('signed out');
          if (action) {
            await action(page);
            await settle(page);
          }
          // Never show key values, even demo ones
          await page.evaluate(() => {
            const re = /cms_(read|write)_[0-9a-f]+(?:\.\.\.|…)?/g;
            const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
            for (let n = walker.nextNode(); n; n = walker.nextNode()) if (/cms_(read|write)_[0-9a-f]/.test(n.nodeValue)) n.nodeValue = n.nodeValue.replace(re, (_, k) => `cms_${k}_••••••••••••`);
            for (const i of document.querySelectorAll('input')) if (/cms_(read|write)_/.test(i.value)) i.value = i.value.replace(/_[0-9a-f]+/, '_••••••••••••');
          });
          const file = path.join(OUT, 'admin', `${name}-${theme}.jpg`);
          const { width, height } = await shoot(page, file);
          record({
            id: `screenshots/admin/${name}`,
            theme,
            src: `/images/screenshots/admin/${name}-${theme}.jpg`,
            alt: `Loomwork Admin UI, ${what}${set ? `, with the ${SET_NAMES[set] ?? set} sample content` : ''} (${theme} mode)`,
            width,
            height,
            purpose: `Demo gallery: Admin UI ${what}`,
          });
        } catch (e) {
          console.log(`   skipped ${name}: ${e.message.split('\n')[0]}`);
        }
      }
      await ctx.close();
    }
  }

  for (const { demo, url } of siteArgs()) {
    const d = DEMOS[demo];
    for (const [device, viewport, mobile] of [['desktop', { width: 1440, height: 900 }, false], ['mobile', { width: 390, height: 844 }, true]]) {
      const ctx = await browser.newContext({ viewport, isMobile: mobile, hasTouch: mobile, deviceScaleFactor: mobile ? 2 : 1 });
      const page = await ctx.newPage();
      console.log(`${demo} (${d.framework}, ${device})`);
      for (const [name, p] of d.pages) {
        try {
          const res = await page.goto(url + p);
          if (res && res.status() >= 400) throw new Error(`HTTP ${res.status()}`);
          await settle(page);
          // Hide framework dev toolbars and badges (dev servers only; they carry framework logos)
          await page.addStyleTag({ content: 'nextjs-portal, astro-dev-toolbar, #nuxt-devtools-container, vite-error-overlay, [data-nextjs-toast] { display: none !important; }' });
          await page.waitForTimeout(200);
          const file = path.join(OUT, 'sites', `${demo}-${name}-${device}.jpg`);
          const { width, height } = await shoot(page, file);
          record({
            id: `screenshots/sites/${demo}-${name}-${device}`,
            theme: 'light',
            src: `/images/screenshots/sites/${demo}-${name}-${device}.jpg`,
            alt: `${SET_NAMES[d.set]} demo site (${d.framework} starter), ${name.replace(/-/g, ' ')} page on ${device === 'mobile' ? 'a phone' : 'a desktop'}`,
            width,
            height,
            purpose: `Demo gallery: ${demo} site, ${name}, ${device}`,
          });
        } catch (e) {
          console.log(`   skipped ${name}: ${e.message.split('\n')[0]}`);
        }
      }
      await ctx.close();
    }
  }
} finally {
  await browser.close();
  manifest.sort((a, b) => (a.id + a.theme).localeCompare(b.id + b.theme));
  writeFileSync(MANIFEST, JSON.stringify(manifest, null, 2) + '\n');
}
