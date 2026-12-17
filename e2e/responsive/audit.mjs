#!/usr/bin/env node
/**
 * Responsive audit: every demo site and the Loomwork website, on phones and tablets from the past two
 * years (portrait and landscape) and three desktop widths.
 *
 *   pnpm test:responsive                                 all sites, all devices, the local showcase
 *   pnpm test:responsive --sites coffee,dj --devices phone
 *   pnpm test:responsive --url coffee=http://localhost:4601 --pages-from e2e/responsive/output/before/report.json
 *
 * Per site it visits up to 15 representative pages (home, the header nav, one detail page per listing,
 * contact, privacy, shop/product/cart and forms; found from the header, footer and sitemap) and records:
 *   horizontal-overflow       the page is wider than the viewport, or content is cut off at its edges
 *   text-overlap              two pieces of text in a key component (header, nav, footer, cards, forms…) overlap
 *   text-out-of-box           text (a long email or URL) runs past the edge of its block
 *   nav-item-wrapped          a header nav item breaks onto two lines
 *   demo-bar-lines            the demo bar takes more than two lines
 *   banner-overflow           a notification banner (spec 061) is wider than the screen
 *   social-overflow           the share bar or a social links list (spec 062) is wider than the screen
 *   banner-collapsed-lines    a collapsed banner takes more than one line
 *   header-control-offscreen  a header control (the cart) is past the edge of the viewport
 *   tap-target-small          an interactive element smaller than 44×44 on a touch device (inline links excepted)
 *   input-zoom                a form field with text under 16px (iOS zooms in on focus)
 *   text-small                text under 12px
 *   image-broken / image-overflow
 *   fixed-overlap             fixed/sticky elements (demo bar, sample pill, player, cookie banner) overlap
 *   covered-by-fixed          a fixed element covers a control at the top or the bottom of the page
 *   nav-*                     the main navigation is unreachable, or its menu button is not usable by
 *                             keyboard and screen readers (aria-expanded, Esc closes, focus, scroll lock)
 * and saves a full-page screenshot per device and page.
 *
 * Output (gitignored): e2e/responsive/output/<label>/report.json, report.md and screenshots/.
 * Options: --sites, --devices (names or classes: phone, tablet, desktop, portrait, landscape), --max-pages,
 * --concurrency, --label, --out, --url site=url (repeatable), --pages-from report.json, --compare report.json,
 * --no-screenshots, --strict (exit 1 when anything but an accepted exception is found).
 * Base URLs default to the local showcase; AUDIT_URL_<SITE> also overrides one.
 * Accepted exceptions live in e2e/responsive/exceptions.json ({ site, type, selector, reason }).
 */
import { createRequire } from 'node:module';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { layoutChecks, navFacts } from './checks.mjs';
import { selectDevices } from './devices.mjs';

const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = resolve(HERE, '../..');

export const SITES = {
  www: { name: 'Loomwork website', url: 'http://localhost:4508' },
  coffee: { name: 'Ember & Oak (Next.js)', url: 'http://localhost:4509' },
  travel: { name: 'Wayfarer Journal (Astro)', url: 'http://localhost:4502' },
  restaurant: { name: 'Harbor Table (Nuxt)', url: 'http://localhost:4503' },
  saas: { name: 'Relay (SvelteKit)', url: 'http://localhost:4504' },
  agency: { name: 'Northlight Studio (ASP.NET Core)', url: 'http://localhost:4505' },
  dj: { name: 'Halcyon Hart (SvelteKit)', url: 'http://localhost:4506' },
  launch: { name: 'Volta (Astro)', url: 'http://localhost:4507' },
};

