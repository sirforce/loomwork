/**
 * Social links and sharing (spec 062) in the Nuxt site: the site's profiles in the footer (outside the Loomwork
 * demo panel), the share bar after the article body with the canonical URL (never the request's host) on the page
 * kinds `site.sharing.enabled_on` names, /lw-share.js only on those pages, and the Open Graph tags the API resolves
 * (article:section / article:tag on posts, product:price:* on products) in the head.
 */
import { createSSRApp, h } from 'vue';
import { renderToString } from 'vue/server-renderer';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import ContentView from '../app/components/ContentView.vue';
import SiteFooter from '../app/components/SiteFooter.vue';
import { shareHeadInput } from '../app/composables/useShare';
import { useLoomworkHead } from '../app/composables/useLoomworkHead';
import { applySiteChrome } from '../shared/loomwork/demo';
import { createLoader } from '../shared/loomwork/loader';
import { SHARE_SCRIPT, SHARE_SCRIPT_PATH } from '../shared/loomwork/social';
import type { Chrome, View } from '../shared/loomwork/types';
import { API, TOKEN, fakeApi, loadPack } from './fixtures/samples';

const headers: Record<string, string> = {};
vi.stubGlobal('defineEventHandler', (h: unknown) => h);
vi.stubGlobal('setResponseHeader', (_e: unknown, k: string, v: string) => (headers[k] = v));
const { default: scriptRoute } = await import('../server/routes/lw-share.js');

const SITE_URL = 'https://www.harbor.example';
const SOCIAL = [
  { network: 'instagram', url: 'https://instagram.example/harbortable', handle: '@harbortable' },
  { network: 'bluesky', url: 'https://bsky.example/profile/harbortable', label: 'Bluesky' },
  { network: 'email', url: 'mailto:hello@harbor.example' },
];

async function render(component: any, props: Record<string, unknown>) {
  const app = createSSRApp({ render: () => h(component, props) });
  app.component('NuxtLink', { props: ['to'], setup: (p: any, { slots, attrs }: any) => () => h('a', { ...attrs, href: p.to }, slots.default?.()) });
  return (await renderToString(app)).replace(/<!--[\s\S]*?-->/g, '');
}

/** The API's ready-made meta tags (spec 062) for posts and products, added to the fake API's seo blocks. */
function withMetaTags(fetchImpl: typeof fetch): typeof fetch {
  const patch = (node: any): void => {
    if (Array.isArray(node)) return node.forEach(patch);
    if (!node || typeof node !== 'object') return;
    const seo = node.seo ?? node.meta?.seo;
    if (seo && typeof seo === 'object') {
      const base = [
        { property: 'og:title', content: seo.open_graph?.title },
        { property: 'og:url', content: seo.canonical },
      ];
      if (Array.isArray(node.categories)) {
        seo.meta_tags = [
          ...base,
          { property: 'og:type', content: 'article' },
          { property: 'article:section', content: node.categories[0]?.name ?? 'News' },
          ...(node.tags ?? []).map((t: any) => ({ property: 'article:tag', content: t.name })),
        ];
      } else if (typeof node.price !== 'undefined' || typeof node.sku === 'string') {
        seo.meta_tags = [...base, { property: 'og:type', content: 'product' }, { property: 'product:price:amount', content: '18.00' }, { property: 'product:price:currency', content: 'USD' }];
      }
    }
    for (const v of Object.values(node)) if (v && typeof v === 'object') patch(v);
  };
  return (async (input: any, init?: any) => {
    const res = await fetchImpl(input, init);
    if (!(res.headers.get('content-type') ?? '').includes('json')) return res;
    const body = await res.json();
    patch(body);
    return new Response(JSON.stringify(body), { status: res.status, headers: res.headers });
  }) as typeof fetch;
}

function loaderFor(set: string, site: Record<string, unknown> = {}, opts: { siteUrl?: string; metaTags?: boolean } = {}) {
  const api = fakeApi(loadPack(set));
  Object.assign(api.site, site);
  vi.stubGlobal('fetch', opts.metaTags ? withMetaTags(api.fetch) : api.fetch);
  return createLoader({ apiUrl: API, readToken: TOKEN, siteUrl: 'siteUrl' in opts ? opts.siteUrl : SITE_URL });
}

