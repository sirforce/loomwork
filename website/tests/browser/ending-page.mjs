#!/usr/bin/env node
/**
 * A form's ending on a page of the site (spec 080, step 2), in a real browser. Not part of `pnpm website:test`:
 * it needs Playwright, which this package does not depend on. It borrows the Admin UI's installation:
 *
 *   pnpm website:build && node website/tests/browser/ending-page.mjs                 # www
 *   node website/tests/browser/ending-page.mjs --site nextjs|sveltekit|nuxt          # a built starter
 *   … --shots <dir>   where screenshots go (default: a temporary folder, printed)
 *
 * It starts the fixture CMS (tests/fixtures/cms-server.mjs) and the built site, then, at 1440px and 390px, light
 * and dark: sends the contact form with an ending that names a page and expects to land there with the result
 * panel first in <main>, focused, sanitized, and gone from sessionStorage; Dismiss, and a reload, remove it. Then:
 * a page path that may not be followed (the ending stays in place), JavaScript off (in place, with a Continue
 * link), and for the starters a client-side navigation away and back. Any console error or hydration warning fails.
 */
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { startFixtureCms } from '../fixtures/cms-server.mjs';

const ROOT = fileURLToPath(new URL('../../..', import.meta.url));
const arg = (name, fallback) => {
  const i = process.argv.indexOf(`--${name}`);
  return i > 0 ? process.argv[i + 1] : fallback;
};
const SITE = arg('site', 'www');
const SHOTS = arg('shots', mkdtempSync(join(tmpdir(), 'lw-ending-page-')));
const PORT = Number(arg('port', 4420));
mkdirSync(SHOTS, { recursive: true });

let chromium;
try {
  ({ chromium } = createRequire(join(ROOT, 'admin/package.json'))('@playwright/test'));
} catch {
  console.error('Playwright is not installed for the Admin UI (admin/node_modules/@playwright/test): nothing run.');
  process.exit(2);
}

/**
 * How each site is started (already built), where its contact form is, and where the ending sends the respondent.
 * For Next.js that is a CMS page, so the client-side navigation that follows stays inside one route segment and
 * React keeps the same <main>: the case in which a panel left behind would show on the next page.
 */
const SITES = {
  www: { cwd: 'website', cmd: [process.execPath, 'dist/server/entry.mjs'], needs: 'website/dist/server/entry.mjs', form: '/contact/', to: '/pricing/', toTitle: 'Pricing', spa: false },
  nextjs: { cwd: 'starters/nextjs', cmd: [process.execPath, 'node_modules/next/dist/bin/next', 'start', '--port', String(PORT + 1)], needs: 'starters/nextjs/.next/BUILD_ID', form: '/contact', to: '/faq', toTitle: 'FAQ', toText: /question|faq/i, spa: true },
  sveltekit: { cwd: 'starters/sveltekit', cmd: [process.execPath, 'build'], needs: 'starters/sveltekit/build/index.js', form: '/contact', to: '/privacy', toTitle: 'Privacy', spa: true },
  nuxt: { cwd: 'starters/nuxt', cmd: [process.execPath, '.output/server/index.mjs'], needs: 'starters/nuxt/.output/server/index.mjs', form: '/contact', to: '/privacy', toTitle: 'Privacy', spa: true },
};
const site = SITES[SITE];
assert.ok(site, `unknown --site ${SITE}`);
assert.ok(existsSync(join(ROOT, site.needs)), `${site.needs} not found: build ${SITE} first`);

const cms = await startFixtureCms({ port: PORT });
const base = `http://127.0.0.1:${PORT + 1}`;
const child = spawn(site.cmd[0], site.cmd.slice(1), {
  cwd: join(ROOT, site.cwd),
  env: { PATH: process.env.PATH, HOST: '127.0.0.1', NITRO_HOST: '127.0.0.1', PORT: String(PORT + 1), NITRO_PORT: String(PORT + 1), NODE_ENV: 'production', ORIGIN: base, SITE_URL: base, LOOMWORK_API_URL: cms.url, LOOMWORK_READ_TOKEN: cms.token },
  stdio: ['ignore', 'pipe', 'pipe'],
});
let serverLog = '';
child.stdout.on('data', (d) => (serverLog += d));
child.stderr.on('data', (d) => (serverLog += d));
let browser;
const stop = async () => {
  await browser?.close().catch(() => {});
  child.kill();
  await cms.close();
};
for (let i = 0; ; i++) {
  if (child.exitCode !== null || i > 150) {
    await stop();
    throw new Error(`${SITE} did not start:\n${serverLog}`);
  }
  try {
    await fetch(`${base}/robots.txt`);
    break;
  } catch {
    await new Promise((r) => setTimeout(r, 200));
  }
}

