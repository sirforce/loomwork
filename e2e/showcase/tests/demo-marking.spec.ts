/**
 * 2. Demo marking (spec 052, revised 17 Dec 2026): the compact demo bar, the fixed SAMPLE SITE badge, title
 * suffix, inline "Fictitious" notices on listings and the demo footer with its interlinks. www must not look
 * like a demo.
 */
import { test, expect } from '../lib/fixtures';
import type { Page } from '@playwright/test';
import { check, attempt } from '../lib/record';
import { DEMOS, SITES, site as siteById, type Site } from '../lib/sites';

/** A demo's public host and the host of its URL under test (localhost or a preview tunnel). */
const hostsOf = (d: { host: string; base: string }) => [d.host, new URL(d.base).host];

const BAR = /^DEMO\s*·\s*(.+?) is a fictional business\. Nothing here is real or for sale\.(\s*·\s*Built with Loomwork\s*→)?$/;
const norm = (s: string) => s.replace(/\s+/g, ' ').trim();
const host = (href: string | null) => {
  try {
    return new URL(href ?? '').host;
  } catch {
    return '';
  }
};

async function demoBar(page: Page, s: Site, url: string) {
  const C = (name: string, ok: boolean, ev?: string) => check('demo-marking', s.id, name, ok, ev, url);
  const bar = page.locator('.demo-bar').first();
  if (!C('demo bar present (.demo-bar)', (await bar.count()) > 0, 'no .demo-bar element')) return;
  const text = norm(await bar.innerText());
  const m = BAR.exec(text);
  C('demo bar wording "DEMO · <name> is a fictional business. Nothing here is real or for sale."', !!m, `text: ${text}`);
  C(`demo bar names the business (${s.name})`, !!m && m[1]!.includes(s.name), `name in bar: ${m?.[1]}`);
  const note = await page.evaluate(() => {
    const b = document.querySelector('.demo-bar')!;
    return b.getAttribute('role') === 'note' || !!b.querySelector('[role="note"]') || !!b.closest('[role="note"]');
  });
  C('demo bar has role="note"', note, 'no role=note on the bar or inside it');
  const links = await bar.locator('a').evaluateAll((as) => as.map((a) => a.getAttribute('href')));
  C('demo bar links to loomwork.link', links.some((h) => /^https:\/\/(www\.)?loomwork\.link\/?$/.test(h ?? '')), `links: ${links.join(', ')}`);
  const box = await bar.boundingBox();
  C('demo bar is at the top of the page', !!box && box.y <= 2, `y=${box?.y}`);
  C('demo bar is compact (≤ 48 px high on desktop)', !!box && box.height <= 48, `height=${box?.height}`);
  const colours = await page.evaluate(() => {
    const els = [document.querySelector('.demo-bar')!, ...document.querySelectorAll('.demo-bar *')];
    return els.map((e) => getComputedStyle(e).backgroundColor);
  });
  C('demo bar uses signal yellow #FFD60A', colours.includes('rgb(255, 214, 10)'), `backgrounds: ${[...new Set(colours)].join(', ')}`);
  const dismiss = await bar.locator('button').count();
  C('demo bar is not dismissible (no button)', dismiss === 0, `${dismiss} buttons in the bar`);
}

