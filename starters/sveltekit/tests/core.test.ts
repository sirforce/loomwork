import { describe, expect, it } from 'vitest';
import { SwrCache } from '../src/lib/loomwork/cache';
import { cardFor, describeFields, pageTitle, resolveFields, type Lookup } from '../src/lib/loomwork/content';
import {
  buildRouteTable,
  fillPattern,
  localizeHref,
  matchBlogFilter,
  matchPostPath,
  matchRedirect,
  patternParent,
  splitLocale,
  toLocalHref,
} from '../src/lib/loomwork/routing';
import { createPreviewToken, safeRedirectPath, signWebhook, verifyPreviewToken, verifyWebhook } from '../src/lib/loomwork/security';
import { listingSeo, rewriteOrigin, rewriteText } from '../src/lib/loomwork/seo';
import { lazyImages } from '../src/lib/server/loomwork/loader';

describe('url patterns', () => {
  it('fills slug and field placeholders', () => {
    expect(fillPattern('/brew-guides/{slug}', { slug: 'pour-over' })).toBe('/brew-guides/pour-over');
    expect(fillPattern('/cafes/{fields.slug}', { slug: 'x', name: 'A' })).toBe('/cafes/x');
    expect(fillPattern('/faq#{fields.slug}', { fields: { slug: 'q1' } })).toBe('/faq#q1');
    expect(fillPattern('/a/{fields.missing}', {})).toBeNull();
  });
  it('finds the parent of a pattern', () => {
    expect(patternParent('/brew-guides/{slug}')).toBe('/brew-guides');
    expect(patternParent('/faq#{fields.slug}')).toBe('/faq');
    expect(patternParent('/{slug}')).toBe('/');
    expect(patternParent('/')).toBe('/');
  });
  it('splits and adds locale prefixes', () => {
    expect(splitLocale('/fr/journal/x', ['en', 'fr'], 'en')).toEqual({ locale: 'fr', path: '/journal/x' });
    expect(splitLocale('/fr', ['en', 'fr'], 'en')).toEqual({ locale: 'fr', path: '/' });
    expect(splitLocale('/fresh', ['en', 'fr'], 'en')).toEqual({ locale: 'en', path: '/fresh' });
    expect(localizeHref('/shop', 'fr', 'en', ['en', 'fr'])).toBe('/fr/shop');
    expect(localizeHref('/fr/shop', 'fr', 'en', ['en', 'fr'])).toBe('/fr/shop');
    expect(localizeHref('https://x.example/', 'fr', 'en', ['en', 'fr'])).toBe('https://x.example/');
    expect(toLocalHref('https://site.example/fr/a', 'https://site.example')).toBe('/fr/a');
  });
  it('matches post and blog filter paths', () => {
    expect(matchPostPath('/journal/hello', '/journal/{slug}')).toBe('hello');
    expect(matchPostPath('/journal', '/journal/{slug}')).toBeNull();
    expect(matchBlogFilter('/journal/category/news', '/journal')).toEqual({ kind: 'category', slug: 'news' });
  });
  it('builds a route table from content', () => {
    const table = buildRouteTable({
      pageTypes: [
        { slug: 'home', schema: { seo: { url_pattern: '/' } } },
        { slug: 'landing-page', schema: { seo: { url_pattern: '/{slug}' } } },
        { slug: 'guide', schema: { seo: { url_pattern: '/guides/{slug}' } } },
      ],
      collections: [
        { key: 'faqs', schema: { seo: { url_pattern: '/faq#{fields.slug}' } } },
        { key: 'cafes', schema: { seo: { url_pattern: '/cafes/{fields.slug}' } } },
        { key: 'misc', schema: {} },
      ],
      pages: { home: [{ slug: 'home' }], 'landing-page': [{ slug: 'faq' }], guide: [{ slug: 'g1' }] },
      items: { cafes: [{ slug: 'c1', meta: { id: 7 } }], faqs: [{ slug: 'q', meta: { id: 1 } }] },
      postsPattern: '/journal/{slug}',
    });
    expect(table.paths.get('/')).toEqual({ kind: 'page', pageType: 'home', slug: 'home' });
    expect(table.paths.get('/guides/g1')).toMatchObject({ pageType: 'guide' });
    expect(table.paths.get('/cafes/c1')).toEqual({ kind: 'item', collection: 'cafes', id: 7 });
    expect(table.children.get('/faq')).toEqual([{ kind: 'collection', key: 'faqs', anchor: true }]);
    expect(table.children.get('/guides')).toEqual([{ kind: 'pages', pageType: 'guide' }]);
    expect(table.postsBase).toBe('/journal');
  });
});

