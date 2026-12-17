/**
 * Social links and sharing in the rendered site (spec 062): footer profiles, the `social_links` section, the share bar
 * on posts (and pages, items and products when the site shares them), /lw-share.js, and the Open Graph tags Next's
 * metadata gets for posts and products.
 */
import { describe, expect, it } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { PageRenderer, SiteShell } from '@/components/PageRenderer';
import { Section } from '@/components/Sections';
import { ProductMeta } from '@/components/Layout';
import { buildPageModel, chrome, type Chrome } from '@/lib/loomwork/page-model';
import { allRoutes, resolveRoute } from '@/lib/loomwork/routing';
import { sectionView } from '@/lib/loomwork/content';
import { productSeo } from '@/lib/loomwork/site-pages';
import { productMeta, toMetadata } from '@/lib/metadata';
import { SHARE_SCRIPT, socialLinks } from '@/lib/loomwork/social';
import type { SiteIndex } from '@/lib/loomwork/site-index';
import type { ResolvedSeo } from '@/lib/loomwork/seo';
import { GET } from '@/app/lw-share.js/route';
import { fixture } from '../fixtures';

const base: Chrome = { name: 'Harbor Table', logo: null, summary: 'Seasonal food.', homeHref: '/', nav: [], collections: [], languages: [], locale: 'en', path: '/' };
const social = [
  { network: 'instagram', url: 'https://instagram.com/harbortable.example', handle: '@harbortable' },
  { network: 'email', url: 'mailto:hello@harbor.example' },
  { network: 'instagram', url: 'javascript:alert(1)' },
];

/** The sample index with these site settings merged in. */
function withSite(slug: string, site: Record<string, unknown>): SiteIndex {
  const index = fixture(slug).index;
  return { ...index, site: { ...index.site, ...site } } as SiteIndex;
}