export function parseArgs(argv) {
  const out = { sites: null, devices: null, maxPages: 15, concurrency: 6, label: null, out: null, urls: {}, pagesFrom: null, compare: null, screenshots: true, strict: false };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    const [flag, inline] = a.includes('=') && a.startsWith('--') && !a.startsWith('--url') ? a.split(/=(.*)/s) : [a, undefined];
    const next = () => inline ?? argv[++i];
    if (flag === '--sites') out.sites = next().split(',').map((s) => s.trim()).filter(Boolean);
    else if (flag === '--devices') out.devices = next();
    else if (flag === '--max-pages') out.maxPages = Number(next());
    else if (flag === '--concurrency') out.concurrency = Number(next());
    else if (flag === '--label') out.label = next();
    else if (flag === '--out') out.out = next();
    else if (flag === '--pages-from') out.pagesFrom = next();
    else if (flag === '--compare') out.compare = next();
    else if (flag === '--no-screenshots') out.screenshots = false;
    else if (flag === '--strict') out.strict = true;
    else if (a === '--url' || a.startsWith('--url=')) {
      const v = a === '--url' ? argv[++i] : a.slice('--url='.length);
      const [site, url] = v.split(/=(.*)/s);
      out.urls[site] = url;
    } else throw new Error(`Unknown option: ${a}`);
  }
  return out;
}

function loadPlaywright() {
  for (const from of ['package.json', 'admin/package.json', 'website/package.json']) {
    try {
      return createRequire(join(ROOT, from))('@playwright/test');
    } catch {
      /* try the next workspace */
    }
  }
  throw new Error('@playwright/test is not installed: run pnpm install');
}

const SKIP = /\.(xml|txt|json|pdf|zip|mp3|wav|jpg|png|webp|svg|ics)$|^\/(api|_next|_astro|_nuxt|_app|og)\//i;

function samePath(base, href) {
  try {
    const u = new URL(href, base);
    if (u.origin !== new URL(base).origin) return null;
    if (SKIP.test(u.pathname)) return null;
    return u.pathname.replace(/\/$/, '') || '/';
  } catch {
    return null;
  }
}

