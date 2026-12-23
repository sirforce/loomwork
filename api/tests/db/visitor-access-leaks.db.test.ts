/**
 * Spec 073: restricted content is not there for a reader without a matching claim, by any route.
 *
 * The first test asks every route a read key may call. A route that is not in REQUESTS or WRITE_ONLY fails it:
 * someone adding a delivery route has to say here what it is asked, and it is then checked like the rest.
 */
import { describe, it, expect, beforeAll, beforeEach, afterAll } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { buildApp } from '../../src/app.js';
import { prisma } from '../../src/shared/database/client.js';
import { routeGuards } from '../../src/shared/http/route-inventory.js';
import { createAccessFixture, type AccessFixture } from './fixtures.js';
import { signVisitorClaims } from '../../src/modules/visitor-access/claims.js';
import { visitorSecrets } from '../../src/modules/visitor-access/secrets.js';
import { reconcileShareCards } from '../../src/modules/share-cards/reconcile.js';
import { memoryStorage } from './fixtures.js';

// In the title, the text, a field and the slug of every restricted item, and nowhere else
const MARK = 'xqzmarkxqz';
const has = (body: string) => body.toLowerCase().includes(MARK);

let app: FastifyInstance;
let fx: AccessFixture;
let secret: string;
let org: string;

const claims = (tags: string[], over: Record<string, unknown> = {}) => {
  const now = Math.floor(Date.now() / 1000);
  return signVisitorClaims({ sub: 'visitor-1', access: tags, aud: fx.env.aDev.externalId, iat: now - 5, exp: now + 600, ...over }, secret);
};
type Who = 'read' | 'write' | { tags: string[] };
const get = (url: string, who: Who = 'read') =>
  app.inject({
    method: 'GET',
    url,
    headers: {
      authorization: `Bearer ${who === 'write' ? fx.env.aDev.write : fx.env.aDev.read}`,
      ...(typeof who === 'object' && { 'x-loomwork-visitor-claims': claims(who.tags) }),
    },
  });
const post = (url: string, payload: unknown, who: Who = 'read') =>
  app.inject({ method: 'POST', url, payload: payload as object, headers: { authorization: `Bearer ${fx.env.aDev.read}`, ...(typeof who === 'object' && { 'x-loomwork-visitor-claims': claims(who.tags) }) } });
const json = async (url: string, who: Who = 'read') => (await get(url, who)).json();

let n = 0;
async function page(slug: string, typeId: string | null, fields: Record<string, unknown>, access: string[] | null, status: 'PUBLISHED' | 'DRAFT' = 'PUBLISHED') {
  return prisma.page.create({
    data: {
      organizationId: org, slug, status, publishedAt: new Date(Date.now() - 1000 * ++n), pageTypeId: typeId,
      ...(access && { accessMode: 'RESTRICTED' as const, accessTags: access }),
      versions: { create: [{ locale: 'en', versionNumber: 1, status, isDraft: status !== 'PUBLISHED', title: String(fields.name ?? slug), fields: fields as object }] },
    },
  });
}
async function item(collectionId: string, numericId: number, fields: Record<string, unknown>, access: string[] | null) {
  return prisma.collectionItem.create({
    data: {
      organizationId: org, collectionId, numericId, status: 'PUBLISHED', publishedAt: new Date(),
      ...(access && { accessMode: 'RESTRICTED' as const, accessTags: access }),
      versions: { create: [{ locale: 'en', versionNumber: 1, status: 'PUBLISHED', isDraft: false, fields: fields as object }] },
    },
  });
}
const ids: Record<string, string> = {};

beforeAll(async () => {
  app = await buildApp({ logger: false });
  await app.ready();
});

