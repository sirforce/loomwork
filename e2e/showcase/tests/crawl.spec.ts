/**
 * 1. Crawler: from each site's home page, breadth-first through every same-origin link (capped), checking each
 * page (status, errors, failed requests, one h1, title, canonical and Open Graph tags, images), HEAD-checking
 * downloads and media, and checking the shape of external links without fetching them.
 */
import { test, expect } from '../lib/fixtures';
import type { APIRequestContext, Page } from '@playwright/test';
import { check, skip } from '../lib/record';
import { monitor, fmt } from '../lib/monitor';
import { SITES, isLocalUrl, isStackUrl, type Site } from '../lib/sites';

const CAP = Number(process.env.E2E_CRAWL_CAP ?? 250);
const DOWNLOAD = /\.(pdf|zip|ics|xml|rss|txt|json|csv|mp3|m4a|aac|ogg|opus|mp4|webm|mov|jpe?g|png|webp|gif|svg|avif|ico|woff2?)$/i;

interface PageInfo {
  links: string[];
  h1: string[];
  title: string;
  canonical: string | null;
  ogTitle: string | null;
  ogDescription: string | null;
  ogImage: string | null;
  lang: string | null;
  images: { src: string; complete: boolean; naturalWidth: number; lazy: boolean }[];
  media: string[];
  demoBar: boolean;
}

function normalise(href: string, base: string): string | null {
  try {
    const u = new URL(href, base);
    if (!/^https?:$/.test(u.protocol)) return null;
    u.hash = '';
    if (u.pathname.length > 1 && u.pathname.endsWith('/')) u.pathname = u.pathname.slice(0, -1);
    u.searchParams.sort();
    return u.href;
  } catch {
    return null;
  }
}

async function scrollThrough(page: Page) {
  await page
    .evaluate(async () => {
      const step = Math.max(400, Math.floor(window.innerHeight * 0.9));
      const max = Math.min(document.documentElement.scrollHeight, 40_000);
      for (let y = 0; y < max; y += step) {
        window.scrollTo(0, y);
        await new Promise((r) => setTimeout(r, 40));
      }
      window.scrollTo(0, document.documentElement.scrollHeight);
      await new Promise((r) => setTimeout(r, 150));
    })
    .catch(() => {});
}

async function head(request: APIRequestContext, url: string): Promise<{ status: number; type: string; headStatus?: number }> {
  try {
    const h = await request.head(url, { timeout: 20_000, maxRedirects: 5 });
    if (h.status() < 400) return { status: h.status(), type: h.headers()['content-type'] ?? '' };
    // Some endpoints don't answer HEAD: GET decides, and the mismatch is noted
    const g = await request.get(url, { timeout: 30_000, maxRedirects: 5 });
    return { status: g.status(), type: g.headers()['content-type'] ?? '', headStatus: g.status() < 400 ? h.status() : undefined };
  } catch (e) {
    return { status: 0, type: (e as Error).message.split('\n')[0]! };
  }
}