describe('redirects', () => {
  const rules = [
    { from: '/blog/*', to: '/journal/*', status: 301 },
    { from: '/store', to: '/shop', status: 301 },
    { from: '/old', to: '', status: 410 },
  ];
  it('matches exact rules, wildcards and gone', () => {
    expect(matchRedirect(rules, '/store/')).toMatchObject({ to: '/shop', status: 301 });
    expect(matchRedirect(rules, '/blog/a-post')).toMatchObject({ to: '/journal/a-post' });
    expect(matchRedirect(rules, '/old')).toMatchObject({ status: 410 });
    expect(matchRedirect(rules, '/journal')).toBeNull();
  });
});

describe('webhook signatures and preview cookies', () => {
  it('verifies a signed delivery and rejects tampering and old timestamps', async () => {
    const body = JSON.stringify({ event: 'post.published', data: { slug: 'x' } });
    const ts = Math.floor(Date.now() / 1000);
    const signature = await signWebhook(body, ts, 'secret');
    expect(signature).toMatch(/^sha256=[0-9a-f]{64}$/);
    expect(await verifyWebhook(body, { timestamp: String(ts), signature }, 'secret')).toBe(true);
    expect(await verifyWebhook(`${body} `, { timestamp: String(ts), signature }, 'secret')).toBe(false);
    expect(await verifyWebhook(body, { timestamp: String(ts), signature }, 'other')).toBe(false);
    expect(await verifyWebhook(body, { timestamp: String(ts - 3600), signature: await signWebhook(body, ts - 3600, 'secret') }, 'secret')).toBe(false);
    expect(await verifyWebhook(body, { timestamp: String(ts), signature }, undefined)).toBe(false);
  });
  it('matches the API signature format (node:crypto)', async () => {
    const { createHmac } = await import('node:crypto');
    const expected = 'sha256=' + createHmac('sha256', 's').update('1700000000.{"a":1}').digest('hex');
    expect(await signWebhook('{"a":1}', 1700000000, 's')).toBe(expected);
  });
  it('signs preview cookies that expire', async () => {
    const token = await createPreviewToken('s', 60);
    expect(await verifyPreviewToken(token, 's')).toBe(true);
    expect(await verifyPreviewToken(token, 'other')).toBe(false);
    expect(await verifyPreviewToken(token, 's', Date.now() + 120_000)).toBe(false);
    expect(await verifyPreviewToken('123.abc', 's')).toBe(false);
  });
  it('only redirects to local paths', () => {
    expect(safeRedirectPath('/a?b=1')).toBe('/a?b=1');
    expect(safeRedirectPath('//evil.example')).toBe('/');
    expect(safeRedirectPath('https://evil.example')).toBe('/');
  });
});