// The database is emptied before every test: the world is built again each time
beforeEach(async () => {
  n = 0;
  fx = await createAccessFixture();
  org = fx.env.aDev.id;
  secret = (await visitorSecrets.create(org)).signing_secret;
  const key = fx.bearer(fx.env.aDev.write);
  expect((await app.inject({ method: 'PUT', url: '/v2/admin/seo/site/', headers: key, payload: { name: 'Harbor', base_url: 'https://harbor.example', noindex: false } })).statusCode).toBe(200);

  // --- Collections: FAQ (members' answers), and the shop
  const faq = await prisma.collection.create({
    data: { organizationId: org, name: 'FAQ', key: 'faq', schema: { fields: [{ key: 'question', name: 'Question', type: 'short_text' }, { key: 'answer', name: 'Answer', type: 'long_text' }, { key: 'see_also', name: 'See also', type: 'reference', reference_type: 'collection', collection_key: 'faq' }], seo: { url_pattern: '/faq/{id}' } } },
  });
  await item(faq.id, 1, { question: 'Opening hours?', answer: 'Nine to five.', see_also: [2, 3] }, null);
  await item(faq.id, 2, { question: `Members ${MARK} question`, answer: `The ${MARK} answer`, see_also: [1] }, ['members']);
  await item(faq.id, 3, { question: 'Parking?', answer: 'Behind the building.', see_also: 2 }, null);

  expect((await app.inject({ method: 'POST', url: '/v2/admin/commerce/catalog/install/', headers: key, payload: {} })).statusCode).toBe(200);
  const products = await prisma.collection.findUniqueOrThrow({ where: { key_organizationId: { key: 'products', organizationId: org } } });
  // Item numbers are per environment, not per collection
  await item(products.id, 11, { title: 'Kettle', slug: 'kettle', related: [12], variants: [{ sku: 'KETTLE-1', price: 6500, currency: 'USD' }] }, null);
  await item(products.id, 12, { title: `Members ${MARK} roast`, slug: `${MARK}-roast`, summary: `Only ${MARK}`, variants: [{ sku: 'SECRET-SKU-1', title: `${MARK} bag`, price: 2000, currency: 'USD' }] }, ['members']);

  // --- Pages: a type with every kind of reference field
  await prisma.component.create({ data: { organizationId: org, key: 'hero', fields: [] } });
  const guide = await prisma.pageType.create({
    data: {
      organizationId: org, name: 'Guide', slug: 'guide',
      schema: {
        fields: [
          { key: 'name', name: 'Name', type: 'short_text' },
          { key: 'body', name: 'Body', type: 'long_text' },
          { key: 'next', name: 'Next', type: 'reference' },
          { key: 'more', name: 'More', type: 'reference' },
          { key: 'answers', name: 'Answers', type: 'reference', reference_type: 'collection', collection_key: 'faq' },
          { key: 'rows', name: 'Rows', type: 'repeater', fields: [{ key: 'link', name: 'Link', type: 'reference' }, { key: 'answer', name: 'Answer', type: 'reference', reference_type: 'collection', collection_key: 'faq' }] },
          { key: 'blocks', name: 'Blocks', type: 'component_picker' },
        ],
        components: { teaser: { fields: [{ key: 'target', name: 'Target', type: 'reference' }] } },
        seo: { url_pattern: '/guides/{slug}' },
      },
    },
  });
  const secretPath = `/v2/pages/guide/${MARK}-guide/`;
  ids.open = (await page('open-guide', guide.id, {
    name: 'Open guide', body: 'For everyone',
    next: secretPath,
    more: ['/v2/pages/guide/second-guide/', secretPath],
    answers: [1, 2],
    rows: [{ link: secretPath, answer: 2 }, { link: '/v2/pages/guide/second-guide/', answer: 1 }],
    blocks: [{ type: 'teaser', fields: { target: secretPath } }],
    loose: { anywhere: secretPath, list: [secretPath, 'kept'] },
  }, null)).id;
  // A public page that reaches the restricted one only through another public page
  await page('second-guide', guide.id, { name: 'Second guide', body: 'Also for everyone', next: secretPath, answers: [2] }, null);
  await page('outer-guide', guide.id, { name: 'Outer guide', body: 'Points at the second', next: '/v2/pages/guide/second-guide/' }, null);
  ids.secret = (await page(`${MARK}-guide`, guide.id, { name: `Members ${MARK} guide`, body: `The ${MARK} text`, next: '/v2/pages/guide/open-guide/' }, ['members'])).id;
  await page(`${MARK}-gold`, guide.id, { name: `Gold ${MARK} guide`, body: `Gold ${MARK}` }, ['gold']);
  await page(`${MARK}-nobody`, guide.id, { name: `Nobody ${MARK}`, body: `No tags ${MARK}` }, []);
  await page(`${MARK}-single`, null, { name: `Single ${MARK}`, body: `Single ${MARK}` }, ['members']);

  // --- Docs (spec 075): a published version with a public page, a restricted one, and a public page under it
  const docs = await prisma.docWorkspace.create({ data: { organizationId: org, key: 'handbook', name: 'Handbook' } });
  const docVersion = await prisma.docVersion.create({ data: { workspaceId: docs.id, label: '1.0', status: 'PUBLISHED', isLatest: true, publishedAt: new Date() } });
  const doc = async (docSlug: string, title: string, access: string[] | null, parent: string | null, order: number) =>
    (await prisma.page.update({ where: { id: (await page(`doc-v1-${docSlug}`, null, { title, body: `<p>${title} text</p>`, summary: `${title} summary` }, access)).id }, data: { docVersionId: docVersion.id, docSlug, docParentId: parent, docOrder: order } })).id;
  await doc('welcome', 'Welcome', null, null, 0);
  const hidden = await doc(`${MARK}-internals`, `Internals ${MARK}`, ['members'], null, 1);
  await doc(`${MARK}-under`, `Under ${MARK}`, null, hidden, 0);
  await doc('after', 'After', null, null, 2);

  // --- Posts: a restricted one between two public ones
  const author = await prisma.author.create({ data: { organizationId: org, slug: 'ada', firstName: 'Ada', lastName: 'L', email: 'ada@example.com' } });
  const category = await prisma.category.create({ data: { organizationId: org, slug: 'news', name: 'News' } });
  const tag = await prisma.tag.create({ data: { organizationId: org, slug: 'tips', name: 'Tips' } });
  const postRow = (slug: string, title: string, days: number, access: string[] | null) =>
    prisma.post.create({
      data: {
        organizationId: org, slug, status: 'PUBLISHED', publishedAt: new Date(Date.UTC(2026, 0, days)), authorId: author.id,
        ...(access && { accessMode: 'RESTRICTED' as const, accessTags: access }),
        categories: { create: [{ categoryId: category.id }] },
        tags: { create: [{ tagId: tag.id }] },
        versions: { create: [{ locale: 'en', versionNumber: 1, status: 'PUBLISHED', isDraft: false, title, body: `<p>${title} body words</p>`, summary: `${title} summary` }] },
      },
    });
  await postRow('first-post', 'First post', 1, null);
  ids.post = (await postRow(`${MARK}-post`, `Members ${MARK} post`, 2, ['members'])).id;
  await postRow('third-post', 'Third post', 3, null);
});
afterAll(async () => app.close());