async function badge(page: Page, s: Site, url: string) {
  const C = (name: string, ok: boolean, ev?: string) => check('demo-marking', s.id, name, ok, ev, url);
  const b = page.locator('.sample-badge').first();
  if (!C('SAMPLE SITE badge present', (await b.count()) > 0, 'no .sample-badge')) return;
  C('badge text is "SAMPLE SITE"', norm(await b.innerText()) === 'SAMPLE SITE', `text: ${await b.innerText()}`);
  await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight / 2));
  await page.waitForTimeout(400);
  const vp = page.viewportSize()!;
  const box = await b.boundingBox();
  const visible = await b.isVisible();
  C('badge visible after scrolling', visible && !!box && box.y >= 0 && box.y + box.height <= vp.height, `visible=${visible} box=${JSON.stringify(box)}`);
  C('badge is in the bottom-left corner', !!box && box.x < vp.width / 3 && box.y > vp.height / 2, `box=${JSON.stringify(box)}`);
  const pos = await b.evaluate((el) => {
    let e: Element | null = el;
    while (e) {
      if (getComputedStyle(e).position === 'fixed') return 'fixed';
      e = e.parentElement;
    }
    return getComputedStyle(el).position;
  });
  C('badge is position: fixed', pos === 'fixed', `position=${pos}`);
  const href = await b.getAttribute('href');
  C('badge links to loomwork.link', /^https:\/\/(www\.)?loomwork\.link/.test(href ?? ''), `href=${href}`);
  const order = await page.evaluate(() => {
    const badge = document.querySelector('.sample-badge')!;
    const main = document.querySelector('main');
    if (!main) return 'no main';
    if ((badge as HTMLElement).tabIndex < 0) return 'ok';
    return main.compareDocumentPosition(badge) & Node.DOCUMENT_POSITION_FOLLOWING ? 'ok' : 'badge comes before <main> in focus order';
  });
  C('badge is not focusable before the main content', order === 'ok', order);
  await page.emulateMedia({ media: 'print' });
  const inPrint = await b.isVisible();
  await page.emulateMedia({ media: 'screen' });
  C('badge hidden in print', !inPrint, 'visible with print media');
}

async function footer(page: Page, s: Site, url: string) {
  const C = (name: string, ok: boolean, ev?: string) => check('demo-marking', s.id, name, ok, ev, url);
  // the site's footer, and on demos the Loomwork panel after it, which carries the Loomwork links
  const links = await page.evaluate(() => {
    const scopes = [[...document.querySelectorAll('footer')].pop(), document.querySelector('[data-lw-demo-panel]')];
    return scopes
      .flatMap((el) => (el ? [...el.querySelectorAll('a')] : []))
      .map((a) => ({ text: (a.textContent ?? '').replace(/\s+/g, ' ').trim(), href: a.getAttribute('href') ?? '' }));
  });
  const has = (text: RegExp, href: RegExp) => links.some((l) => text.test(l.text) && href.test(l.href));
  const dump = links.map((l) => `${l.text} → ${l.href}`).join(' | ').slice(0, 900);
  // Demos link to www; www itself links to its page about how it runs on Loomwork
  C('footer: "Built with Loomwork" → www.loomwork.link', s.id === 'www'
    ? has(/^Built with Loomwork$/, /^\/built-with-loomwork\/?$/)
    : has(/^(Built with Loomwork|Explore Loomwork\s*→?)$/, /^https:\/\/www\.loomwork\.link\/?$/), dump);
  C('footer: "Source code (AGPL-3.0)" → GitHub repo', has(/^Source code \(AGPL-3\.0\)$/, /^https:\/\/github\.com\/[^/]+\/loomwork\/?$/), dump);
  C('footer: "Made by Brent Ferree" → brentferree.com/loomwork', has(/^Made by Brent Ferree$/, /^https:\/\/brentferree\.com\/loomwork\/?$/), dump);
  C('footer: Contact link', has(/^Contact/, /^\/contact\/?$/), dump);
  C('footer: Privacy link', has(/^Privacy$/, /^\/privacy\/?$/), dump);
  if (!s.demo) return;
  C('footer: demo gallery link (www.loomwork.link/demos/)', links.some((l) => /^https:\/\/www\.loomwork\.link\/demos\/?$/.test(l.href)), dump);
  const more = await page.evaluate(() => {
    const navs = [...document.querySelectorAll('footer nav, footer section, footer div, [data-lw-demo-panel] nav')];
    const nav = navs.find((n) => /More demos/i.test(n.querySelector('h2,h3,p,strong,span')?.textContent ?? '') || /More (Loomwork )?demos/i.test(n.getAttribute('aria-label') ?? ''));
    return nav ? [...nav.querySelectorAll('a')].map((a) => a.getAttribute('href') ?? '') : null;
  });
  if (!C('footer: "More demos" list present', !!more && more.length > 0, 'no nav labelled "More demos"')) return;
  // Links go to the public hosts, or to the stack's own URLs when the showcase points them there (local or preview)
  const hosts = more!.map(host).filter((h) => DEMOS.some((d) => hostsOf(d).includes(h)));
  C('"More demos" excludes the current site', !hosts.some((h) => hostsOf(s).includes(h)), `lists ${hosts.join(', ')} (this site is ${s.host})`);
  const others = DEMOS.filter((d) => d.id !== s.id);
  const missing = others.filter((d) => !hostsOf(d).some((h) => hosts.includes(h))).map((d) => d.host);
  C('"More demos" lists every other demo', missing.length === 0, `missing: ${missing.join(', ')}`);
}

