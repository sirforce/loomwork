import { describe, expect, it } from 'vitest';
import { localizePath, normalizePath, parsePageRef, postsBasePath, splitLocale, toLocalPath } from '@/lib/loomwork/paths';
import { affectedPaths, buildRss, matchRedirect, signWebhook, verifyWebhook } from '@/lib/loomwork/site';
import { headElements, listingSeo, renderHead, withNoindex } from '@/lib/loomwork/seo';
import { collectionKeysFromSitemap, commonParent } from '@/lib/loomwork/site-index';
import { describeField, describeFields, sectionView } from '@/lib/loomwork/content';
import { toRedirectsFile } from '../../src/integrations/redirects.mjs';
import { fixture } from '../fixtures';

const headers = (h: Record<string, string>) => ({ get: (k: string) => h[k.toLowerCase()] ?? null });

describe('paths', () => {
  it('maps API URLs to local paths', () => {
    expect(toLocalPath('https://x.example/journal/a', 'https://x.example')).toBe('/journal/a');
    expect(toLocalPath('https://x.example/', 'https://x.example')).toBe('/');
    expect(toLocalPath('https://x.example/faq#q', 'https://x.example')).toBe('/faq#q');
    expect(toLocalPath('https://other.example/a', 'https://x.example')).toBeNull();
  });
  it('splits and adds locale prefixes', () => {
    expect(splitLocale('/fr/journal/a', ['en', 'fr'], 'en')).toEqual({ locale: 'fr', path: '/journal/a' });
    expect(splitLocale('/fr', ['en', 'fr'], 'en')).toEqual({ locale: 'fr', path: '/' });
    expect(splitLocale('/fresh/', ['en', 'fr'], 'en')).toEqual({ locale: 'en', path: '/fresh' });
    expect(localizePath('/', 'fr', 'en')).toBe('/fr');
    expect(localizePath('/faq#a', 'fr', 'en')).toBe('/fr/faq#a');
    expect(localizePath('https://a.example/', 'fr', 'en')).toBe('https://a.example/');
    expect(normalizePath('/a/b/')).toBe('/a/b');
  });
  it('reads the posts base path and page references', () => {
    expect(postsBasePath({ posts: { url_pattern: '/journal/{slug}' } })).toBe('/journal');
    expect(postsBasePath({})).toBe('/blog');
    expect(parsePageRef('/v2/pages/brew-guide/pour-over/')).toEqual({ type: 'brew-guide', slug: 'pour-over' });
    expect(parsePageRef('/about')).toBeNull();
  });
  it('finds collection keys and common parents', () => {
    expect(collectionKeysFromSitemap('<loc>https://a/sitemaps/pages.xml</loc><loc>https://a/sitemaps/products.xml</loc>')).toEqual(['products']);
    expect(commonParent(['/shop/a', '/shop/b'])).toBe('/shop');
    expect(commonParent(['/a', '/b'])).toBeNull();
  });
});

describe('static redirects file', () => {
  it('writes the _redirects format with :splat and skips 410s', () => {
    const file = toRedirectsFile([
      { from: '/blog/*', to: '/journal/*', status: 301 },
      { from: '/gone', to: '', status: 410 },
    ]);
    expect(file).toBe('/blog/* /journal/:splat 301\n# /gone (410 Gone)\n');
  });
});

describe('redirects', () => {
  const list = [
    { from: '/blog/*', to: '/journal/*', status: 301 as const },
    { from: '/store', to: '/shop', status: 301 as const },
    { from: '/gone', to: '', status: 410 as const },
  ];
  it('matches exact paths and wildcards', () => {
    expect(matchRedirect(list, '/store/')?.to).toBe('/shop');
    expect(matchRedirect(list, '/blog/hello')?.to).toBe('/journal/hello');
    expect(matchRedirect(list, '/gone')?.status).toBe(410);
    expect(matchRedirect(list, '/journal/x')).toBeNull();
  });
});

describe('webhooks', () => {
  const body = JSON.stringify({ event: 'post.published', data: { slug: 'cold-brew' } });
  it('accepts a valid signature and rejects tampering, old timestamps and missing secrets', () => {
    const h = signWebhook(body, 's3cret');
    expect(verifyWebhook(body, headers(h), 's3cret')).toBe(true);
    expect(verifyWebhook(body + ' ', headers(h), 's3cret')).toBe(false);
    expect(verifyWebhook(body, headers(h), 'other')).toBe(false);
    expect(verifyWebhook(body, headers(h), '')).toBe(false);
    const old = signWebhook(body, 's3cret', Math.floor(Date.now() / 1000) - 3600);
    expect(verifyWebhook(body, headers(old), 's3cret')).toBe(false);
  });
  it('works out the affected paths', () => {
    const { index } = fixture('ember-and-oak');
    expect(affectedPaths(index, { event: 'post.published', data: { slug: 'x' } })).toEqual(expect.arrayContaining(['/journal', '/journal/x', '/fr/journal/x']));
    expect(affectedPaths(index, { event: 'page.published', data: { slug: 'about', pageType: 'landing-page' } })).toContain('/about');
    const product = index.collections.find((c) => c.key === 'products')!.items[0]!;
    const paths = affectedPaths(index, { event: 'collection_item.published', data: { collection: 'products', id: (product as { meta: { id: number } }).meta.id } });
    expect(paths).toContain('/shop');
    expect(paths.some((p) => p.startsWith('/shop/'))).toBe(true);
  });
});