// What each route a read key may call is asked. `{…}` values are filled in below.
const REQUESTS: Record<string, string[]> = {
  '/v2/pages/search/': [`/v2/pages/search/?query=${MARK}`, '/v2/pages/search/?query=guide', '/v2/pages/search/?query=guide&page_type=guide', `/v2/pages/search/?query=${MARK}&page_type=*`],
  '/v2/pages/:pageType/': ['/v2/pages/guide/', '/v2/pages/guide/?levels=3', '/v2/pages/*/', `/v2/pages/guide/?fields.name=Members ${MARK} guide`, '/v2/pages/guide/?order=fields.name', '/v2/pages/guide/?page_size=1&page=2', '/v2/pages/guide/?locale=fr'],
  '/v2/pages/:pageType/:slug/': [
    `/v2/pages/guide/${MARK}-guide/`, `/v2/pages/guide/${MARK}-guide/?format=md`, `/v2/pages/guide/${MARK}-gold/`, `/v2/pages/guide/${MARK}-nobody/`, `/v2/pages/*/${MARK}-single/`, `/v2/pages/guide/${MARK}-guide/?locale=fr`,
    '/v2/pages/guide/open-guide/', '/v2/pages/guide/open-guide/?levels=1', '/v2/pages/guide/open-guide/?levels=5', '/v2/pages/guide/open-guide/?format=md', '/v2/pages/guide/outer-guide/?levels=5',
  ],
  '/v2/posts/search/': [`/v2/posts/search/?query=${MARK}`, '/v2/posts/search/?query=post', '/v2/posts/search/?query=body'],
  '/v2/posts/': ['/v2/posts/', '/v2/posts/?author_slug=ada', '/v2/posts/?category_slug=news', '/v2/posts/?tag_slug=tips', '/v2/posts/?exclude_body=true&page_size=1&page=2'],
  '/v2/posts/:slug/': [`/v2/posts/${MARK}-post/`, `/v2/posts/${MARK}-post/?format=md`, '/v2/posts/first-post/', '/v2/posts/third-post/', '/v2/posts/first-post/?format=md'],
  '/v2/authors/': ['/v2/authors/', '/v2/authors/?include=recent_posts'],
  '/v2/authors/:slug/': ['/v2/authors/ada/?include=recent_posts'],
  '/v2/categories/': ['/v2/categories/?include=recent_posts'],
  '/v2/categories/:slug/': ['/v2/categories/news/?include=recent_posts'],
  '/v2/tags/': ['/v2/tags/?include=recent_posts'],
  '/v2/tags/:slug/': ['/v2/tags/tips/?include=recent_posts'],
  '/v2/content/': ['/v2/content/?keys=faq,products', '/v2/content/?keys=faq&levels=3'],
  '/v2/content/:collectionKey/': ['/v2/content/faq/', '/v2/content/faq/?levels=1', '/v2/content/faq/?levels=5', '/v2/content/products/', `/v2/content/faq/?fields.question=Members ${MARK} question`, '/v2/content/faq/?order=fields.question', '/v2/content/faq/?page_size=1&page=2'],
  '/v2/feeds/rss/': ['/v2/feeds/rss/', '/v2/feeds/rss/?category=news', '/v2/feeds/rss/?tag=tips'],
  '/v2/feeds/atom/': ['/v2/feeds/atom/'],
  '/v2/feeds/sitemap/': ['/v2/feeds/sitemap/'],
  '/v2/seo/site/': ['/v2/seo/site/'],
  '/v2/seo/robots.txt': ['/v2/seo/robots.txt'],
  '/v2/seo/llms.txt': ['/v2/seo/llms.txt'],
  '/v2/seo/llms-full.txt': ['/v2/seo/llms-full.txt'],
  '/v2/seo/sitemap.xml': ['/v2/seo/sitemap.xml'],
  '/v2/seo/sitemaps/:file': ['/v2/seo/sitemaps/pages.xml', '/v2/seo/sitemaps/posts.xml', '/v2/seo/sitemaps/faq.xml', '/v2/seo/sitemaps/products.xml'],
  '/v2/seo/redirects/': ['/v2/seo/redirects/', `/v2/seo/redirects/?path=/guides/${MARK}-guide`],
  '/v2/commerce/products/': ['/v2/commerce/products/', `/v2/commerce/products/?q=${MARK}`],
  '/v2/commerce/products/:slug/': [`/v2/commerce/products/${MARK}-roast/`, '/v2/commerce/products/kettle/'],
  '/v2/commerce/orders/:id/status/': ['/v2/commerce/orders/nope/status/?token=x'],
  '/v2/docs/': ['/v2/docs/'],
  '/v2/docs/:workspace/': ['/v2/docs/handbook/'],
  '/v2/docs/:workspace/:version/': ['/v2/docs/handbook/1.0/', '/v2/docs/handbook/latest/', '/v2/docs/handbook/latest/?locale=en'],
  '/v2/docs/:workspace/:version/*': [
    '/v2/docs/handbook/1.0/welcome/', '/v2/docs/handbook/latest/after/', `/v2/docs/handbook/1.0/${MARK}-internals/`, `/v2/docs/handbook/latest/${MARK}-internals/${MARK}-under/`, `/v2/docs/handbook/1.0/${MARK}-under/`,
    `/v2/pages/*/doc-v1-${MARK}-internals/`, '/v2/pages/*/doc-v1-welcome/',
  ],
  '/v2/media/': ['/v2/media/'],
  '/v2/media/:id/': ['/v2/media/nope/'],
  '/v2/media/:id/transform': ['/v2/media/nope/transform?w=10'],
  '/v2/forms/:form/': ['/v2/forms/nope/'],
  '/v2/forms/:form/drafts/:token/': ['/v2/forms/nope/drafts/nope/'],
  // The content model: a read key may read it (the clients and the codegen do)
  '/v2/admin/page-types/': ['/v2/admin/page-types/'],
  '/v2/admin/page-types/:id': ['/v2/admin/page-types/{guideType}'],
  '/v2/admin/components/': ['/v2/admin/components/'],
  '/v2/admin/components/:key/': ['/v2/admin/components/{component}'],
  '/v2/admin/collections/': ['/v2/admin/collections/'],
  '/v2/admin/collections/:id': ['/v2/admin/collections/{faq}'],
};

