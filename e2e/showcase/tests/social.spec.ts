/**
 * Social links and sharing (spec 062): the footer's social links on every demo (accessible names, rel="me", 44 px
 * targets) and none on www; a share bar on a post in every demo that shares the canonical URL; the complete Open
 * Graph / X card set on a post, a product (og:type product with its price) and a collection item (Wayfarer's
 * destinations, which also carry a share bar).
 */
import { test } from '../lib/fixtures';
import type { Page } from '@playwright/test';
import { check } from '../lib/record';
import { DEMOS, site, type Site } from '../lib/sites';

const C = (siteId: string, name: string, ok: boolean, ev?: string, url?: string) => check('social', siteId, name, ok, ev, url);

/** Where each demo's posts live (pack.json posts.url_pattern). */
const POSTS: Record<string, string> = {
  coffee: '/journal', travel: '/stories', restaurant: '/news', saas: '/blog', agency: '/journal', dj: '/journal', launch: '/journal',
};

/** The first link on a listing page that goes one level below it (a post, a product, a destination). */
async function firstChild(page: Page, s: Site, listing: string): Promise<string | null> {
  await page.goto(`${s.base}${listing}`);
  const hrefs = await page.locator('main a[href]').evaluateAll((as) => as.map((a) => (a as HTMLAnchorElement).href));
  const prefix = `${new URL(page.url()).origin}${listing}/`;
  return hrefs.find((h) => h.startsWith(prefix) && h.length > prefix.length && !/^\/(page|category|tag|author)\/|^\/(cart|checkout|thanks|order)(\/|$)/.test(h.slice(prefix.length - 1)) && !h.includes('#')) ?? null;
}

/** The page's meta tags as `key -> [contents]`. */
async function metaTags(page: Page): Promise<Record<string, string[]>> {
  return page.evaluate(() => {
    const out: Record<string, string[]> = {};
    for (const m of document.querySelectorAll('meta[property], meta[name]')) {
      const key = m.getAttribute('property') ?? m.getAttribute('name')!;
      (out[key] ??= []).push(m.getAttribute('content') ?? '');
    }
    return out;
  });
}

const canonicalOf = (page: Page) => page.locator('link[rel="canonical"]').first().getAttribute('href');

function missing(tags: Record<string, string[]>, keys: string[]): string[] {
  return keys.filter((k) => !tags[k]?.some((v) => v.trim()));
}

const BASE_TAGS = ['description', 'og:title', 'og:description', 'og:url', 'og:type', 'og:image', 'og:site_name', 'og:locale', 'twitter:card', 'twitter:title', 'twitter:description', 'twitter:image'];