async function firstPost(loader: ReturnType<typeof createLoader>) {
  const { view } = await loader.load((await loader.load('/')).chrome.blogHref);
  if (view.kind !== 'blog') throw new Error(view.kind);
  return loader.load(view.posts.cards[0]!.href!);
}

afterEach(() => vi.stubGlobal('fetch', undefined));

describe('footer social links', () => {
  it('the site profiles with accessible names and rel="me noopener", in the site footer, not the demo panel', async () => {
    const loader = loaderFor('harbor-table', { social: SOCIAL });
    const chrome = applySiteChrome((await loader.load('/')).chrome, { demo: true });
    expect(chrome.social?.map((l) => l.network)).toEqual(['instagram', 'bluesky', 'email']);
    const html = await render(SiteFooter, { chrome });
    const nav = html.indexOf('<nav class="lw-social lw-social--footer" aria-label="Social media">');
    expect(nav).toBeGreaterThan(-1);
    expect(nav).toBeLessThan(html.indexOf('</footer>'));
    const panel = html.indexOf('lw-demo-panel');
    if (panel > -1) expect(nav).toBeLessThan(panel);
    // On a demo a made-up profile leads to the demo page; on a real site it is the profile, with rel="me".
    expect(html).toContain('href="/demo?action=Instagram%20(example)" data-lw-network="instagram"');
    const real = await render(SiteFooter, { chrome: applySiteChrome((await loader.load('/')).chrome, { demo: false }) });
    expect(real).toContain('href="https://instagram.example/harbortable" rel="me noopener" data-lw-network="instagram"');
    expect(html).toContain('<span class="lw-social__label">Instagram</span><span class="lw-social__handle">@harbortable</span>');
    expect(html).toContain('href="mailto:hello@harbor.example" rel="me noopener"');
    expect(html).toContain('<span class="lw-social__label">Bluesky</span>');
  });

  it('no profiles: no social nav at all', async () => {
    const loader = loaderFor('harbor-table', { social: [] });
    const { chrome } = await loader.load('/');
    expect(chrome.social).toBeUndefined();
    expect(await render(SiteFooter, { chrome })).not.toContain('lw-social');
  });

  it('social.css is a global stylesheet', () => {
    expect(readFileSync(resolve(__dirname, '..', 'nuxt.config.ts'), 'utf8')).toContain("'~~/shared/loomwork/social.css'");
  });
});