describe('every route a read key may call', () => {
  const list = <T>(v: T | T[]): T[] => (Array.isArray(v) ? v : [v]);
  const all = () =>
    app.routeInventory
      .flatMap((route) => list(route.method).map((method) => ({ method, url: route.url, guards: routeGuards(route) })))
      // Admin routes too: a few of them take a read key
      .filter((r) => r.method === 'GET' && (r.guards.includes('api-key') || r.guards.includes('admin')));
  const filled = async (url: string) => {
    const guideType = await prisma.pageType.findFirstOrThrow({ where: { organizationId: org, slug: 'guide' } });
    const faq = await prisma.collection.findFirstOrThrow({ where: { organizationId: org, key: 'faq' } });
    return url.replace('{guideType}', guideType.id).replace('{faq}', faq.id).replace('{component}', 'hero');
  };
  const sample = (url: string) => url.replace(/:([A-Za-z]+)/g, (_m, name: string) => (name === 'contentType' ? 'page' : name === 'versionNumber' || name === 'number' ? '1' : 'nope')) + (url.endsWith('/versions/compare/') ? '?from=1&to=2' : '');

  it('is known here: each is asked something below, or needs a write key', async () => {
    const undecided: string[] = [];
    let writeOnly = 0;
    for (const route of all()) {
      if (REQUESTS[route.url]) continue;
      const res = await get(sample(route.url));
      // A read key is turned away before anything is read
      if (res.statusCode === 403) writeOnly++;
      else undecided.push(`${route.url} (${res.statusCode})`);
    }
    expect(undecided, 'a GET route a read key may call is not in REQUESTS: add it, with requests that would show a restricted item').toEqual([]);
    expect(writeOnly).toBeGreaterThan(20);
    expect(Object.keys(REQUESTS).filter((url) => !all().some((r) => r.url === url)), 'in REQUESTS but not a route a key is needed for').toEqual([]);
  });

  it.each([
    ['a read key', 'read' as Who],
    ['a write key without preview', 'write' as Who],
    ['a visitor with no tags', { tags: [] } as Who],
    ['a visitor with another tag', { tags: ['silver'] } as Who],
  ])('says nothing of restricted items to %s', async (_name, who) => {
    const leaks: string[] = [];
    let asked = 0;
    for (const urls of Object.values(REQUESTS)) {
      for (const raw of urls) {
        const url = await filled(raw);
        const res = await get(url, who);
        asked++;
        expect(res.statusCode, `${url}: ${res.body.slice(0, 200)}`).toBeLessThan(500);
        // The request repeats what was asked in some error texts; what counts is content
        const body = res.statusCode >= 400 && decodeURIComponent(url).toLowerCase().includes(MARK) ? '' : res.body;
        if (has(body) || has(JSON.stringify(res.headers))) leaks.push(`${url} → ${body.slice(Math.max(0, body.toLowerCase().indexOf(MARK) - 80), body.toLowerCase().indexOf(MARK) + 60)}`);
      }
    }
    expect(leaks).toEqual([]);
    expect(asked).toBeGreaterThan(80);
  });

  it('and the test can tell: a member is shown them where a member should be', async () => {
    const member: Who = { tags: ['members'] };
    for (const url of [`/v2/pages/guide/${MARK}-guide/`, '/v2/pages/guide/', `/v2/pages/search/?query=${MARK}`, `/v2/posts/${MARK}-post/`, '/v2/posts/', `/v2/posts/search/?query=${MARK}`, '/v2/content/faq/', '/v2/pages/guide/open-guide/?levels=2', '/v2/authors/ada/?include=recent_posts', '/v2/categories/news/?include=recent_posts', '/v2/tags/tips/?include=recent_posts', '/v2/posts/first-post/', '/v2/commerce/products/', `/v2/commerce/products/${MARK}-roast/`, '/v2/commerce/products/kettle/', `/v2/pages/*/${MARK}-single/`, `/v2/pages/guide/${MARK}-guide/?format=md`]) {
      const res = await get(url, member);
      expect(res.statusCode, url).toBe(200);
      expect(has(res.body), `${url} shows a member the restricted item`).toBe(true);
    }
    // Preview with a write key sees everything, as it did
    expect(has((await get('/v2/pages/guide/?preview=1', 'write')).body)).toBe(true);
    expect((await get(`/v2/pages/guide/${MARK}-nobody/?preview=1`, 'write')).statusCode).toBe(200);
  });

  it('feeds, sitemaps and llms.txt hold no restricted item even for a member: they are written for anyone', async () => {
    for (const url of ['/v2/feeds/rss/', '/v2/feeds/atom/', '/v2/feeds/sitemap/', '/v2/seo/sitemap.xml', '/v2/seo/sitemaps/pages.xml', '/v2/seo/sitemaps/posts.xml', '/v2/seo/sitemaps/faq.xml', '/v2/seo/llms.txt', '/v2/seo/llms-full.txt']) {
      const res = await get(url, { tags: ['members', 'gold'] });
      expect(res.statusCode, url).toBe(200);
      expect(has(res.body), url).toBe(false);
    }
    // And they do hold the public ones
    expect((await get('/v2/seo/sitemaps/pages.xml')).body).toContain('/guides/open-guide');
    expect((await get('/v2/feeds/rss/')).body).toContain('First post');
  });

  it('the two commerce routes that answer a POST with content', async () => {
    const cart = { lines: [{ sku: 'SECRET-SKU-1', quantity: 1 }, { sku: 'KETTLE-1', quantity: 1 }] };
    const quote = await post('/v2/commerce/quote/', cart);
    expect(has(quote.body)).toBe(false);
    // The same answer as for a SKU that never existed
    const never = await post('/v2/commerce/quote/', { lines: [{ sku: 'NEVER-WAS-1', quantity: 1 }, { sku: 'KETTLE-1', quantity: 1 }] });
    expect(quote.statusCode).toBe(never.statusCode);
    expect(quote.body.replaceAll('SECRET-SKU-1', 'NEVER-WAS-1')).toBe(never.body);
    const checkout = await post('/v2/commerce/checkout/', { provider: 'stripe', ...cart, success_url: 'https://shop.test/ok', cancel_url: 'https://shop.test/no', email: 'ada@example.com' });
    expect(checkout.statusCode).toBeGreaterThanOrEqual(400);
    expect(has(checkout.body)).toBe(false);
    // A member is quoted it
    const mine = await post('/v2/commerce/quote/', { lines: [{ sku: 'SECRET-SKU-1', quantity: 1 }] }, { tags: ['members'] });
    expect(has(mine.body)).toBe(true);
  });
});