/** A representative page set: home, header nav, one detail per listing, contact/privacy/shop/cart/forms. */
export async function discoverPages(browser, base, max) {
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  const page = await ctx.newPage();
  const links = async (sel) => (await page.$$eval(sel, (as) => as.map((a) => a.href))).map((h) => samePath(base, h)).filter(Boolean);
  const visit = async (path) => {
    try {
      const res = await page.goto(new URL(path, base).href, { waitUntil: 'domcontentloaded', timeout: 30000 });
      return res && res.ok();
    } catch {
      return false;
    }
  };
  await visit('/');
  const header = [...new Set(await links('header a[href]'))].filter((p) => p !== '/');
  const footer = [...new Set(await links('footer a[href]'))];
  const body = [...new Set(await links('main a[href]'))];
  const special = [...header, ...footer, ...body].filter((p) => /contact|privacy|shop|cart|form|book|demo|pricing|start/i.test(p));
  const details = [];
  for (const listing of header.slice(0, 9)) {
    if (details.length >= 4) break;
    if (!(await visit(listing))) continue;
    const deeper = (await links('main a[href]')).find((p) => p.startsWith(`${listing}/`) && !/\/(tag|tags|category|categories|page)\//.test(p));
    if (deeper) details.push(deeper);
  }
  const shopExtras = [];
  if ([...header, ...footer].some((p) => p === '/shop') && (await visit('/shop'))) {
    const shopLinks = await links('main a[href]');
    const product = shopLinks.find((p) => /^\/shop\/(products?\/)?[^/]+$/.test(p) && !/cart|checkout/.test(p));
    if (product) shopExtras.push(product);
    shopExtras.push('/shop/cart');
  }
  let sitemap = [];
  for (const path of ['/sitemap.xml', '/sitemap-index.xml']) {
    try {
      const res = await fetch(new URL(path, base));
      if (!res.ok) continue;
      let xml = await res.text();
      const child = /<sitemap>\s*<loc>([^<]+)<\/loc>/.exec(xml);
      if (child) xml = await (await fetch(new URL(new URL(child[1]).pathname, base))).text();
      sitemap = [...xml.matchAll(/<loc>([^<]+)<\/loc>/g)].map((m) => samePath(base, new URL(new URL(m[1]).pathname, base).href)).filter(Boolean);
      break;
    } catch {
      /* no sitemap */
    }
  }
  await ctx.close();
  const order = ['/', ...header.slice(0, 7), ...details, ...special.filter((p) => /contact/.test(p)).slice(0, 1), ...special.filter((p) => /privacy/.test(p)).slice(0, 1), ...shopExtras, ...special, ...header.slice(7), ...sitemap.filter((p) => /form|book|demo/.test(p)), ...sitemap];
  // Only pages that answer 200 (a disabled shop answers 410, for example).
  const pages = [];
  for (const p of new Set(order)) {
    if (pages.length >= max) break;
    try {
      const res = await fetch(new URL(p, base), { redirect: 'follow' });
      if (res.ok) pages.push(p);
    } catch {
      /* skip */
    }
  }
  return pages;
}

async function scrollThrough(page) {
  await page.evaluate(async () => {
    const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
    const limit = 40000;
    for (let y = 0; y < Math.min(document.documentElement.scrollHeight, limit); y += Math.round(innerHeight * 0.8)) {
      window.scrollTo({ top: y, behavior: 'instant' });
      await sleep(70);
    }
    window.scrollTo({ top: 0, behavior: 'instant' });
  });
  await page.evaluate(() =>
    Promise.race([
      Promise.all([...document.images].filter((i) => !i.complete).map((i) => new Promise((r) => i.addEventListener('load', r, { once: true }) || i.addEventListener('error', r, { once: true })))),
      new Promise((r) => setTimeout(r, 5000)),
    ]),
  );
  await page.waitForTimeout(350);
}

/** Drives the header navigation: inline, or a menu button that opens a usable, accessible menu. */
async function navCheck(page, device) {
  const issues = [];
  const add = (type, detail = {}) => issues.push({ type, selector: 'header nav', ...detail });
  const f = await page.evaluate(navFacts);
  if (!f.header) return { mode: 'no-header', issues: [{ type: 'nav-no-header', selector: null }] };
  if (f.total === 0) return { mode: 'no-nav', issues };
  if (f.visible >= f.total) return { mode: 'inline', issues };
  if (!f.toggle) {
    add('nav-unreachable', { visible: f.visible, total: f.total });
    return { mode: 'hidden', issues };
  }
  if (f.toggle.tag === 'summary') add('nav-toggle-not-button', { detail: 'details/summary menu: no Esc, focus management or scroll lock' });
  else if (f.toggle.expanded === null) add('nav-toggle-no-aria-expanded');
  if (device.touch && (f.toggle.width < 43.5 || f.toggle.height < 43.5)) add('nav-toggle-small', { width: f.toggle.width, height: f.toggle.height });
  const toggle = page.locator('header button[aria-expanded], header summary, header button[aria-controls]').filter({ visible: true }).first();
  try {
    await toggle.focus();
    await page.keyboard.press('Enter');
    await page.waitForTimeout(450);
    const open = await page.evaluate(() => {
      const t = document.querySelector('header button[aria-expanded], header summary, header button[aria-controls]');
      const locked = [document.documentElement, document.body].some((el) => {
        const cs = getComputedStyle(el);
        return cs.overflow === 'hidden' || cs.overflowY === 'hidden' || cs.position === 'fixed';
      });
      const covered = [];
      const header = t?.closest('header');
      for (const a of header?.querySelectorAll('nav a[href]') ?? []) {
        const r = a.getBoundingClientRect();
        if (r.width === 0 || r.bottom < 0 || r.top > innerHeight) continue;
        const hit = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
        if (hit && !a.contains(hit) && !hit.contains(a)) covered.push(a.textContent.trim());
      }
      return { expanded: t?.getAttribute('aria-expanded') ?? (t?.closest('details')?.open ? 'true(details)' : null), locked, covered };
    });
    open.facts = await page.evaluate(navFacts);
    if (open.facts.visible < open.facts.total) add('nav-menu-incomplete', { visible: open.facts.visible, total: open.facts.total, detail: 'links not all visible (or partly off-screen) with the menu open' });
    if (open.expanded !== 'true' && f.toggle.tag !== 'summary') add('nav-toggle-aria', { expanded: open.expanded });
    if (open.covered.length) add('nav-menu-covered', { links: open.covered.slice(0, 5) });
    if (device.class === 'phone' && !open.locked) add('nav-scroll-not-locked');
    await page.keyboard.press('Tab');
    const inMenu = await page.evaluate(() => {
      const el = document.activeElement;
      return !!el && !!el.closest('header') && !!el.closest('nav, [role="dialog"], [data-nav-menu]');
    });
    if (!inMenu) add('nav-focus-not-in-menu');
    await page.keyboard.press('Escape');
    await page.waitForTimeout(450);
    const closed = await page.evaluate(() => {
      const t = document.querySelector('header button[aria-expanded], header summary, header button[aria-controls]');
      return { expanded: t?.getAttribute('aria-expanded') ?? (t?.closest('details')?.open ? 'true(details)' : 'false'), focusOnToggle: document.activeElement === t };
    });
    closed.visible = (await page.evaluate(navFacts)).visible;
    if (String(closed.expanded).startsWith('true') || closed.visible > f.visible) add('nav-escape-does-not-close');
    else if (!closed.focusOnToggle) add('nav-focus-not-returned');
  } catch (err) {
    add('nav-toggle-error', { detail: String(err.message ?? err).slice(0, 200) });
  }
  return { mode: 'toggle', issues };
}

async function auditPage(page, device, base, path, shotDir) {
  const url = new URL(path, base).href;
  const result = { path, issues: [] };
  let res;
  try {
    res = await page.goto(url, { waitUntil: 'load', timeout: 45000 });
  } catch (err) {
    result.issues.push({ type: 'load-error', selector: null, detail: String(err.message ?? err).slice(0, 200) });
    return result;
  }
  if (!res || res.status() >= 400) {
    result.issues.push({ type: 'http-error', selector: null, status: res?.status() });
    return result;
  }
  await scrollThrough(page);
  const top = await page.evaluate(layoutChecks, { touch: device.touch, phase: 'top', deviceWidth: device.context.viewport.width });
  result.issues.push(...top.issues);
  result.fixed = top.fixed;
  if (shotDir) {
    const file = join(shotDir, `${path === '/' ? 'home' : path.replace(/^\//, '').replace(/[^a-z0-9]+/gi, '_')}.jpg`);
    try {
      await page.screenshot({ path: file, fullPage: true, type: 'jpeg', quality: 55, timeout: 30000 });
      result.screenshot = file.slice(ROOT.length + 1);
    } catch (err) {
      result.screenshotError = String(err.message ?? err).slice(0, 120);
    }
  }
  await page.evaluate(() => window.scrollTo({ top: document.documentElement.scrollHeight, behavior: 'instant' }));
  await page.waitForTimeout(500);
  const bottom = await page.evaluate(layoutChecks, { touch: device.touch, phase: 'bottom', deviceWidth: device.context.viewport.width });
  result.issues.push(...bottom.issues);
  await page.evaluate(() => window.scrollTo({ top: 0, behavior: 'instant' }));
  return result;
}

async function pool(items, size, fn) {
  const queue = [...items];
  const workers = Array.from({ length: Math.min(size, queue.length) }, async () => {
    while (queue.length) await fn(queue.shift());
  });
  await Promise.all(workers);
}

function loadExceptions() {
  const file = join(HERE, 'exceptions.json');
  return existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')).exceptions ?? [] : [];
}

export function isAccepted(exceptions, site, issue) {
  return exceptions.find((e) => (!e.site || e.site === site) && e.type === issue.type && (!e.selector || String(issue.selector ?? '').includes(e.selector)));
}

/** Counts per site × device class × issue type, and distinct findings (site, type, selector). */
export function summarise(report, exceptions = []) {
  const counts = {};
  const distinct = new Map();
  const accepted = new Map();
  for (const run of report.runs) {
    for (const page of run.pages) {
      for (const issue of page.issues) {
        const ex = isAccepted(exceptions, run.site, issue);
        const key = `${run.site}|${issue.type}|${issue.selector ?? ''}`;
        if (ex) {
          if (!accepted.has(key)) accepted.set(key, { site: run.site, type: issue.type, selector: issue.selector, reason: ex.reason, count: 0 });
          accepted.get(key).count++;
          continue;
        }
        const c = ((counts[run.site] ??= {})[run.class] ??= {});
        c[issue.type] = (c[issue.type] ?? 0) + 1;
        if (!distinct.has(key)) distinct.set(key, { site: run.site, type: issue.type, selector: issue.selector, example: { device: run.device, path: page.path, ...issue }, devices: new Set(), pages: new Set(), count: 0 });
        const d = distinct.get(key);
        d.devices.add(run.device);
        d.pages.add(page.path);
        d.count++;
      }
    }
  }
  return { counts, distinct: [...distinct.values()].map((d) => ({ ...d, devices: [...d.devices], pages: [...d.pages] })), accepted: [...accepted.values()] };
}

const total = (byClass) => Object.values(byClass ?? {}).reduce((n, t) => n + Object.values(t).reduce((a, b) => a + b, 0), 0);

export function markdown(report, summary, compare) {
  const lines = [`# Responsive audit: ${report.label}`, '', `${report.startedAt} · ${report.devices.length} devices · ${report.runs.length} site/device runs · ${report.runs.reduce((n, r) => n + r.pages.length, 0)} page views`, ''];
  lines.push('## Issues per site and device class', '', '| Site | Phone | Tablet | Desktop | Total | Distinct |', '| --- | ---: | ---: | ---: | ---: | ---: |');
  for (const site of report.sites) {
    const c = summary.counts[site] ?? {};
    const sum = (cls) => Object.values(c[cls] ?? {}).reduce((a, b) => a + b, 0);
    lines.push(`| ${site} | ${sum('phone')} | ${sum('tablet')} | ${sum('desktop')} | ${total(c)} | ${summary.distinct.filter((d) => d.site === site).length} |`);
  }
  if (compare) {
    lines.push('', `## Before → after (compared with ${compare.label})`, '', '| Site | Phone | Tablet | Desktop | Total |', '| --- | --- | --- | --- | --- |');
    for (const site of report.sites) {
      const b = compare.summary.counts[site] ?? {};
      const a = summary.counts[site] ?? {};
      const sum = (c, cls) => Object.values(c[cls] ?? {}).reduce((x, y) => x + y, 0);
      lines.push(`| ${site} | ${sum(b, 'phone')} → ${sum(a, 'phone')} | ${sum(b, 'tablet')} → ${sum(a, 'tablet')} | ${sum(b, 'desktop')} → ${sum(a, 'desktop')} | ${total(b)} → ${total(a)} |`);
    }
  }
  lines.push('', '## Issue types', '', '| Site | Type | Count |', '| --- | --- | ---: |');
  for (const site of report.sites) {
    const byType = {};
    for (const cls of Object.values(summary.counts[site] ?? {})) for (const [t, n] of Object.entries(cls)) byType[t] = (byType[t] ?? 0) + n;
    for (const [t, n] of Object.entries(byType).sort((a, b) => b[1] - a[1])) lines.push(`| ${site} | ${t} | ${n} |`);
  }
  lines.push('', '## Navigation', '', '| Site | Device | Mode | Issues |', '| --- | --- | --- | --- |');
  for (const run of report.runs) lines.push(`| ${run.site} | ${run.device} | ${run.nav?.mode ?? '-'} | ${(run.nav?.issues ?? []).map((i) => i.type).join(', ') || 'ok'} |`);
  lines.push('', '## Distinct findings', '');
  for (const d of summary.distinct.sort((a, b) => a.site.localeCompare(b.site) || b.count - a.count)) {
    const ex = { ...d.example };
    delete ex.type;
    delete ex.selector;
    lines.push(`- **${d.site}** \`${d.type}\` ${d.selector ? `\`${d.selector}\`` : ''} — ${d.count}× on ${d.devices.length} device(s), ${d.pages.length} page(s); e.g. ${JSON.stringify(ex).slice(0, 400)}`);
  }
  if (summary.accepted.length) {
    lines.push('', '## Accepted exceptions', '');
    for (const a of summary.accepted) lines.push(`- **${a.site}** \`${a.type}\` \`${a.selector ?? ''}\` (${a.count}×): ${a.reason}`);
  }
  return `${lines.join('\n')}\n`;
}

