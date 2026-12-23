/**
 * Social links and sharing in the rendered site (spec 062): footer profiles, the `social_links` section, the share bar
 * on posts (and pages and items when the site shares them) with /lw-share.js, product heads, and the post head's
 * article:section and article:tag.
 */
import { experimental_AstroContainer as AstroContainer } from 'astro/container';
import { beforeAll, describe, expect, it } from 'vitest';
import Base from '../../src/layouts/Base.astro';
import PageBody from '../../src/components/PageBody.astro';
import Section from '../../src/components/Section.astro';
import { GET } from '../../src/pages/lw-share.js';
import { buildPageModel, type PageModel } from '@/lib/loomwork/page-model';
import { allRoutes, resolveRoute } from '@/lib/loomwork/routing';
import { sectionView } from '@/lib/loomwork/content';
import { renderHead, type ResolvedSeo } from '@/lib/loomwork/seo';
import { productSeo, siteChrome } from '@/lib/loomwork/site-pages';
import { SHARE_SCRIPT } from '@/lib/loomwork/social';
import type { SiteIndex } from '@/lib/loomwork/site-index';
import { fixture } from '../fixtures';

let container: AstroContainer;
beforeAll(async () => {
  container = await AstroContainer.create();
});

const render = async (model: PageModel) => {
  const body = await container.renderToString(PageBody, { props: { model } });
  return container.renderToString(Base, { props: { seo: model.seo, chrome: model.chrome }, slots: { default: body } });
};

const social = [
  { network: 'instagram', url: 'https://instagram.com/wayfarer.example', handle: '@wayfarer' },
  { network: 'bluesky', url: 'https://bsky.app/profile/wayfarer.example' },
  { network: 'x', url: 'http://insecure.example' },
];

function withSite(slug: string, site: Record<string, unknown>): SiteIndex {
  const index = fixture(slug).index;
  return { ...index, site: { ...index.site, ...site } } as SiteIndex;
}