describe('seo helpers', () => {
  it('rewrites the base URL in blocks and text', () => {
    const seo = { canonical: 'https://a.example/x', json_ld: [{ url: 'https://a.example/' }], other: 'https://b.example/' };
    expect(rewriteOrigin(seo, 'https://a.example', 'http://localhost:4200')).toEqual({
      canonical: 'http://localhost:4200/x',
      json_ld: [{ url: 'http://localhost:4200/' }],
      other: 'https://b.example/',
    });
    expect(rewriteText('Sitemap: https://a.example/sitemap.xml', 'https://a.example', 'http://l')).toBe('Sitemap: http://l/sitemap.xml');
  });
  it('builds a listing seo block from site settings', () => {
    const seo = listingSeo({ name: 'Site', base_url: 'https://a.example', title_separator: ' · ', default_og_image: 'https://a.example/og.png' }, { title: 'Journal', path: '/journal', locale: 'en' });
    expect(seo.title).toBe('Journal · Site');
    expect(seo.canonical).toBe('https://a.example/journal');
    expect(seo.open_graph?.image).toBe('https://a.example/og.png');
    expect(seo.json_ld?.map((n) => n['@type'])).toEqual(['WebSite', 'CollectionPage']);
  });
  it('lazy-loads all but the first image in rich text', () => {
    expect(lazyImages('<img src="a"><p></p><img src="b">')).toBe('<img decoding="async" src="a"><p></p><img loading="lazy" decoding="async" src="b">');
  });
});

describe('schema-driven fields', () => {
  const lookup: Lookup = {
    items: (key) => (key === 'faqs' ? [{ question: 'Q?', answer: '<p>A</p>', slug: 'q', meta: { id: 3 } }] : undefined),
    pages: () => [{ slug: 'g', page_type: 'guide', fields: { summary: 'S' }, seo: { json_ld: [{ '@id': 'x#main', name: 'Guide G' }] } }],
    media: (url) => (url === 'https://m/a.jpg' ? { width: 800, height: 600 } : undefined),
    collection: (key) => (key === 'faqs' ? { fields: [{ key: 'question', type: 'short_text' }, { key: 'answer', type: 'wysiwyg' }], seo: { url_pattern: '/faq#{fields.slug}' } } : undefined),
    pageType: () => ({ fields: [{ key: 'summary', type: 'long_text' }], seo: { url_pattern: '/guides/{slug}' } }),
    locale: 'en',
    defaultLocale: 'en',
    locales: ['en'],
  };
  const defs = [
    { key: 'title', type: 'short_text' },
    { key: 'photo', type: 'media' },
    { key: 'photo_alt', type: 'short_text' },
    { key: 'price', type: 'number' },
    { key: 'kind', type: 'dropdown', options: ['single-origin'] },
    { key: 'live', type: 'boolean' },
    { key: 'opens', type: 'date' },
    { key: 'body', type: 'wysiwyg' },
    { key: 'faqs', type: 'reference', reference_type: 'collection', collection_key: 'faqs', multiple: true },
    { key: 'guide', type: 'reference', reference_type: 'page', page_type: 'guide' },
    { key: 'steps', type: 'repeater', fields: [{ key: 'text', type: 'long_text' }] },
    { key: 'website_url', type: 'short_text' },
  ] as const;
  it('resolves media, collection ids and page paths', () => {
    const fields = resolveFields(
      { photo: 'https://m/a.jpg', photo_alt: 'Alt', faqs: [3, 99], guide: '/v2/pages/guide/g/' },
      defs as any,
      lookup,
      undefined
    );
    expect(fields.photo).toEqual({ src: 'https://m/a.jpg', alt: 'Alt', width: 800, height: 600 });
    expect(fields.faqs).toHaveLength(1);
    expect(fields.faqs[0].__anchor).toBe('q');
    expect(fields.faqs[0].__card.href).toBe('/faq#q');
    expect(fields.guide.__card).toMatchObject({ title: 'Guide G', href: '/guides/g', summary: 'S' });
  });
  it('describes every field type for the generic renderer', () => {
    const fields = resolveFields(
      { title: 'T', photo: 'https://m/a.jpg', photo_alt: 'Alt', price: 1200, kind: 'single-origin', live: true, opens: '2026-05-01', body: '<p>x</p>', faqs: [3], steps: [{ text: 'one' }], website_url: 'https://x.example' },
      defs as any,
      lookup,
      undefined
    );
    const views = describeFields(fields, defs as any, lookup);
    const byKey = Object.fromEntries(views.map((v) => [v.key, v]));
    expect(byKey.title).toMatchObject({ type: 'text', text: 'T' });
    expect(byKey.photo).toMatchObject({ type: 'image' });
    expect(byKey.photo_alt).toBeUndefined();
    expect(byKey.price).toMatchObject({ type: 'text', text: '1,200' });
    expect(byKey.kind).toMatchObject({ text: 'Single origin' });
    expect(byKey.live).toMatchObject({ text: 'Yes' });
    expect(byKey.opens).toMatchObject({ text: 'May 1, 2026' });
    expect(byKey.body).toMatchObject({ type: 'html' });
    expect(byKey.faqs).toMatchObject({ type: 'cards' });
    expect(byKey.steps).toMatchObject({ type: 'list', ordered: true });
    expect(byKey.website_url).toMatchObject({ type: 'link', href: 'https://x.example' });
    // The link says what it is for, not the field's name ("Website URL" → "Website")
    expect((byKey.website_url as { text: string }).text).not.toMatch(/url$/i);
  });
  it('titles pages and cards', () => {
    expect(pageTitle({ slug: 'about-us', fields: {} })).toBe('About us');
    expect(pageTitle({ slug: 'x', seo: { json_ld: [{ '@id': 'u#main', name: 'From JSON-LD' }] } })).toBe('From JSON-LD');
    expect(cardFor({ name: 'N', summary: '<p>Hello</p>' }, '/n', lookup)).toMatchObject({ title: 'N', summary: 'Hello', href: '/n' });
  });
});