/** External links are only checked by shape: https (or mailto/tel), a real host, no template leftovers. */
function externalShape(href: string): string | null {
  if (/\s/.test(href.trim()) || /undefined|null|\[object|\{\{|%7B%7B/i.test(href)) return 'template leftover or whitespace in URL';
  let u: URL;
  try {
    u = new URL(href);
  } catch {
    return 'not a valid URL';
  }
  // A share link's "mailto:?subject=…&body=…" has no recipient on purpose: the visitor chooses one
  if (u.protocol === 'mailto:' && !u.pathname && /[?&](subject|body)=/.test(u.search)) return null;
  if (u.protocol === 'mailto:') return /^[^@\s]+@[^@\s]+\.[a-z]{2,}$/i.test(decodeURIComponent(u.pathname)) ? null : 'malformed mailto';
  if (u.protocol === 'tel:') return /^[+\d][\d\s().-]{4,}$/.test(decodeURIComponent(u.pathname)) ? null : 'malformed tel';
  if (u.protocol !== 'https:') return `not https (${u.protocol})`;
  if (!u.hostname.includes('.')) return 'host has no domain';
  return null;
}

for (const site of SITES) {
  test(`crawl ${site.id}`, async ({ page, request }) => {
    await crawl(site, page, request);
  });
}

async function crawl(site: Site, page: Page, request: APIRequestContext) {
  const origin = new URL(site.base).origin;
  const mon = monitor(page);
  const home = normalise(site.base + '/', site.base)!;
  const queue: string[] = [home];
  const seen = new Set<string>([home]);
  const foundOn = new Map<string, string>();
  const external = new Map<string, string>();
  const headed = new Map<string, { status: number; type: string; headStatus?: number }>();
  let visited = 0;
  let failures = 0;
  const C = (category: 'crawl' | 'demo-marking' | 'a11y', name: string, ok: boolean, evidence: string | undefined, url: string) => {
    if (!ok) failures++;
    check(category, site.id, name, ok, evidence, url, { soft: false });
  };

  const headOnce = async (url: string) => {
    if (!headed.has(url)) {
      const r = await head(request, url);
      headed.set(url, r);
      if (r.headStatus) C('crawl', 'HEAD answers like GET', false, `HEAD ${r.headStatus}, GET ${r.status}`, url);
    }
    return headed.get(url)!;
  };

  while (queue.length && visited < CAP) {
    const url = queue.shift()!;
    if (DOWNLOAD.test(new URL(url).pathname)) {
      const r = await headOnce(url);
      C('crawl', 'download responds < 400', r.status > 0 && r.status < 400, `HEAD ${r.status} ${r.type} (linked from ${foundOn.get(url)})`, url);
      continue;
    }
    visited++;
    mon.take();
    let status = 0;
    let finalUrl = url;
    try {
      const res = await page.goto(url, { waitUntil: 'load', timeout: 45_000 });
      status = res?.status() ?? 0;
      finalUrl = page.url();
    } catch (e) {
      C('crawl', 'page loads', false, `${(e as Error).message.split('\n')[0]} (linked from ${foundOn.get(url) ?? 'start'})`, url);
      continue;
    }
    C('crawl', 'status < 400', status > 0 && status < 400, `status ${status} (linked from ${foundOn.get(url) ?? 'start'})`, url);
    if (status >= 400) continue;
    if (new URL(finalUrl).origin !== origin) {
      C('crawl', 'stays on the site', false, `redirected to ${finalUrl}`, url);
      continue;
    }
    await page.waitForLoadState('networkidle', { timeout: 3_000 }).catch(() => {});
    await scrollThrough(page);
    await page.waitForLoadState('networkidle', { timeout: 2_000 }).catch(() => {});

    const info: PageInfo = await page.evaluate(() => {
      const attr = (sel: string, a: string) => document.querySelector(sel)?.getAttribute(a) ?? null;
      const media = new Set<string>();
      for (const el of document.querySelectorAll('video[src], audio[src], source[src], video[poster], track[src]')) {
        for (const a of ['src', 'poster']) {
          const v = el.getAttribute(a);
          if (v) media.add(new URL(v, location.href).href);
        }
      }
      return {
        links: [...document.querySelectorAll('a[href]')].map((a) => (a as HTMLAnchorElement).href),
        h1: [...document.querySelectorAll('h1')].map((h) => (h.textContent ?? '').trim()),
        title: document.title.trim(),
        canonical: attr('link[rel="canonical"]', 'href'),
        ogTitle: attr('meta[property="og:title"]', 'content'),
        ogDescription: attr('meta[property="og:description"]', 'content'),
        ogImage: attr('meta[property="og:image"]', 'content'),
        lang: document.documentElement.getAttribute('lang'),
        images: [...document.images]
          .filter((i) => (i.currentSrc || i.src) && !(i.currentSrc || i.src).startsWith('data:'))
          .map((i) => ({ src: i.currentSrc || i.src, complete: i.complete, naturalWidth: i.naturalWidth, lazy: i.loading === 'lazy' })),
        media: [...media],
        demoBar: !!document.querySelector('.demo-bar'),
      };
    });

    const problems = mon.take();
    const errs = problems.filter((p) => p.kind === 'console' || p.kind === 'pageerror');
    const failed = problems.filter((p) => p.kind === 'requestfailed' || p.kind === 'http');
    C('crawl', 'no console or page errors', errs.length === 0, errs.map(fmt).join(' | '), url);
    C('crawl', 'no failed local requests', failed.length === 0, failed.map(fmt).join(' | '), url);
    C('crawl', 'exactly one <h1>', info.h1.length === 1, `${info.h1.length} h1: ${JSON.stringify(info.h1).slice(0, 200)}`, url);
    C('crawl', '<title> present', info.title.length > 0, 'empty title', url);
    C('crawl', 'canonical link present', !!info.canonical, 'no <link rel="canonical">', url);
    C('crawl', 'og:title present', !!info.ogTitle, 'no og:title', url);
    C('crawl', 'og:description present', !!info.ogDescription, 'no og:description', url);
    C('a11y', 'html lang attribute', !!info.lang, 'no lang on <html>', url);
    if (site.demo) {
      C('demo-marking', 'title ends with "(Loomwork demo)"', /\(Loomwork demo\)$/.test(info.title), `title: ${info.title}`, url);
      C('demo-marking', 'demo bar on the page', info.demoBar, 'no .demo-bar', url);
    } else {
      C('demo-marking', 'no demo bar on www', !info.demoBar, '.demo-bar present', url);
    }

    // Images: decoded with a width, or (not loaded yet) answering a HEAD
    const broken: string[] = [];
    for (const img of info.images) {
      if (img.complete && img.naturalWidth > 0) continue;
      if (img.complete && img.naturalWidth === 0) {
        broken.push(`${img.src} (naturalWidth 0)`);
        continue;
      }
      const r = await headOnce(img.src);
      if (!(r.status > 0 && r.status < 400)) broken.push(`${img.src} (not loaded; HEAD ${r.status})`);
    }
    C('crawl', 'images load (naturalWidth > 0)', broken.length === 0, broken.join(' | '), url);

    const badMedia: string[] = [];
    for (const m of info.media) {
      if (!isLocalUrl(m) && !m.startsWith(origin)) continue;
      const r = await headOnce(m);
      if (!(r.status > 0 && r.status < 400)) badMedia.push(`${m} → ${r.status}`);
    }
    if (info.media.length) C('crawl', 'media sources exist (HEAD)', badMedia.length === 0, badMedia.join(' | '), url);

    for (const href of info.links) {
      if (/^(javascript:|data:|blob:)/i.test(href)) continue;
      let u: URL;
      try {
        u = new URL(href);
      } catch {
        external.set(href, url);
        continue;
      }
      if (u.origin === origin) {
        const n = normalise(href, url);
        if (n && !seen.has(n)) {
          seen.add(n);
          foundOn.set(n, url);
          queue.push(n);
        }
      } else if (isLocalUrl(href) && !isStackUrl(href)) {
        // localhost on a port outside the stack: an example in the docs ("open http://localhost:4100")
        if (!external.has(href)) {
          external.set(href, url);
          skip('crawl', site.id, 'localhost link outside the stack (docs example, not fetched)', `on ${url}`, href);
        }
      } else if (isLocalUrl(href)) {
        // Another origin of the stack (media on Azurite, the API, another demo): must answer
        if (!headed.has(href)) {
          const r = await headOnce(href);
          C('crawl', 'local cross-origin link responds < 400', r.status > 0 && r.status < 400, `HEAD ${r.status} ${r.type} (linked from ${url})`, href);
        }
      } else if (!external.has(href)) external.set(href, url);
    }
  }

  // Links left over when the cap was reached: still check that they answer
  const leftovers = queue.filter((u) => !DOWNLOAD.test(new URL(u).pathname));
  for (const u of leftovers) {
    const r = await headOnce(u);
    C('crawl', 'unvisited link (over the cap) responds < 400', r.status > 0 && r.status < 400, `HEAD ${r.status} (linked from ${foundOn.get(u)})`, u);
  }
  for (const u of queue.filter((u) => DOWNLOAD.test(new URL(u).pathname))) {
    const r = await headOnce(u);
    C('crawl', 'download responds < 400', r.status > 0 && r.status < 400, `HEAD ${r.status} ${r.type} (linked from ${foundOn.get(u)})`, u);
  }

  for (const [href, from] of external) {
    if (isLocalUrl(href)) continue;
    const problem = externalShape(href);
    C('crawl', 'external link well-formed (not fetched)', !problem, `${problem} (on ${from})`, href);
  }
  if (leftovers.length) skip('crawl', site.id, `crawl cap ${CAP} reached`, `${leftovers.length} pages HEAD-checked only`);
  check('crawl', site.id, 'crawl visited pages', visited > 0, `visited ${visited}`, site.base, { soft: false });
  test.info().annotations.push({ type: 'crawl', description: `${site.id}: ${visited} pages, ${external.size} external links, ${failures} failed checks` });
  expect(failures, `${site.id}: ${failures} failed crawl checks (see results/<run>/checks.ndjson)`).toBe(0);
}