for (const s of DEMOS) {
  test.describe(`demo marking ${s.id}`, () => {
    for (const path of ['/', '/contact']) {
      test(`${s.id} ${path}`, async ({ page }) => {
        const url = s.base + path;
        const res = await page.goto(url);
        expect(res?.status()).toBeLessThan(400);
        const title = await page.title();
        check('demo-marking', s.id, 'title ends with "(Loomwork demo)"', /\(Loomwork demo\)$/.test(title), `title: ${title}`, url);
        await demoBar(page, s, url);
        await badge(page, s, url);
        await footer(page, s, url);
        if (path === '/contact') {
          const t = await page.locator('main').innerText();
          check('demo-marking', s.id, 'contact page says messages go to the Loomwork team', /Loomwork team/i.test(t), 'no "Loomwork team" text in <main>', url);
        }
      });
    }

    test(`${s.id} small phone: demo bar at most two lines`, async ({ browser }) => {
      const ctx = await browser.newContext({ viewport: { width: 360, height: 740 }, isMobile: true, hasTouch: true });
      const page = await ctx.newPage();
      await page.goto(s.base + '/');
      await attempt('demo-marking', s.id, 'demo bar text wraps to at most 2 lines at 360 px wide', async () => {
        const r = await page.evaluate(() => {
          const bar = document.querySelector('.demo-bar');
          if (!bar) return null;
          const range = document.createRange();
          range.selectNodeContents(bar);
          const tops: number[] = [];
          for (const rect of range.getClientRects()) {
            if (rect.width < 1 || rect.height < 1) continue;
            if (!tops.some((t) => Math.abs(t - rect.top) < rect.height / 2)) tops.push(rect.top);
          }
          return { lines: tops.length, height: bar.getBoundingClientRect().height };
        });
        if (!r) throw new Error('no demo bar');
        if (r.lines > 2) throw new Error(`${r.lines} lines of text, bar ${Math.round(r.height)} px high`);
      }, s.base + '/');
      await ctx.close();
    });

    test(`${s.id} listings carry the "Fictitious" note`, async ({ page }) => {
      if (!s.listings.length) {
        check('demo-marking', s.id, 'listing pages known', true);
        test.info().annotations.push({ type: 'note', description: `${s.id}: no listing pages (no shop, menu, pricing or bookings)` });
        return;
      }
      for (const path of s.listings) {
        const url = s.base + path;
        const res = await page.goto(url);
        const status = res?.status() ?? 0;
        const n = status < 400 ? await page.getByText('Fictitious, for demonstration only').count() : 0;
        check('demo-marking', s.id, `"Fictitious, for demonstration only" on ${path}`, n > 0, `status ${status}, ${n} notes`, url);
      }
    });
  });
}

test('www is not marked as a demo', async ({ page }) => {
  const s = siteById('www');
  for (const path of ['/', '/contact/']) {
    const url = s.base + path;
    await page.goto(url);
    check('demo-marking', 'www', 'no demo bar', (await page.locator('.demo-bar, .demo-banner').count()) === 0, 'demo bar found', url);
    check('demo-marking', 'www', 'no SAMPLE SITE badge', (await page.locator('.sample-badge').count()) === 0, 'badge found', url);
    const title = await page.title();
    check('demo-marking', 'www', 'title has no "(Loomwork demo)"', !/Loomwork demo/.test(title), `title: ${title}`, url);
    check('demo-marking', 'www', 'no "fictional business" text', !/is a fictional business/.test(await page.locator('body').innerText()), 'found', url);
    await footer(page, s, url);
  }
  // The demo gallery lists all seven demos
  const url = s.base + '/demos/';
  await page.goto(url);
  const hrefs = await page.locator('main a').evaluateAll((as) => as.map((a) => a.getAttribute('href') ?? ''));
  const hosts = new Set(hrefs.map(host));
  const missing = DEMOS.filter((d) => !hostsOf(d).some((h) => hosts.has(h))).map((d) => d.host);
  check('demo-marking', 'www', 'demo gallery links all seven demos', missing.length === 0, `missing: ${missing.join(', ')}`, url);
});

void SITES;