/** Shared checks: no scripts from other origins, no inline event handlers. */
function safe(html: string) {
  expect(html).not.toMatch(/<script[^>]+src="(https?:)?\/\//i);
  expect(html).not.toMatch(/\son[a-z]+=/i);
}

describe('footer social links', () => {
  it('lists the profiles in the site footer with accessible names and rel="me noopener", outside the Loomwork credits', () => {
    const html = renderToStaticMarkup(<SiteShell chrome={{ ...base, demo: true, social: socialLinks(social) }}>x</SiteShell>);
    const nav = html.indexOf('<nav class="lw-social lw-social--footer" aria-label="Social media">');
    expect(nav).toBeGreaterThan(html.indexOf('class="container site-footer__inner"'));
    expect(nav).toBeGreaterThan(html.indexOf('Seasonal food.'));
    expect(nav).toBeLessThan(html.indexOf('</footer>'));
    expect(html).toContain('href="https://instagram.com/harbortable.example" rel="me noopener"');
    expect(html).toContain('<span class="lw-social__label">Instagram</span><span class="lw-social__handle">@harbortable</span>');
    expect(html).toContain('<span class="lw-social__label">Email</span>');
    expect(html).not.toContain('javascript:');
    // the icons are decorative: the label is the accessible name
    expect(html).toMatch(/<svg[^>]*aria-hidden="true"/);
    safe(html);
  });

  it('renders nothing when the site has no profiles', () => {
    expect(renderToStaticMarkup(<SiteShell chrome={base}>x</SiteShell>)).not.toContain('lw-social');
  });

  it('chrome() carries the cleaned profiles, and omits them when there are none', () => {
    const route = { kind: 'page' as const, locale: 'en', path: '/' };
    expect(chrome(withSite('harbor-table', { social }), route, null).social?.map((l) => l.network)).toEqual(['instagram', 'email']);
    expect(chrome(withSite('harbor-table', { social: [] }), route, null).social).toBeUndefined();
  });
});

describe('social_links section', () => {
  const ctx = (site: Record<string, unknown>) => ({ index: withSite('harbor-table', site), locale: 'en' });

  it("falls back to the site's profiles when it has no links of its own", () => {
    const view = sectionView(ctx({ social }), { type: 'social_links', fields: { heading: 'Follow along', anchor: 'follow' } });
    const html = renderToStaticMarkup(<Section section={view} />);
    expect(html).toContain('<section class="section section--social_links" id="follow">');
    expect(html).toContain('<h2>Follow along</h2>');
    expect(html).toContain('class="lw-social lw-social--section" aria-label="Follow along"');
    expect(html).toContain('https://instagram.com/harbortable.example');
  });

  it('uses its own links (legacy `platform` too, and site paths)', () => {
    const view = sectionView(ctx({ social }), {
      type: 'social_links',
      fields: { links: [{ platform: 'mixcloud', url: 'https://mixcloud.com/dj.example', label: 'Mixes' }, { network: 'other', url: '/newsletter', label: 'Newsletter' }], anchor: 'bad id!' },
    });
    const html = renderToStaticMarkup(<Section section={view} />);
    expect(html).toContain('<span class="lw-social__label">Mixes</span>');
    expect(html).toContain('href="/newsletter" data-lw-network="other"');
    expect(html).not.toContain('instagram.com');
    expect(html).not.toContain('id="bad');
  });

  it('renders nothing with no links anywhere', () => {
    const view = sectionView(ctx({ social: [] }), { type: 'social_links', fields: { heading: 'Follow' } });
    expect(renderToStaticMarkup(<Section section={view} />)).toBe('');
  });
});

describe('share bar', () => {
  const f = fixture('harbor-table');
  const post = f.posts[0];
  const postPath = new URL(post.seo!.canonical!).pathname;

  it('follows the post body and shares the canonical URL (never the request host)', async () => {
    const index = withSite('harbor-table', { sharing: { via: '@harbortable' } });
    const model = await buildPageModel(index, resolveRoute(index, postPath)!, f.ds);
    expect(model?.share?.url).toBe(post.seo!.canonical);
    const html = renderToStaticMarkup(<PageRenderer model={model!} />);
    const bar = html.indexOf('<section class="lw-share"');
    expect(bar).toBeGreaterThan(html.indexOf('post__body'));
    expect(html).toContain(`data-url="${post.seo!.canonical}"`);
    expect(html).toContain(`https://x.com/intent/post?url=${encodeURIComponent(post.seo!.canonical!)}`);
    expect(html).toContain('&amp;via=harbortable');
    expect(html).toContain('aria-label="Share on LinkedIn (opens in a new tab)"');
    expect(html).toContain('aria-label="Share by email"');
    expect(html).not.toMatch(/localhost|ngrok|trycloudflare/);
    expect(html.match(/class="lw-share"/g)).toHaveLength(1);
    safe(html);
  });

  it('uses the site base URL when the post has no canonical', async () => {
    const index = withSite('harbor-table', {});
    const ds = { ...f.ds, post: async (slug: string, locale: string) => ({ ...(await f.ds.post(slug, locale))!, seo: undefined }) };
    const model = await buildPageModel(index, resolveRoute(index, postPath)!, ds);
    expect(model?.share?.url).toBe(`${String(index.site.base_url).replace(/\/+$/, '')}${postPath}`);
  });

  it('is off for posts when the editor removed them, and on for pages and items only when enabled', async () => {
    const off = withSite('harbor-table', { sharing: { enabled_on: [] } });
    expect((await buildPageModel(off, resolveRoute(off, postPath)!, f.ds))?.share).toBeUndefined();

    const page = f.index.pages.find((p) => p.path && p.path !== '/')!;
    const itemPath = allRoutes(f.index, f.posts).find((r) => resolveRoute(f.index, r)?.kind === 'item')!;
    expect(itemPath).toBeTruthy();
    const def = withSite('harbor-table', {});
    expect((await buildPageModel(def, resolveRoute(def, page.path!)!, f.ds))?.share).toBeUndefined();

    const all = withSite('harbor-table', { sharing: { enabled_on: ['posts', 'pages', 'items'] } });
    const pageModel = await buildPageModel(all, resolveRoute(all, page.path!)!, f.ds);
    expect(pageModel?.share?.url).toMatch(/^https:\/\//);
    const pageHtml = renderToStaticMarkup(<PageRenderer model={pageModel!} />);
    expect(pageHtml.indexOf('<section class="lw-share"')).toBeGreaterThan(pageHtml.indexOf('<main'));
    expect(pageHtml.indexOf('<section class="lw-share"')).toBeLessThan(pageHtml.indexOf('</main>'));
    const itemModel = await buildPageModel(all, resolveRoute(all, itemPath)!, f.ds);
    expect(itemModel?.share?.title).toBeTruthy();
    expect(itemModel?.share?.url).toMatch(/^https:\/\//);
    expect(renderToStaticMarkup(<PageRenderer model={itemModel!} />)).toContain('<section class="lw-share"');
  });
});

describe('Open Graph for posts and products', () => {
  const postSeo: ResolvedSeo = {
    title: 'Spring menu | Harbor Table',
    canonical: 'https://harbor.example/news/spring-menu',
    open_graph: {
      title: 'Spring menu', url: 'https://harbor.example/news/spring-menu', type: 'article', image: 'https://cdn.example/a.jpg', image_alt: 'Peas',
      article: { published_time: '2026-03-01T00:00:00Z', section: 'Menus', tags: ['spring', 'local'] },
    },
    meta_tags: [{ property: 'article:section', content: 'Menus' }, { property: 'article:tag', content: 'spring' }, { property: 'article:tag', content: 'local' }],
  };

  it("passes a post's section and tags to Next's metadata", () => {
    const og = toMetadata(postSeo).openGraph as { type: string; section?: string; tags?: string[]; images?: Array<{ alt?: string }> };
    expect(og.type).toBe('article');
    expect(og.section).toBe('Menus');
    expect(og.tags).toEqual(['spring', 'local']);
    expect(og.images?.[0]?.alt).toBe('Peas');
  });

  it("takes section and tags from the API's meta_tags when the structured block lacks them", () => {
    const og = toMetadata({ ...postSeo, open_graph: { ...postSeo.open_graph, article: { published_time: 'x' } } }).openGraph as { section?: string; tags?: string[] };
    expect(og.section).toBe('Menus');
    expect(og.tags).toEqual(['spring', 'local']);
  });

  const product = {
    id: 1, slug: 'beans', title: 'House beans', summary: 'Roasted weekly.', images: [{ url: 'https://cdn.example/beans.jpg', alt: 'A bag of beans' }],
    category: null, price_range: null,
    variants: [{ sku: 'B-1', title: '250 g', options: {}, price: 1450, compare_at_price: null, currency: 'usd', in_stock: true }],
  };

  it('builds og:type product with the default variant price when the API sent no seo', () => {
    const seo = productSeo(fixture('ember-and-oak').index, product, { demo: false });
    expect(seo.open_graph?.type).toBe('product');
    expect(seo.open_graph?.image).toBe('https://cdn.example/beans.jpg');
    expect(seo.twitter?.card).toBe('summary_large_image');
    expect(productMeta(seo)).toEqual([
      { property: 'og:type', content: 'product' },
      { property: 'product:price:amount', content: '14.50' },
      { property: 'product:price:currency', content: 'USD' },
    ]);
    // Next's own og:type would say "website": it is left to <ProductMeta>
    expect((toMetadata(seo).openGraph as { type?: string }).type).toBeUndefined();
    const html = renderToStaticMarkup(<ProductMeta seo={seo} />);
    expect(html).toBe('<meta property="og:type" content="product"/><meta property="product:price:amount" content="14.50"/><meta property="product:price:currency" content="USD"/>');
  });

  it("leaves the Product JSON-LD to the page (the API's has no offers; two Product nodes confused crawlers)", () => {
    const api = { title: 'House beans', meta_tags: [{ property: 'og:type', content: 'product' }], json_ld: [{ '@type': 'WebSite', name: 'x' }, { '@type': 'Product', name: 'House beans' }, { '@type': 'BreadcrumbList' }] };
    const seo = productSeo(fixture('ember-and-oak').index, { ...product, seo: api }, { demo: false });
    expect((seo.json_ld ?? []).map((n) => (n as { '@type': string })['@type'])).toEqual(['WebSite', 'BreadcrumbList']);
  });

  it("prefers the API's resolved product seo (meta_tags as-is)", () => {
    const api = { title: 'House beans', canonical: 'https://coffee.example/shop/beans', meta_tags: [{ property: 'og:type', content: 'product' }, { property: 'product:price:amount', content: '14.50' }, { property: 'product:price:currency', content: 'USD' }] };
    const seo = productSeo(fixture('ember-and-oak').index, { ...product, seo: api }, { demo: false });
    expect(seo.canonical).toBe('https://coffee.example/shop/beans');
    expect(productMeta(seo).map((t) => t.content)).toEqual(['product', '14.50', 'USD']);
  });

  it('adds nothing for other pages', () => {
    expect(productMeta(postSeo)).toEqual([]);
  });
});

describe('/lw-share.js', () => {
  it('serves the shared script as JavaScript', async () => {
    const res = GET();
    expect(res.headers.get('content-type')).toContain('text/javascript');
    expect(await res.text()).toBe(SHARE_SCRIPT);
  });
});