describe('the share bar', () => {
  it('on a post, after the body, with the canonical URL (SITE_URL), never the API or a request host', async () => {
    const loader = loaderFor('harbor-table', { social: SOCIAL, sharing: { enabled_on: ['posts'], via: '@harbortable' } });
    const { view, chrome } = await firstPost(loader);
    if (view.kind !== 'post') throw new Error(view.kind);
    expect(chrome.share).toMatchObject({ title: view.post.title, via: 'harbortable', networks: ['x', 'linkedin', 'facebook', 'bluesky', 'email'] });
    expect(chrome.share!.url.startsWith(`${SITE_URL}/`)).toBe(true);
    expect(chrome.share!.url).toBe(view.seo.canonical);
    const html = await render(ContentView, { view, chrome });
    const body = html.indexOf('post-body');
    const bar = html.indexOf('<section class="lw-share"');
    expect(bar).toBeGreaterThan(body);
    expect(bar).toBeLessThan(html.indexOf('post-footer'));
    expect(html).toContain(`data-url="${chrome.share!.url}"`);
    expect(html).toContain(`https://x.com/intent/post?url=${encodeURIComponent(chrome.share!.url)}`);
    expect(html).toContain('&amp;via=harbortable');
    expect(html).toContain('aria-label="Share on LinkedIn (opens in a new tab)"');
    expect(html).toContain('aria-label="Share by email"');
    expect(html).not.toMatch(/localhost|api\.test|\.ngrok/);
    // No scripts at all in the markup, and the head script is same-origin
    expect(html).not.toMatch(/<script[^>]*\ssrc=/);
    expect(shareHeadInput(chrome)).toEqual({ script: [{ key: 'lw-share', src: SHARE_SCRIPT_PATH, defer: true }] });
    expect(SHARE_SCRIPT_PATH.startsWith('/')).toBe(true);
  });

  it('without SITE_URL the canonical is the site base_url', async () => {
    const pack = loadPack('harbor-table');
    const loader = loaderFor('harbor-table', {}, { siteUrl: undefined as never });
    const { chrome } = await firstPost(loader);
    expect(chrome.share!.url.startsWith(`${pack.site.base_url}/`)).toBe(true);
  });

  it('not on posts when sharing leaves them out; on pages and collection items when enabled', async () => {
    const off = loaderFor('wayfarer-journal', { sharing: { enabled_on: ['pages', 'items'] } });
    expect((await firstPost(off)).chrome.share).toBeUndefined();
    const home = await off.load('/');
    expect(home.view.kind).toBe('page');
    expect(home.chrome.share?.url).toBe(`${SITE_URL}/`);
    const html = await render(ContentView, { view: home.view, chrome: home.chrome });
    expect(html).toContain('<section class="lw-share"');
    expect(shareHeadInput({} as Chrome)).toEqual({ script: [] });
  });

  it('products: a product-typed collection item counts as `products`, not `items`', async () => {
    const products = loaderFor('ember-and-oak', { sharing: { enabled_on: ['products'] } });
    const product = await products.load('/shop/guji-highlands');
    expect(product.view.kind).toBe('item');
    expect(product.chrome.share?.title).toBe('Guji Highlands');
    const html = await render(ContentView, { view: product.view, chrome: product.chrome });
    expect(html).toContain('<section class="lw-share"');
    const items = loaderFor('ember-and-oak', { sharing: { enabled_on: ['items'] } });
    expect((await items.load('/shop/guji-highlands')).chrome.share).toBeUndefined();
  });

  it('/lw-share.js serves the shared script as JavaScript', () => {
    expect(scriptRoute({} as never)).toBe(SHARE_SCRIPT);
    expect(headers['content-type']).toBe('text/javascript; charset=utf-8');
  });

  it('share events go through the analytics adapter: SiteAnalytics forwards lw:share to track()', () => {
    const src = readFileSync(resolve(__dirname, '..', 'app/components/SiteAnalytics.vue'), 'utf8');
    expect(src).toContain("addEventListener('lw:share'");
    expect(src).toContain("track('share'");
  });
});

describe('Open Graph tags in the head', () => {
  async function head(view: View) {
    let input: any;
    vi.stubGlobal('useHead', (fn: () => unknown) => (input = fn()));
    const { ref } = await import('vue');
    useLoomworkHead(ref('seo' in view ? view.seo : undefined), ref('en'));
    vi.unstubAllGlobals();
    return input.meta as Array<Record<string, string>>;
  }

  it('a post carries article:section and article:tag', async () => {
    const loader = loaderFor('harbor-table', {}, { metaTags: true });
    const { view } = await firstPost(loader);
    if (view.kind !== 'post') throw new Error(view.kind);
    const meta = await head(view);
    expect(meta).toContainEqual({ property: 'og:type', content: 'article' });
    expect(meta.find((m) => m.property === 'article:section')?.content).toBeTruthy();
    const tags = meta.filter((m) => m.property === 'article:tag').map((m) => m.content);
    expect(tags).toEqual(view.post.tags.map((t) => t.name));
    expect(tags.length).toBeGreaterThan(0);
  });

  it('a product carries product:price:amount and currency', async () => {
    const loader = loaderFor('ember-and-oak', {}, { metaTags: true });
    const { view } = await loader.load('/shop/guji-highlands');
    const meta = await head(view);
    expect(meta).toContainEqual({ property: 'og:type', content: 'product' });
    expect(meta).toContainEqual({ property: 'product:price:amount', content: '18.00' });
    expect(meta).toContainEqual({ property: 'product:price:currency', content: 'USD' });
  });
});