describe('not found means not found', () => {
  it('a restricted address answers exactly as one that never existed', async () => {
    for (const [there, never] of [
      [`/v2/pages/guide/${MARK}-guide/`, '/v2/pages/guide/never-existed/'],
      [`/v2/pages/guide/${MARK}-guide/?format=md`, '/v2/pages/guide/never-existed/?format=md'],
      [`/v2/pages/*/${MARK}-single/`, '/v2/pages/*/never-existed/'],
      [`/v2/posts/${MARK}-post/`, '/v2/posts/never-existed/'],
      [`/v2/commerce/products/${MARK}-roast/`, '/v2/commerce/products/never-existed/'],
    ] as const) {
      const a = await get(there);
      const b = await get(never);
      expect(a.statusCode, there).toBe(404);
      expect(b.statusCode).toBe(404);
      const slug = (u: string) => u.split('?')[0]!.split('/').filter(Boolean).pop()!;
      expect(a.body.replaceAll(slug(there), 'X'), there).toBe(b.body.replaceAll(slug(never), 'X'));
      expect(a.headers['content-type']).toBe(b.headers['content-type']);
    }
  });

  it('counts and pages are of what the reader may read', async () => {
    const pub = await json('/v2/pages/guide/');
    expect(pub.meta.count).toBe(3);
    expect(pub.data.map((p: { slug: string }) => p.slug).sort()).toEqual(['open-guide', 'outer-guide', 'second-guide']);
    expect((await json('/v2/pages/guide/', { tags: ['members'] })).meta.count).toBe(4);
    expect((await json('/v2/pages/guide/', { tags: ['gold'] })).meta.count).toBe(4);
    expect((await json('/v2/pages/guide/', { tags: ['members', 'gold'] })).meta.count).toBe(5);
    expect((await json('/v2/pages/guide/?preview=1', 'write')).meta.count).toBe(6);
    // Paging through the public list never lands on a gap
    const seen: string[] = [];
    for (let p = 1; p; ) {
      const res = await json(`/v2/pages/guide/?page_size=1&page=${p}`);
      seen.push(...res.data.map((d: { slug: string }) => d.slug));
      expect(res.data).toHaveLength(1);
      p = res.meta.next_page;
    }
    expect(seen.sort()).toEqual(['open-guide', 'outer-guide', 'second-guide']);
    // In-memory paths (a field filter, a field sort) count the same way
    expect((await json('/v2/pages/guide/?order=fields.name')).meta.count).toBe(3);
    expect((await json(`/v2/pages/guide/?fields.name=Members ${MARK} guide`)).meta.count).toBe(0);

    expect((await json('/v2/posts/')).meta.count).toBe(2);
    expect((await json('/v2/posts/', { tags: ['members'] })).meta.count).toBe(3);
    expect((await json('/v2/content/faq/')).meta.count).toBe(2);
    expect((await json('/v2/content/faq/', { tags: ['members'] })).meta.count).toBe(3);
    expect((await json('/v2/commerce/products/')).meta.count).toBe(1);
    expect((await json('/v2/commerce/products/', { tags: ['members'] })).meta.count).toBe(2);
  });

  it('search, filters and sorting never work on what a reader is not shown', async () => {
    // Public pages hold a reference to the restricted page: its address, slug included, is in their stored fields
    const hit = async (url: string, who: Who = 'read') => { const r = await json(url, who); return { count: r.meta.count as number, slugs: (r.data as Array<{ slug: string }>).map((d) => d.slug).sort(), next: r.meta.next_page }; };
    for (const query of [MARK, `/v2/pages/guide/${MARK.slice(0, 3)}`, `${MARK}-guide`, '/v2/pages/guide/x']) {
      expect(await hit(`/v2/pages/search/?query=${encodeURIComponent(query)}`), query).toEqual({ count: 0, slugs: [], next: null });
      expect((await hit(`/v2/pages/search/?query=${encodeURIComponent(query)}&page_size=1`)).next, query).toBeNull();
    }
    // A reference a reader can see still finds the page, and so does its own text
    expect((await hit('/v2/pages/search/?query=second-guide')).slugs).toEqual(['open-guide', 'outer-guide']);
    expect((await hit('/v2/pages/search/?query=everyone')).slugs).toEqual(['open-guide', 'second-guide']);
    // A member finds by it
    expect((await hit(`/v2/pages/search/?query=${MARK}-guide`, { tags: ['members'] })).slugs).toEqual(expect.arrayContaining(['open-guide', 'second-guide']));

    // Filtering by a field's stored value: a guess at the hidden address finds nothing
    const secretPath = `/v2/pages/guide/${MARK}-guide/`;
    expect(await hit(`/v2/pages/guide/?fields.next=${encodeURIComponent(secretPath)}`)).toEqual({ count: 0, slugs: [], next: null });
    expect((await hit(`/v2/pages/guide/?fields.next=${encodeURIComponent(secretPath)}`, { tags: ['members'] })).count).toBe(2);
    expect((await hit(`/v2/pages/guide/?fields.next=${encodeURIComponent('/v2/pages/guide/second-guide/')}`)).slugs).toEqual(['outer-guide']);
    expect((await json('/v2/content/faq/?fields.see_also=2')).meta.count).toBe(0);
    // Sorting by a reference field treats the hidden value as absent: the pages with one sort with those without
    const order = (await json('/v2/pages/guide/?order=fields.next')).data.map((d: { slug: string; fields: { next: unknown } }) => [d.slug, d.fields.next]);
    expect(order.filter(([, next]: [string, unknown]) => next === null).map(([slug]: [string]) => slug).sort()).toEqual(['open-guide', 'second-guide']);
    expect(order[order.length - 1][0]).toBe('outer-guide');
  });

  it('a post\'s neighbours skip the restricted one', async () => {
    const first = (await json('/v2/posts/first-post/')).meta;
    expect(first.next_post?.slug ?? first.previous_post?.slug).toBe('third-post');
    const third = (await json('/v2/posts/third-post/')).meta;
    expect(third.previous_post?.slug ?? third.next_post?.slug).toBe('first-post');
    const member = (await json('/v2/posts/first-post/', { tags: ['members'] })).meta;
    expect(member.next_post?.slug ?? member.previous_post?.slug).toBe(`${MARK}-post`);
  });

  it('the content model tells a read key how many it could list, a write key how many there are', async () => {
    const count = async (who: Who) => (await json('/v2/admin/collections/', who)).data.find((c: { key: string }) => c.key === 'faq').item_count;
    expect(await count('read')).toBe(2);
    expect(await count({ tags: ['members'] })).toBe(3);
    expect(await count('write')).toBe(3);
    const pages = async (who: Who) => (await json('/v2/admin/page-types/', who)).data.find((c: { slug: string }) => c.slug === 'guide').page_count;
    expect(await pages('read')).toBe(3);
    expect(await pages('write')).toBe(6);
    const faq = await prisma.collection.findFirstOrThrow({ where: { organizationId: org, key: 'faq' } });
    expect((await json(`/v2/admin/collections/${faq.id}`)).data.item_count).toBe(2);
  });
});