function safe(html: string) {
  expect(html).not.toMatch(/<script[^>]+src="(https?:)?\/\//i);
  expect(html).not.toMatch(/\son[a-z]+=/i);
}

describe('footer social links', () => {
  it('lists the profiles in the site footer, with accessible names and rel="me noopener", outside the Loomwork panel', async () => {
    const index = withSite('wayfarer-journal', { social });
    const html = await container.renderToString(Base, { props: { seo: { title: 'x' }, chrome: siteChrome(index, '/', true) }, slots: { default: '<p>Hi</p>' } });
    const nav = html.indexOf('<nav class="lw-social lw-social--footer" aria-label="Social media">');
    expect(nav).toBeGreaterThan(html.indexOf('site-footer__inner'));
    expect(nav).toBeLessThan(html.indexOf('</footer>'));
    // On a demo the business is fictional, so its profiles lead to the demo page; a real site links them
    expect(html).toContain('href="/demo" data-lw-network="instagram"');
    const real = await container.renderToString(Base, { props: { seo: { title: 'x' }, chrome: siteChrome(index, '/', false) }, slots: { default: '<p>Hi</p>' } });
    expect(real).toContain('href="https://instagram.com/wayfarer.example" rel="me noopener"');
    expect(html).toContain('<span class="lw-social__label">Bluesky</span>');
    expect(html).not.toContain('insecure.example');
    safe(html);
  });

  it('renders nothing when the site has no profiles', async () => {
    const index = withSite('wayfarer-journal', { social: [] });
    const html = await container.renderToString(Base, { props: { seo: { title: 'x' }, chrome: siteChrome(index, '/', false) }, slots: { default: '<p>Hi</p>' } });
    expect(html).not.toContain('lw-social--footer');
  });
});

describe('social_links section', () => {
  const ctx = (site: Record<string, unknown>) => ({ index: withSite('wayfarer-journal', site), locale: 'en' });

  it("falls back to the site's profiles", async () => {
    const html = await container.renderToString(Section, { props: { section: sectionView(ctx({ social }), { type: 'social_links', fields: { heading: 'Follow the road', anchor: 'follow' } }) } });
    expect(html).toMatch(/<section class="section section--social_links" id="follow"[ >]/);
    expect(html).toContain('aria-label="Follow the road"');
    expect(html).toContain('https://instagram.com/wayfarer.example');
  });

  it('uses its own links, legacy `platform` included', async () => {
    const view = sectionView(ctx({ social }), { type: 'social_links', fields: { links: [{ platform: 'youtube', url: 'https://youtube.com/@wayfarer.example' }] } });
    const html = await container.renderToString(Section, { props: { section: view } });
    expect(html).toContain('<span class="lw-social__label">YouTube</span>');
    expect(html).not.toContain('instagram.com');
  });

  it('renders nothing with no links anywhere', async () => {
    const html = await container.renderToString(Section, { props: { section: sectionView(ctx({ social: [] }), { type: 'social_links', fields: {} }) } });
    expect(html).not.toContain('section--social_links');
  });
});

describe('share bar', () => {
  const f = fixture('wayfarer-journal');
  const post = f.posts[0];
  const postPath = new URL(post.seo!.canonical!).pathname;

  it('follows the post body, shares the canonical URL and loads /lw-share.js deferred', async () => {
    // (the sample shares on X, Facebook, Bluesky, WhatsApp and email; the defaults add LinkedIn)
    const index = withSite('wayfarer-journal', { sharing: {} });
    const model = await buildPageModel(index, resolveRoute(index, postPath)!, f.ds);
    const html = await render(model!);
    expect(html.indexOf('<section class="lw-share"')).toBeGreaterThan(html.indexOf('post__body'));
    expect(html).toContain(`data-url="${post.seo!.canonical}"`);
    expect(html).toContain(`https://www.linkedin.com/sharing/share-offsite/?url=${encodeURIComponent(post.seo!.canonical!)}`);
    expect(html).toContain('aria-label="Share on X (opens in a new tab)"');
    expect(html).toMatch(/<script src="\/lw-share\.js" defer><\/script>/);
    expect(html).not.toMatch(/localhost|ngrok|trycloudflare/);
    safe(html);
  });

  it('is on for items when enabled, and nowhere (nor its script) when not', async () => {
    const itemPath = allRoutes(f.index, f.posts).find((r) => resolveRoute(f.index, r)?.kind === 'item')!;
    const on = withSite('wayfarer-journal', { sharing: { enabled_on: ['posts', 'items'] } });
    const onHtml = await render((await buildPageModel(on, resolveRoute(on, itemPath)!, f.ds))!);
    expect(onHtml).toContain('<section class="lw-share"');
    expect(onHtml).toContain('/lw-share.js');
    const off = withSite('wayfarer-journal', { sharing: { enabled_on: ['posts'] } });
    const offHtml = await render((await buildPageModel(off, resolveRoute(off, itemPath)!, f.ds))!);
    expect(offHtml).not.toContain('lw-share');
  });

  it('serves the shared script', async () => {
    const res = GET();
    expect(res.headers.get('content-type')).toContain('text/javascript');
    expect(await res.text()).toBe(SHARE_SCRIPT);
  });
});

describe('heads', () => {
  it("renders a post's article:section and article:tag from the API's meta_tags", () => {
    const seo: ResolvedSeo = { title: 'Post', meta_tags: [{ property: 'og:type', content: 'article' }, { property: 'article:section', content: 'Guides' }, { property: 'article:tag', content: 'alps' }, { property: 'article:tag', content: 'trains' }], link_tags: [] };
    const head = renderHead(seo);
    expect(head).toContain('<meta property="article:section" content="Guides">');
    expect(head).toContain('<meta property="article:tag" content="alps">\n<meta property="article:tag" content="trains">');
  });

  it('gives a product page og:type product and its price', () => {
    const product = { id: 1, slug: 'pack', title: 'Day pack', summary: 'Light.', images: [{ url: 'https://cdn.example/p.jpg', alt: 'A grey pack' }], category: null, price_range: null, variants: [{ sku: 'P', title: 'One', options: {}, price: 8900, compare_at_price: null, currency: 'EUR', in_stock: true }] };
    const head = renderHead(productSeo(fixture('wayfarer-journal').index, product, { demo: false }));
    expect(head).toContain('<meta property="og:type" content="product">');
    expect(head).toContain('<meta property="product:price:amount" content="89.00">');
    expect(head).toContain('<meta property="product:price:currency" content="EUR">');
    expect(head).toContain('<meta property="og:image:alt" content="A grey pack">');
    expect(head).toContain('<meta name="twitter:card" content="summary_large_image">');
  });
});