describe('SwrCache', () => {
  it('serves fresh, then stale while refreshing, and purges', async () => {
    const cache = new SwrCache(100, 1000);
    let n = 0;
    const load = async () => ++n;
    expect(await cache.get('k', load, 0)).toBe(1);
    expect(await cache.get('k', load, 50)).toBe(1);
    expect(await cache.get('k', load, 500)).toBe(1); // stale: served, refresh started
    cache.purge();
    expect(await cache.get('k', load)).toBeGreaterThan(1);
  });

  it('caps an entry\'s fresh and stale-serving life with maxAge (banners_next_change_at, spec 061)', async () => {
    const cache = new SwrCache(100, 1000);
    let n = 0;
    const load = async () => ({ n: ++n });
    const maxAge = () => 30;
    expect(await cache.get('k', load, 0, maxAge)).toEqual({ n: 1 });
    expect(await cache.get('k', load, 29, maxAge)).toEqual({ n: 1 });
    // Past the cap: neither fresh nor served stale, fetched again before answering
    expect(await cache.get('k', load, 30, maxAge)).toEqual({ n: 2 });
    // A cap longer than ttl + stale changes nothing
    const long = new SwrCache(100, 1000);
    await long.get('k', load, 0, () => 10_000);
    expect(await long.get('k', load, 500, () => 10_000)).toEqual({ n: 3 }); // stale, refresh started
    await new Promise((r) => setTimeout(r, 0));
    expect(await long.get('k', load, 1_200, () => 10_000)).toEqual({ n: 4 });
  });

  it('caps the stale window too when the cap falls inside it', async () => {
    const cache = new SwrCache(100, 1000);
    let n = 0;
    const load = async () => ++n;
    await cache.get('k', load, 0, () => 300);
    expect(await cache.get('k', load, 200, () => 300)).toBe(1); // stale within the cap: served
    await new Promise((r) => setTimeout(r, 0));
    expect(await cache.get('k', load, 250, () => 300)).toBe(2); // the background refresh landed
    expect(await cache.get('k', load, 10_000, () => 300)).toBe(3);
  });
});