// As the API answers an ending (renderEnding): rich text, a button, a page. The hostile parts are what the API
// would never send; the site must still not show them.
const BODY = '<p>We will reply to <strong>ada@example.com</strong> within two working days.</p><h3>What happens next</h3><ul><li>We read your message</li><li>We write back</li></ul><p><a href="/docs/">Read the guide</a></p>';
const ending = (page) => ({
  id: 'thanks',
  title: 'Thanks, Ada',
  message: 'We will reply within two working days.',
  redirect_url: null,
  body_html: `${BODY}<script>window.__pwned = 1</script><img src="x" onerror="window.__pwned = 2"><a href="javascript:window.__pwned=3">bad</a>`,
  button: { label: 'See the features', url: '/features/' },
  page,
});

const FORM = 'form[data-lw-form="contact"], [data-form="contact"] form';
const IN_PLACE = '[data-lw-ending]:not([hidden]), .form-ending';
let checks = 0;
/** Requests that failed, by URL (the console only says "Failed to load resource"). */
const failed = new Set();
const ok = (what) => (checks++, console.log(`  ok  ${what}`));

async function open(context, problems) {
  // the sample set's placeholder media host does not exist: fail those requests at once instead of waiting for DNS
  await context.route(/^https:\/\/samples\.loomwork\.local\//, (r) => r.abort());
  const page = await context.newPage();
  page.on('console', (m) => {
    // the fixture serves media over http, which a production Content-Security-Policy (https images only) refuses:
    // an artefact of the fixture, not of the page
    if (m.text().includes(`${cms.url}/media/`) && /Content Security Policy/.test(m.text())) return;
    // the sample set's placeholder media host (the logo in the site settings, which the fixture does not rewrite)
    if (/^https:\/\/samples\.loomwork\.local\//.test(m.location()?.url ?? '')) return;
    if (m.type() === 'error' || (m.type() === 'warning' && /hydrat|mismatch/i.test(m.text()))) problems.push(`${m.type()}: ${m.text()}`);
  });
  page.on('pageerror', (e) => problems.push(`pageerror: ${e.message}`));
  page.on('requestfailed', (r) => failed.add(r.url()));
  return page;
}

/** Open the contact page, wait until the form's script has taken over (it reports a view), and fill it in. */
async function fill(page, { script = true } = {}) {
  const taken = script ? page.waitForRequest((r) => /\/api\/forms\/contact\/events/.test(r.url()), { timeout: 15_000 }).catch(() => null) : null;
  await page.goto(`${base}${site.form}`);
  await taken;
  const form = page.locator(FORM).first();
  await form.locator('[name="email"]').fill('ada@example.com');
  if (await form.locator('[name="name"]').count()) await form.locator('[name="name"]').fill('Ada Lovelace');
  const topic = form.locator('select[name="topic"]');
  if (await topic.count()) await topic.selectOption('question');
  else await form.locator('[name="topic"][value="question"]').check();
  await form.locator('[name="message"]').fill('Hello from a browser test.');
  return form;
}
const send = (form) => form.locator('button[type="submit"]').click();
/** Wait out a cross-document view transition (the starters fade between pages): elements move until it ends. */
async function settle(page) {
  for (let i = 0; i < 40; i++) {
    if (!(await page.evaluate(() => document.getAnimations().some((x) => String(x.animationName ?? '').startsWith('-ua-view-transition'))).catch(() => true))) return;
    await page.waitForTimeout(100);
  }
}

const panelState = (page) =>
  page.evaluate(() => {
    const main = document.querySelector('main');
    const panel = document.querySelector('[data-lw-result]');
    return {
      first: !!panel && main?.firstElementChild === panel,
      focused: document.activeElement === panel,
      role: panel?.getAttribute('role'),
      title: panel?.querySelector('h2')?.textContent,
      body: panel?.querySelector('[data-lw-ending-body]')?.innerHTML,
      // a link whose address was refused must not look like a link
      bareLink: [...(panel?.querySelectorAll('[data-lw-ending-body] a:not([href])') ?? [])].map((a) => getComputedStyle(a).textDecorationLine).join(),
      button: panel?.querySelector('[data-lw-ending-button]')?.getAttribute('href'),
      stored: sessionStorage.getItem('lw-form-result'),
      pwned: window.__pwned ?? null,
      panels: document.querySelectorAll('[data-lw-result]').length,
    };
  });

browser = await chromium.launch();
try {
  for (const [width, height] of [[1440, 900], [390, 844]]) {
    for (const colorScheme of ['light', 'dark']) {
      const name = `${SITE}-${width}-${colorScheme}`;
      console.log(`${name}: an ending that names a page`);
      const problems = [];
      const context = await browser.newContext({ viewport: { width, height }, colorScheme });
      const page = await open(context, problems);
      cms.setEnding('contact', ending({ path: site.to, title: site.toTitle }));

      await send(await fill(page));
      await page.waitForURL((u) => u.pathname.replace(/\/$/, '') === site.to.replace(/\/$/, ''), { timeout: 15_000 });
      const panel = page.locator('[data-lw-result]');
      await panel.waitFor({ state: 'visible', timeout: 15_000 });
      ok(`landed on ${site.to} with the panel visible`);
      const s = await panelState(page);
      assert.equal(s.first, true, 'the panel is the first element in <main>');
      assert.equal(s.focused, true, 'the panel has focus');
      assert.equal(s.role, 'status');
      assert.equal(s.title, 'Thanks, Ada');
      assert.equal(s.body, `${BODY}<a>bad</a>`, "the body is sanitized (the bad link loses its address)");
      assert.equal(s.bareLink, 'none', 'the link without an address is not underlined');
      assert.equal(s.button, '/features/');
      assert.equal(s.stored, null, 'sessionStorage no longer holds the entry');
      assert.equal(s.pwned, null, 'nothing hostile ran');
      ok('first in <main>, focused, role=status, title, sanitized body, button; storage empty');
      const box = await panel.boundingBox();
      assert.ok(box.x >= 0 && box.x + box.width <= width + 0.5, `the panel fits the ${width}px viewport (x ${box.x}, width ${box.width})`);
      assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), true, 'no horizontal scrolling');
      const dismiss = panel.locator('[data-lw-result-dismiss]');
      const d = await dismiss.boundingBox();
      assert.ok(d.height >= 44, `Dismiss is at least 44px high (${d.height})`);
      await settle(page);
      await page.evaluate(() => window.scrollTo(0, 0));
      await page.screenshot({ path: join(SHOTS, `${name}-panel.png`) });
      ok(`fits ${width}px, screenshot ${name}-panel.png`);

      if (site.spa) {
        // client-side navigation away and back: the framework still renders, and the panel does not come back
        const before = await page.evaluate(() => document.querySelector('main')?.textContent?.length ?? 0);
        const link = page.locator('header a[href="/"], header a[href$="/contact"], footer a[href$="/contact"]').first();
        const href = await link.getAttribute('href');
        await page.evaluate(() => (window.__sameDocument = true));
        await link.click();
        await page.waitForURL((u) => u.pathname.replace(/\/$/, '') === (href === '/' ? '' : href.replace(/\/$/, '')), { timeout: 15_000 });
        await page.waitForFunction((n) => (document.querySelector('main')?.textContent?.length ?? 0) !== n, before, { timeout: 15_000 });
        assert.equal(await page.evaluate(() => window.__sameDocument === true), true, 'the navigation was client-side');
        assert.equal(await page.locator('[data-lw-result]').count(), 0, 'the panel is not on the next page');
        await page.goBack();
        await page.waitForURL((u) => u.pathname.replace(/\/$/, '') === site.to.replace(/\/$/, ''), { timeout: 15_000 });
        // the page's own content is rendered again (the framework still owns <main>), without the panel
        const text = site.toText ?? new RegExp(site.toTitle, 'i');
        const there = await page.waitForFunction(([src, flags, n]) => new RegExp(src, flags).test(document.querySelector('main h1')?.textContent ?? '') || (document.querySelector('main')?.textContent?.length ?? 0) === n, [text.source, text.flags, before], { timeout: 15_000 }).then(() => true, () => false);
        assert.equal(there, true, 'the page content is rendered again');
        assert.equal(await page.locator('[data-lw-result]').count(), 0, 'the panel does not come back');
        ok(`client-side to ${href} and back: content updates, no panel`);
      } else {
        await dismiss.click();
        assert.equal(await page.locator('[data-lw-result]').count(), 0, 'Dismiss removes the panel');
        assert.equal(await page.evaluate(() => document.activeElement === document.querySelector('main')), true, 'focus goes to <main>');
        ok('Dismiss removes the panel and focus goes to <main>');
      }

      // again, then a reload: the page without the panel. (And Dismiss, where the first round did the navigation.)
      await send(await fill(page));
      await page.waitForURL((u) => u.pathname.replace(/\/$/, '') === site.to.replace(/\/$/, ''), { timeout: 15_000 });
      await page.locator('[data-lw-result]').waitFor({ state: 'visible', timeout: 15_000 });
      if (site.spa) {
        await page.locator('[data-lw-result-dismiss]').click();
        assert.equal(await page.locator('[data-lw-result]').count(), 0, 'Dismiss removes the panel');
        assert.equal(await page.evaluate(() => document.activeElement === document.querySelector('main')), true, 'focus goes to <main>');
        ok('Dismiss removes the panel and focus goes to <main>');
        await send(await fill(page));
        await page.waitForURL((u) => u.pathname.replace(/\/$/, '') === site.to.replace(/\/$/, ''), { timeout: 15_000 });
        await page.locator('[data-lw-result]').waitFor({ state: 'visible', timeout: 15_000 });
      }
      await page.reload();
      await page.locator('main h1').first().waitFor({ state: 'visible' });
      await page.waitForTimeout(500);
      assert.equal((await panelState(page)).panels, 0, 'after a reload the panel is gone');
      ok('after a reload the panel is gone');

      console.log(`${name}: a page path that may not be followed`);
      cms.setEnding('contact', ending({ path: '//evil.example', title: 'Evil' }));
      const outside = [];
      page.on('request', (r) => /evil\.example/.test(r.url()) && outside.push(r.url()));
      await send(await fill(page));
      const inPlace = page.locator(IN_PLACE).first();
      await inPlace.waitFor({ state: 'visible', timeout: 15_000 });
      await page.waitForTimeout(500);
      assert.equal(new URL(page.url()).pathname.replace(/\/$/, ''), site.form.replace(/\/$/, ''), 'the browser stays on the form page');
      assert.deepEqual(outside, [], 'nothing was requested from the other host');
      assert.match((await inPlace.textContent()) ?? '', /Thanks, Ada[\s\S]*We will reply to ada@example\.com/);
      assert.equal(await inPlace.locator('[data-lw-ending-continue]').count(), 0, 'no Continue link');
      assert.equal(await page.locator(FORM).first().isVisible(), false, 'the form is replaced by its ending');
      assert.equal(await page.evaluate(() => sessionStorage.getItem('lw-form-result')), null);
      assert.equal(await page.evaluate(() => window.__pwned ?? null), null);
      await settle(page);
      await inPlace.evaluate((el) => el.scrollIntoView({ block: 'center' }));
      await page.screenshot({ path: join(SHOTS, `${name}-in-place.png`) });
      ok('the ending is shown in place; the page is never left');
      await context.close();

      console.log(`${name}: without JavaScript`);
      cms.setEnding('contact', ending({ path: site.to, title: site.toTitle }));
      // (reduced motion: with scripts off, smooth scrolling and page transitions keep Playwright waiting for the
      // Send button to stand still; the scenarios with JavaScript run with motion as it is)
      const plain = await browser.newContext({ viewport: { width, height }, colorScheme, javaScriptEnabled: false, reducedMotion: 'reduce' });
      const noJs = await open(plain, problems);
      await send(await fill(noJs, { script: false }));
      const shown = noJs.locator(IN_PLACE).first();
      await shown.waitFor({ state: 'visible', timeout: 15_000 });
      assert.notEqual(new URL(noJs.url()).pathname.replace(/\/$/, ''), site.to.replace(/\/$/, ''), 'the browser is not sent to the page');
      assert.match((await shown.textContent()) ?? '', /Thanks, Ada[\s\S]*We will reply to ada@example\.com/);
      assert.equal(await noJs.locator(FORM).first().isVisible(), false, 'the form is replaced by its ending');
      const link = shown.locator('[data-lw-ending-continue]');
      assert.equal(await link.textContent(), `Continue to ${site.toTitle}`);
      assert.equal(await link.getAttribute('href'), site.to);
      assert.equal(await noJs.locator('[data-lw-result]').count(), 0);
      await settle(noJs);
      await shown.evaluate((el) => el.scrollIntoView({ block: 'center' }));
      await noJs.screenshot({ path: join(SHOTS, `${name}-no-js.png`) });
      ok(`in place at ${new URL(noJs.url()).pathname}, with "Continue to ${site.toTitle}"`);
      await plain.close();

      assert.deepEqual(problems, [], `console errors or hydration warnings in ${name}`);
      ok('no console errors, no hydration warnings');
    }
  }
  console.log(`\n${SITE}: ${checks} checks passed. Screenshots: ${SHOTS}`);
} catch (e) {
  console.error(`\n${SITE}: FAILED after ${checks} checks\n`, e, failed.size ? `\n--- failed requests ---\n${[...failed].join('\n')}` : '', serverLog ? `\n--- server log ---\n${serverLog.slice(-3000)}` : '');
  process.exitCode = 1;
} finally {
  await stop();
}