describe('references to restricted items', () => {
  const secretPath = `/v2/pages/guide/${MARK}-guide/`;

  it.each([1, 2, 3, 5])('are taken out at levels=%i: a single one is null, one in a list is dropped', async (levels) => {
    const { fields } = (await json(`/v2/pages/guide/open-guide/?levels=${levels}`)).data;
    expect(fields.next).toBeNull();
    expect(fields.more).toHaveLength(1);
    expect(fields.answers).toHaveLength(1);
    expect(fields.rows[0]).toEqual({ link: null, answer: null });
    expect(fields.rows[1].link).not.toBeNull();
    expect(fields.blocks[0].fields.target).toBeNull();
    expect(fields.loose).toEqual({ anywhere: null, list: ['kept'] });
    if (levels === 1) {
      expect(fields.more).toEqual(['/v2/pages/guide/second-guide/']);
      expect(fields.answers).toEqual([1]);
    } else {
      expect(fields.more[0].slug).toBe('second-guide');
      // The public page embedded here has its own reference to the restricted one taken out, at any depth left
      expect(fields.more[0].fields.next).toBeNull();
      expect(fields.more[0].fields.answers).toEqual([]);
      expect(fields.answers[0].question).toBe('Opening hours?');
      expect(JSON.stringify(fields)).not.toContain(secretPath);
    }
  });

  it('through a public page in between, however deep', async () => {
    const { fields } = (await json('/v2/pages/guide/outer-guide/?levels=5')).data;
    expect(fields.next.slug).toBe('second-guide');
    expect(fields.next.fields.next).toBeNull();
  });

  it('in lists and search, which return references as stored', async () => {
    const list = (await json('/v2/pages/guide/')).data.find((p: { slug: string }) => p.slug === 'open-guide');
    expect(list.fields.next).toBeNull();
    expect(list.fields.answers).toEqual([1]);
    const found = (await json('/v2/pages/search/?query=everyone')).data.find((p: { slug: string }) => p.slug === 'open-guide');
    expect(found.fields.next).toBeNull();
    expect(found.fields.answers).toEqual([1]);
    const faq = (await json('/v2/content/faq/?levels=1')).data.faq;
    expect(faq.find((i: { meta: { id: number } }) => i.meta.id === 1).see_also).toEqual([3]);
    expect(faq.find((i: { meta: { id: number } }) => i.meta.id === 3).see_also).toBeNull();
  });

  it('are kept for a member, and for a preview read', async () => {
    const member = (await json('/v2/pages/guide/open-guide/?levels=2', { tags: ['members'] })).data.fields;
    expect(member.next.slug).toBe(`${MARK}-guide`);
    expect(member.more).toHaveLength(2);
    expect(member.answers).toHaveLength(2);
    const raw = (await json('/v2/pages/guide/open-guide/?levels=1', { tags: ['members'] })).data.fields;
    expect(raw.next).toBe(secretPath);
    const preview = (await json('/v2/pages/guide/open-guide/?levels=1&preview=1', 'write')).data.fields;
    expect(preview.next).toBe(secretPath);
    expect(preview.answers).toEqual([1, 2]);
  });

  it('a reference to an item that is only unpublished stays as it was stored, as before', async () => {
    await page('draft-guide', (await prisma.pageType.findFirstOrThrow({ where: { organizationId: org, slug: 'guide' } })).id, { name: 'Draft' }, null, 'DRAFT');
    await prisma.pageVersion.updateMany({ where: { page: { organizationId: org, slug: 'outer-guide' } }, data: { fields: { name: 'Outer guide', body: 'Points at the second', next: '/v2/pages/guide/second-guide/', more: ['/v2/pages/guide/draft-guide/', '/v2/pages/guide/gone/'] } } });
    const { fields } = (await json('/v2/pages/guide/outer-guide/?levels=2')).data;
    expect(fields.more).toEqual(['/v2/pages/guide/draft-guide/', '/v2/pages/guide/gone/']);
    await prisma.page.deleteMany({ where: { organizationId: org, slug: 'draft-guide' } });
  });
});