export async function main(argv = process.argv.slice(2)) {
  const opts = parseArgs(argv);
  const { chromium } = loadPlaywright();
  const siteIds = opts.sites ?? Object.keys(SITES);
  for (const s of siteIds) if (!SITES[s]) throw new Error(`Unknown site: ${s} (one of ${Object.keys(SITES).join(', ')})`);
  const devices = selectDevices(opts.devices);
  if (!devices.length) throw new Error(`No devices match ${opts.devices}`);
  const label = opts.label ?? new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
  const outDir = resolve(opts.out ?? join(HERE, 'output', label));
  mkdirSync(outDir, { recursive: true });
  const urlOf = (s) => opts.urls[s] ?? process.env[`AUDIT_URL_${s.toUpperCase()}`] ?? SITES[s].url;
  const previous = opts.pagesFrom ? JSON.parse(readFileSync(opts.pagesFrom, 'utf8')) : null;

  const browser = await chromium.launch();
  const report = { label, startedAt: new Date().toISOString(), sites: siteIds, urls: {}, pages: {}, devices: devices.map((d) => d.name), runs: [] };
  try {
    for (const site of siteIds) {
      const base = urlOf(site);
      report.urls[site] = base;
      report.pages[site] = previous?.pages?.[site] ?? (await discoverPages(browser, base, opts.maxPages));
      console.log(`${site} (${base}): ${report.pages[site].length} pages: ${report.pages[site].join(' ')}`);
    }
    const tasks = siteIds.flatMap((site) => devices.map((device) => ({ site, device })));
    let done = 0;
    await pool(tasks, opts.concurrency, async ({ site, device }) => {
      const base = report.urls[site];
      const ctx = await browser.newContext({ ...device.context, reducedMotion: 'no-preference' });
      const page = await ctx.newPage();
      page.setDefaultTimeout(20000);
      const run = { site, device: device.name, class: device.class, pages: [] };
      const shotDir = opts.screenshots ? join(outDir, 'screenshots', site, device.name.replace(/\s+/g, '-')) : null;
      if (shotDir) mkdirSync(shotDir, { recursive: true });
      try {
        for (const path of report.pages[site]) run.pages.push(await auditPage(page, device, base, path, shotDir));
        await page.goto(new URL('/', base).href, { waitUntil: 'load', timeout: 45000 });
        await page.waitForTimeout(300);
        run.nav = await navCheck(page, device);
        if (run.nav.issues.length) run.pages[0]?.issues.push(...run.nav.issues);
      } catch (err) {
        run.error = String(err.message ?? err).slice(0, 300);
      } finally {
        await ctx.close();
      }
      report.runs.push(run);
      done++;
      const n = run.pages.reduce((a, p) => a + p.issues.length, 0);
      console.log(`[${done}/${tasks.length}] ${site} · ${device.name}: ${n} issue(s)${run.error ? ` (error: ${run.error})` : ''}`);
    });
  } finally {
    await browser.close();
  }
  report.runs.sort((a, b) => siteIds.indexOf(a.site) - siteIds.indexOf(b.site) || report.devices.indexOf(a.device) - report.devices.indexOf(b.device));
  const exceptions = loadExceptions();
  const summary = summarise(report, exceptions);
  const compare = opts.compare ? (() => {
    const prev = JSON.parse(readFileSync(opts.compare, 'utf8'));
    return { label: prev.label, summary: summarise(prev, exceptions) };
  })() : null;
  report.summary = { counts: summary.counts, accepted: summary.accepted, distinct: summary.distinct.length };
  writeFileSync(join(outDir, 'report.json'), JSON.stringify(report, null, 2));
  writeFileSync(join(outDir, 'report.md'), markdown(report, summary, compare));
  const remaining = summary.distinct.length;
  console.log(`\nReport: ${join(outDir, 'report.md').slice(ROOT.length + 1)} · ${remaining} distinct finding(s), ${summary.accepted.length} accepted exception(s)`);
  if (opts.strict && remaining > 0) process.exitCode = 1;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch((err) => {
    console.error(err);
    process.exit(1);
  });
}