describe('seo', () => {
  const seo = {
    title: 'A <b> & "c"',
    description: 'd',
    canonical: 'https://x.example/a',
    meta_tags: [{ name: 'description', content: 'd' }, { property: 'og:title', content: 't' }, { property: 'article:author', content: 'Ann' }],
    link_tags: [{ rel: 'canonical', href: 'https://x.example/a' }, { rel: 'alternate', hreflang: 'fr', href: 'https://x.example/fr/a' }],
    json_ld: [{ '@type': 'WebPage', name: '</script><script>alert(1)</script>' }],
  };
  it('renders the API meta_tags and link_tags, escaping values and JSON-LD', () => {
    const html = renderHead(seo);
    expect(html).toContain('<title>A &lt;b&gt; &amp; &quot;c&quot;</title>');
    expect(html).toContain('<meta property="article:author" content="Ann">');
    expect(html).toContain('<link rel="alternate" hreflang="fr" href="https://x.example/fr/a">');
    expect(html).not.toContain('</script><script>');
    expect(headElements(seo).filter((t) => t.tag === 'script')).toHaveLength(1);
  });
  it('falls back to the structured fields without meta_tags', () => {
    const tags = headElements({ title: 'T', canonical: 'https://x.example/', open_graph: { image: 'https://x.example/i.png' } });
    expect(tags).toContainEqual({ tag: 'meta', attrs: { property: 'og:image', content: 'https://x.example/i.png' } });
  });
  it('builds listing seo from site settings', () => {
    const s = listingSeo({ name: 'Site', base_url: 'https://x.example', default_og_image: 'https://x.example/og.png' }, { title: 'Journal', path: '/journal', locale: 'en' });
    expect(s.title).toBe('Journal | Site');
    expect(s.canonical).toBe('https://x.example/journal');
    expect(s.open_graph?.image).toBe('https://x.example/og.png');
    expect(s.json_ld?.map((n) => n['@type'])).toEqual(['CollectionPage', 'BreadcrumbList']);
    expect(withNoindex(s).robots).toBe('noindex, nofollow');
  });
});

describe('field inference', () => {
  const { index } = fixture('ember-and-oak');
  const ctx = { index, locale: 'en' };
  it('infers each field type from its value', () => {
    const f = { image_alt: 'A cup', image: 'https://m.example/a.jpg', when: '2026-01-02', html: '<p>x</p>', servings: 3, price: 18, currency: 'USD', ok: true, notes: ['a', 'b'] };
    const kinds = Object.fromEntries(describeFields(ctx, f).map((v) => [v.key, v.kind]));
    expect(kinds).toEqual({ image: 'image', when: 'date', html: 'html', servings: 'number', price: 'number', ok: 'boolean', notes: 'list', currency: 'text' });
    const image = describeField(ctx, 'image', f.image, f);
    expect(image?.kind === 'image' && image.image.alt).toBe('A cup');
    const price = describeField(ctx, 'price', 18, f);
    expect(price?.kind === 'number' && price.text).toBe('$18');
  });
  it('resolves collection and page references to cards', () => {
    const product = index.collections.find((c) => c.key === 'products')!.items[0] as { meta: { id: number } };
    const refs = describeField(ctx, 'products', [product.meta.id], {});
    expect(refs?.kind).toBe('cards');
    const pages = describeField(ctx, 'guides', ['/v2/pages/brew-guide/pour-over/'], {});
    expect(pages?.kind === 'cards' && pages.cards[0]?.href).toBe('/brew-guides/pour-over');
  });
  it('renders collection items the API already expanded (levels >= 2) as cards', () => {
    const product = index.collections.find((c) => c.key === 'products')!.items[0] as { meta: { id: number } };
    const expanded = { ...product, meta: { id: product.meta.id, collection: 'products', locale: 'en' } };
    const one = describeField(ctx, 'product', expanded, {});
    const many = describeField(ctx, 'products', [expanded], {});
    expect(one?.kind).toBe('cards');
    expect(many?.kind === 'cards' && many.cards.length).toBe(1);
  });
  it('turns repeaters, components and unknown sections into generic views', () => {
    expect(describeField(ctx, 'steps', [{ title: 'Heat', text: 'Boil' }], {})?.kind).toBe('repeater');
    expect(describeField(ctx, 'specs', { width: 3 }, {})?.kind).toBe('group');
    const s = sectionView(ctx, { type: 'mystery', fields: { heading: 'H', items: [{ name: 'a' }], cta_url: '/x', cta_label: 'Go' } });
    expect(s).toMatchObject({ type: 'generic', component: 'mystery', heading: 'H', cta: { href: '/x', label: 'Go' } });
  });
});

describe('rss', () => {
  it('builds a valid feed with absolute post URLs', () => {
    const { index, posts } = fixture('relay');
    const xml = buildRss(index, posts.slice(0, 3));
    expect(xml).toContain('<rss version="2.0"');
    expect(xml).toContain(`<link>${index.baseUrl}/blog/${posts[0]!.slug}</link>`);
    expect(xml).toContain('isPermaLink="true"');
    expect((xml.match(/<item>/g) ?? []).length).toBe(3);
  });
});