describe('search engines and share cards', () => {
  it('a restricted item is noindex, for the member who may read it', async () => {
    const member = (await json(`/v2/pages/guide/${MARK}-guide/`, { tags: ['members'] })).data;
    expect(member.seo.robots).toMatch(/^noindex/);
    expect(member.access).toEqual({ mode: 'restricted', tags: ['members'] });
    expect((await json('/v2/pages/guide/open-guide/')).data.seo.robots).toMatch(/^index/);
    expect((await json('/v2/pages/guide/open-guide/')).data.access).toEqual({ mode: 'public', tags: [] });
    expect((await json(`/v2/posts/${MARK}-post/`, { tags: ['members'] })).data.seo.robots).toMatch(/^noindex/);
    expect((await json('/v2/content/faq/', { tags: ['members'] })).data.faq.find((i: { meta: { id: number } }) => i.meta.id === 2).meta).toMatchObject({ access: { mode: 'restricted', tags: ['members'] }, seo: { robots: expect.stringMatching(/^noindex/) } });
  });

  it('gets no share card, and loses the one it had when it becomes restricted', async () => {
    const storage = memoryStorage();
    await reconcileShareCards(org, { storage: storage.driver as never });
    const cards = await prisma.shareCard.findMany({ where: { organizationId: org } });
    expect(cards.length).toBeGreaterThan(0);
    expect(cards.some((c) => c.resourceId === ids.secret || c.resourceId === ids.post)).toBe(false);
    expect(cards.some((c) => c.resourceId === ids.open)).toBe(true);

    await prisma.page.update({ where: { id: ids.open }, data: { accessMode: 'RESTRICTED', accessTags: ['members'] } });
    await reconcileShareCards(org, { storage: storage.driver as never });
    expect(await prisma.shareCard.count({ where: { organizationId: org, resourceId: ids.open } })).toBe(0);
    await prisma.page.update({ where: { id: ids.open }, data: { accessMode: 'PUBLIC' } });
  });
});