test.describe('social', () => {
  for (const s of DEMOS) {
    test(`${s.name}: footer social links`, async ({ page }) => {
      const url = `${s.base}/`;
      await page.goto(url);
      const nav = page.locator('footer nav[aria-label="Social media"]');
      C(s.id, 'footer has a "Social media" nav', (await nav.count()) === 1, undefined, url);
      const links = nav.getByRole('link');
      const n = await links.count();
      C(s.id, 'footer lists the site profiles', n >= 3, `${n} links`, url);
      const problems: string[] = [];
      for (let i = 0; i < n; i++) {
        const a = links.nth(i);
        const name = (await a.textContent())?.trim() ?? '';
        const rel = (await a.getAttribute('rel')) ?? '';
        const href = (await a.getAttribute('href')) ?? '';
        const box = await a.boundingBox();
        if (!name) problems.push(`${href}: no accessible name`);
        if (!href.startsWith('mailto:') && !/\bme\b/.test(rel)) problems.push(`${href}: rel="${rel}" lacks me`);
        if (!box || box.height < 44) problems.push(`${href}: ${box?.height}px tall`);
        if (!/^(https:\/\/[a-z]+\.example\/|mailto:[^@]+@[a-z.-]+\.example$)/.test(href)) problems.push(`${href}: not a reserved placeholder`);
      }
      C(s.id, 'profile links are named, rel="me", 44px and fictional', problems.length === 0, problems.join('; '), url);
      const svgHidden = await nav.locator('svg').evaluateAll((svgs) => svgs.every((x) => x.getAttribute('aria-hidden') === 'true'));
      C(s.id, 'icons are decorative', svgHidden, undefined, url);
    });

    test(`${s.name}: a post has a share bar for its canonical URL and complete Open Graph tags`, async ({ page }) => {
      const post = await firstChild(page, s, POSTS[s.id] ?? '/blog');
      C(s.id, 'found a post', !!post, POSTS[s.id]);
      if (!post) return;
      await page.goto(post);
      const canonical = await canonicalOf(page);
      const bar = page.locator('section.lw-share');
      C(s.id, 'post has a share bar', (await bar.count()) === 1, undefined, post);
      const hrefs = await bar.locator('a[data-lw-share-network]').evaluateAll((as) => as.map((a) => (a as HTMLAnchorElement).getAttribute('href') ?? ''));
      C(s.id, 'share links for at least four networks', hrefs.length >= 4, hrefs.join(' '), post);
      const enc = canonical ? encodeURIComponent(canonical) : '\u0000';
      C(s.id, 'every share link carries the canonical URL', !!canonical && hrefs.every((h) => h.includes(enc)), `canonical ${canonical}`, post);
      C(s.id, 'share bar data-url is the canonical URL', (await bar.getAttribute('data-url')) === canonical, undefined, post);
      const named = await bar.locator('a[data-lw-share-network]').evaluateAll((as) => as.every((a) => /^Share (on|by) /.test(a.getAttribute('aria-label') ?? '')));
      C(s.id, 'share links have accessible names', named, undefined, post);
      const foreign = await page.locator('script[src]').evaluateAll((ss) => ss.map((x) => (x as HTMLScriptElement).src).filter((src) => /x\.com|twitter|facebook|linkedin|bsky|threads|reddit|whatsapp|wa\.me/.test(src)));
      C(s.id, 'no scripts from social networks', foreign.length === 0, foreign.join(' '), post);
      const copy = bar.getByRole('button', { name: 'Copy link' });
      C(s.id, '"Copy link" shown once the script runs', await copy.isVisible(), undefined, post);

      const tags = await metaTags(page);
      const lack = missing(tags, [...BASE_TAGS, 'article:published_time']);
      C(s.id, 'post has the full Open Graph and X card set', lack.length === 0, lack.join(', '), post);
      C(s.id, 'og:type is article', tags['og:type']?.[0] === 'article', tags['og:type']?.join(), post);
      C(s.id, 'og:url is the canonical URL', tags['og:url']?.[0] === canonical, `${tags['og:url']?.[0]} vs ${canonical}`, post);
      C(s.id, 'large card with an image', tags['twitter:card']?.[0] === 'summary_large_image', tags['twitter:card']?.join(), post);
    });
  }

  test('Ember & Oak: a product has og:type product with its price', async ({ page }) => {
    const s = site('coffee');
    const product = await firstChild(page, s, '/shop');
    C(s.id, 'found a product', !!product, '/shop');
    if (!product) return;
    await page.goto(product);
    const tags = await metaTags(page);
    const lack = missing(tags, [...BASE_TAGS, 'product:price:amount', 'product:price:currency']);
    C(s.id, 'product has the full tag set with its price', lack.length === 0, lack.join(', '), product);
    C(s.id, 'og:type is product', tags['og:type']?.[0] === 'product', tags['og:type']?.join(), product);
    C(s.id, 'price is a decimal amount', /^\d+(\.\d{2})?$/.test(tags['product:price:amount']?.[0] ?? ''), tags['product:price:amount']?.join(), product);
    C(s.id, 'products have a share bar (enabled_on products)', (await page.locator('section.lw-share').count()) === 1, undefined, product);
  });

  test('Wayfarer Journal: a destination has its own image, alt text and a share bar', async ({ page }) => {
    const s = site('travel');
    const item = await firstChild(page, s, '/destinations');
    C(s.id, 'found a destination', !!item, '/destinations');
    if (!item) return;
    await page.goto(item);
    const tags = await metaTags(page);
    const lack = missing(tags, [...BASE_TAGS, 'og:image:alt', 'twitter:image:alt']);
    C(s.id, 'destination has the full tag set with image alt', lack.length === 0, lack.join(', '), item);
    C(s.id, 'og:url is the canonical URL', tags['og:url']?.[0] === (await canonicalOf(page)), tags['og:url']?.join(), item);
    C(s.id, 'destination image is its own, not the site default', !!tags['og:image']?.[0] && !/og-default|default-og/.test(tags['og:image'][0]), tags['og:image']?.join(), item);
    C(s.id, 'destination has a share bar (enabled_on items)', (await page.locator('section.lw-share').count()) === 1, undefined, item);
  });

  test('www: no social links until the owner adds them', async ({ page }) => {
    const s = site('www');
    await page.goto(`${s.base}/`);
    C(s.id, 'no social nav in the footer', (await page.locator('footer nav[aria-label="Social media"]').count()) === 0, undefined, `${s.base}/`);
  });

  test('without JavaScript the share links work and copy / native share stay hidden', async ({ browser }) => {
    const s = site('dj');
    const ctx = await browser.newContext({ javaScriptEnabled: false });
    const page = await ctx.newPage();
    const post = await firstChild(page, s, POSTS.dj!);
    if (post) {
      await page.goto(post);
      const bar = page.locator('section.lw-share');
      C(s.id, 'no-JS: share links present', (await bar.locator('a[data-lw-share-network]').count()) >= 4, undefined, post);
      C(s.id, 'no-JS: copy and native share hidden', (await bar.locator('button:visible').count()) === 0, undefined, post);
    } else C(s.id, 'no-JS: found a post', false);
    await ctx.close();
  });
});
