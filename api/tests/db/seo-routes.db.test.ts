/**
 * Spec 039 routes against a real database: delivery seo blocks, Markdown,
 * robots.txt, llms.txt, sitemaps, redirects, site settings and the audit.
 */
import { describe, it, expect, beforeAll, afterAll, beforeEach, onTestFinished } from 'vitest';
import request from 'supertest';
import type { FastifyInstance } from 'fastify';
import { buildApp } from '../../src/app.js';
import { prisma } from '../../src/shared/database/client.js';
import { generateApiToken, hashToken } from '../../src/shared/auth/token.js';
import { createOrganization } from './fixtures.js';
import { AuditWriter, prismaAuditSink, setAuditWriter, getAuditWriter } from '../../src/shared/audit/writer.js';

const site = {
  name: 'Ember & Oak Coffee',
  base_url: 'https://emberandoak.example',
  default_og_image: 'https://cdn.example/og.jpg',
  organization: { name: 'Ember & Oak Coffee', logo: 'https://cdn.example/logo.png' },
  ai_crawlers: { GPTBot: 'allow', CCBot: 'disallow' },
  llms: { summary: 'Ember & Oak roasts coffee in small batches.', include_types: ['pages', 'posts', 'menu'] },
};

async function token(organizationId: string, type: 'READ' | 'WRITE') {
  const t = generateApiToken(type);
  await prisma.apiToken.create({ data: { name: type, token: hashToken(t), tokenPrefix: t.slice(0, 12), type, organizationId } });
  return t;
}

describe('SEO routes (database)', () => {
  let app: FastifyInstance;
  let orgId: string;
  let read: string;
  let write: string;

  beforeAll(async () => {
    app = await buildApp({ logger: false });
    await app.ready();
  });
  afterAll(async () => app.close());

  beforeEach(async () => {
    orgId = (await createOrganization('ember')).id;
    await prisma.organization.update({ where: { id: orgId }, data: { settings: { locales: ['en'], default_locale: 'en', site } } });
    read = await token(orgId, 'READ');
    write = await token(orgId, 'WRITE');

    const guide = await prisma.pageType.create({
      data: { organizationId: orgId, name: 'Guide', slug: 'guide', schema: { fields: [], seo: { url_pattern: '/guides/{slug}', sitemap: { changefreq: 'weekly', priority: 0.8 } } } },
    });
    await prisma.page.create({
      data: {
        organizationId: orgId, slug: 'cold-brew', status: 'PUBLISHED', publishedAt: new Date('2026-01-01'), pageTypeId: guide.id,
        versions: { create: [{
          locale: 'en', versionNumber: 1, status: 'PUBLISHED', isDraft: false, title: 'Cold brew',
          fields: { title: 'Cold brew', body: '<p>Steep it for <strong>12 hours</strong>. See <a href="/guides/missing">this</a>.</p>' },
          seo: { description: 'A 12-hour recipe', faq: [{ question: 'How long?', answer: '12 hours.' }], og_image: 'https://cdn.example/cb.jpg' },
        }] },
      },
    });
    await prisma.page.create({
      data: {
        organizationId: orgId, slug: 'secret', status: 'PUBLISHED', publishedAt: new Date('2026-01-01'), pageTypeId: guide.id,
        versions: { create: [{ locale: 'en', versionNumber: 1, status: 'PUBLISHED', isDraft: false, title: 'Secret', fields: { title: 'Secret' }, seo: { noindex: true } }] },
      },
    });
    await prisma.page.create({
      data: {
        organizationId: orgId, slug: 'wip', status: 'DRAFT', pageTypeId: guide.id,
        versions: { create: [{ locale: 'en', versionNumber: 1, status: 'DRAFT', isDraft: true, title: 'WIP', fields: { title: 'WIP' } }] },
      },
    });
    const author = await prisma.author.create({ data: { organizationId: orgId, slug: 'jane', firstName: 'Jane', lastName: 'Doe' } });
    await prisma.post.create({
      data: {
        organizationId: orgId, slug: 'roasting', status: 'PUBLISHED', publishedAt: new Date('2026-02-01'), authorId: author.id,
        versions: { create: [{ locale: 'en', versionNumber: 1, status: 'PUBLISHED', isDraft: false, title: 'Roasting', body: '<h2>Heat</h2><p>Roast <a href="/guides/cold-brew">well</a>.</p>', summary: 'On roasting.' }] },
      },
    });
    const menu = await prisma.collection.create({
      data: { organizationId: orgId, key: 'menu', name: 'Menu', schema: { fields: [], seo: { url_pattern: '/menu/{fields.slug}', schema_type: 'Product' } } },
    });
    await prisma.collectionItem.create({
      data: { organizationId: orgId, collectionId: menu.id, numericId: 1, status: 'PUBLISHED',
        versions: { create: [{ locale: 'en', versionNumber: 1, status: 'PUBLISHED', isDraft: false, fields: { name: 'Flat white', slug: 'flat-white' } }] } },
    });
  });

  const get = (path: string, query: Record<string, string> = {}) => request(app.server).get(path).query({ auth_token: read, ...query });

  it('adds seo and seo_fields to delivery responses unless seo=0', async () => {
    const one = await get('/v2/pages/guide/cold-brew/').expect(200);
    expect(one.body.data.seo).toMatchObject({ canonical: 'https://emberandoak.example/guides/cold-brew', description: 'A 12-hour recipe' });
    expect(one.body.data.seo_fields.faq).toHaveLength(1);
    expect(one.body.data.seo.meta_tags).toContainEqual({ property: 'og:image', content: 'https://cdn.example/cb.jpg' });

    const lean = await get('/v2/pages/guide/', { seo: '0' }).expect(200);
    expect(lean.body.data[0]).not.toHaveProperty('seo');

    const posts = await get('/v2/posts/').expect(200);
    expect(posts.body.data[0].seo.url).toBe('https://emberandoak.example/blog/roasting');
    const post = await get('/v2/posts/roasting/').expect(200);
    expect(post.body.data.seo.json_ld.map((n: { '@type': string }) => n['@type'])).toContain('BlogPosting');

    const items = await get('/v2/content/menu/').expect(200);
    expect(items.body.data.menu[0].meta.seo.url).toBe('https://emberandoak.example/menu/flat-white');
  });

  it('accepts seo on writes and validates it', async () => {
    await request(app.server).patch('/v2/pages/guide/cold-brew/').set('Authorization', `Bearer ${write}`)
      .send({ seo: { title: 'Cold brew, the guide' } }).expect(202);
    const one = await get('/v2/pages/guide/cold-brew/').expect(200);
    expect(one.body.data.seo.title).toBe('Cold brew, the guide');
    expect(one.body.data.seo_fields.description).toBe('A 12-hour recipe');

    const bad = await request(app.server).patch('/v2/pages/guide/cold-brew/').set('Authorization', `Bearer ${write}`)
      .send({ seo: { title: 'x'.repeat(256) } }).expect(422);
    expect(JSON.stringify(bad.body)).toContain('seo.title');
  });

  it('serves pages and posts as Markdown', async () => {
    const page = await get('/v2/pages/guide/cold-brew/', { format: 'md' }).expect(200);
    expect(page.headers['content-type']).toContain('text/markdown');
    expect(page.text).toContain('URL: https://emberandoak.example/guides/cold-brew');
    expect(page.text).toContain('Steep it for **12 hours**.');
    expect(page.text).toContain('### How long?');

    const post = await get('/v2/posts/roasting/', { format: 'md' }).expect(200);
    expect(post.text).toBe('# Roasting\n\nURL: https://emberandoak.example/blog/roasting\n\n> On roasting.\n\n## Heat\n\nRoast [well](/guides/cold-brew).\n');
  });

  it('serves public site settings', async () => {
    const res = await get('/v2/seo/site/').expect(200);
    expect(res.body.data).toMatchObject({ name: 'Ember & Oak Coffee', default_locale: 'en' });
  });

  it('serves robots.txt from the crawler rules', async () => {
    const res = await get('/v2/seo/robots.txt').expect(200);
    expect(res.headers['content-type']).toContain('text/plain');
    expect(res.text).toBe('User-agent: *\nAllow: /\n\nUser-agent: CCBot\nDisallow: /\n\nUser-agent: GPTBot\nAllow: /\n\nSitemap: https://emberandoak.example/sitemap.xml\n');
  });

  it('serves llms.txt and llms-full.txt for published, indexable content', async () => {
    const llms = await get('/v2/seo/llms.txt').expect(200);
    expect(llms.text).toContain('# Ember & Oak Coffee\n\n> Ember & Oak roasts coffee in small batches.');
    expect(llms.text).toContain('## Pages\n\n- [Cold brew](https://emberandoak.example/guides/cold-brew): A 12-hour recipe');
    expect(llms.text).toContain('## Posts\n\n- [Roasting](https://emberandoak.example/blog/roasting): On roasting.');
    expect(llms.text).toContain('## Menu\n\n- [Flat white](https://emberandoak.example/menu/flat-white)');
    expect(llms.text).not.toContain('Secret');
    expect(llms.text).not.toContain('WIP');

    const full = await get('/v2/seo/llms-full.txt').expect(200);
    expect(full.text).toContain('# Cold brew\n\nURL: https://emberandoak.example/guides/cold-brew');
    expect(full.text).toContain('\n\n---\n\n# Roasting');
  });

  it('serves a sitemap index and children', async () => {
    const index = await get('/v2/seo/sitemap.xml').expect(200);
    expect(index.headers['content-type']).toContain('application/xml');
    const locs = [...index.text.matchAll(/<loc>([^<]+)<\/loc>/g)].map((m) => m[1]);
    expect(locs).toEqual([
      'https://emberandoak.example/sitemaps/pages.xml',
      'https://emberandoak.example/sitemaps/posts.xml',
      'https://emberandoak.example/sitemaps/menu.xml',
    ]);

    const pages = await get('/v2/seo/sitemaps/pages.xml').expect(200);
    expect(pages.text).toContain('<loc>https://emberandoak.example/guides/cold-brew</loc>');
    expect(pages.text).toContain('<changefreq>weekly</changefreq><priority>0.8</priority>');
    expect(pages.text).toContain('<image:loc>https://cdn.example/cb.jpg</image:loc>');
    expect(pages.text).not.toContain('secret');
    expect(pages.text).not.toContain('wip');

    await get('/v2/seo/sitemaps/nope.xml').expect(404);
  });

  it('blocks crawlers and empties sitemaps when the site is noindex', async () => {
    await prisma.organization.update({ where: { id: orgId }, data: { settings: { site: { ...site, noindex: true } } } });
    expect((await get('/v2/seo/robots.txt')).text).toBe('User-agent: *\nDisallow: /\n');
    expect((await get('/v2/seo/sitemap.xml')).text).not.toContain('<sitemap>');
    const page = await get('/v2/pages/guide/cold-brew/');
    expect(page.body.data.seo.robots).toMatch(/^noindex/);
  });

  it('manages redirects and serves them publicly, counting hits', async () => {
    const auth = { Authorization: `Bearer ${write}` };
    const created = await request(app.server).post('/v2/admin/redirects/').set(auth).send({ from: '/old/', to: '/guides/cold-brew' }).expect(201);
    expect(created.body.data).toMatchObject({ from: '/old', to: '/guides/cold-brew', status: 301, is_active: true, hits: 0 });
    await request(app.server).post('/v2/admin/redirects/').set(auth).send({ from: '/old', to: '/x' }).expect(409);
    await request(app.server).post('/v2/admin/redirects/').set(auth).send({ from: 'old', to: '/x' }).expect(422);
    await request(app.server).post('/v2/admin/redirects/').set(auth).send({ from: '/blog/*', to: '/journal/*', status: 308 }).expect(201);

    const list = await get('/v2/seo/redirects/').expect(200);
    expect(list.body.data).toEqual([
      { from: '/blog/*', to: '/journal/*', status: 308 },
      { from: '/old', to: '/guides/cold-brew', status: 301 },
    ]);
    const hit = await get('/v2/seo/redirects/', { path: '/blog/hello' }).expect(200);
    expect(hit.body.data).toEqual({ from: '/blog/*', to: '/journal/hello', status: 308 });
    const miss = await get('/v2/seo/redirects/', { path: '/nothing' }).expect(404);
    expect(miss.body.message).toBe("No redirect matches the path '/nothing'");

    const admin = await request(app.server).get('/v2/admin/redirects/').set(auth).query({ q: 'blog' }).expect(200);
    expect(admin.body.data).toHaveLength(1);
    expect(admin.body.data[0].hits).toBe(1);

    const id = created.body.data.id;
    await request(app.server).patch(`/v2/admin/redirects/${id}/`).set(auth).send({ is_active: false }).expect(200);
    expect((await get('/v2/seo/redirects/')).body.data).toHaveLength(1);
    await request(app.server).delete(`/v2/admin/redirects/${id}/`).set(auth).expect(204);
    await request(app.server).delete(`/v2/admin/redirects/${id}/`).set(auth).expect(404);

    // Read keys can't manage redirects
    await request(app.server).post('/v2/admin/redirects/').set('Authorization', `Bearer ${read}`).send({ from: '/a', to: '/b' }).expect(403);
  });

  it('reads and replaces site settings via the admin API, keeping other settings', async () => {
    const auth = { Authorization: `Bearer ${write}` };
    await request(app.server).put('/v2/admin/seo/site/').set(auth).send({ name: 'New', base_url: 'nope' }).expect(422);
    const saved = await request(app.server).put('/v2/admin/seo/site/').set(auth).send({ name: 'New name', base_url: 'https://new.example', noindex: true }).expect(200);
    expect(saved.body.data).toEqual({ name: 'New name', base_url: 'https://new.example', noindex: true });
    const got = await request(app.server).get('/v2/admin/seo/site/').set(auth).expect(200);
    expect(got.body.data.name).toBe('New name');
    const org = await prisma.organization.findUniqueOrThrow({ where: { id: orgId } });
    expect((org.settings as Record<string, unknown>).locales).toEqual(['en']);
  });

  it('stores banners with updated_at and serves only the active ones, all of them in preview (spec 061)', async () => {
    const auth = { Authorization: `Bearer ${write}` };
    const day = 86_400_000;
    const iso = (offset: number) => new Date(Date.now() + offset).toISOString();
    const banners = [
      { id: 'live', message: 'Free shipping this weekend', dismissible: true, starts_at: iso(-day), ends_at: iso(30 * day) },
      { id: 'soon', message: 'Closed Monday', scope: 'pages', paths: ['/visit'], starts_at: iso(2 * day) },
      { id: 'ended', message: 'Old news', ends_at: iso(-2 * day) },
    ];
    await request(app.server).put('/v2/admin/seo/site/').set(auth).send({ ...site, banners: [{ id: 'Bad Id', message: 'x' }] }).expect(422);
    const saved = await request(app.server).put('/v2/admin/seo/site/').set(auth).send({ ...site, banners }).expect(200);
    const stamps = saved.body.data.banners.map((b: { updated_at: string }) => b.updated_at);
    expect(stamps.every((s: string) => !Number.isNaN(Date.parse(s)))).toBe(true);
    expect(saved.body.data.banners[1]).toMatchObject({ tone: 'info', scope: 'pages', dismissible: false, collapsible: false });

    // Saving the same banners again keeps their updated_at; editing one changes only its own
    await new Promise((r) => setTimeout(r, 5));
    const again = await request(app.server).put('/v2/admin/seo/site/').set(auth)
      .send({ ...site, banners: [{ ...saved.body.data.banners[0], message: 'Free shipping all week' }, ...saved.body.data.banners.slice(1)] }).expect(200);
    const after = again.body.data.banners.map((b: { updated_at: string }) => b.updated_at);
    expect(after[0]).not.toBe(stamps[0]);
    expect(after.slice(1)).toEqual(stamps.slice(1));

    const pub = await get('/v2/seo/site/').expect(200);
    expect(pub.body.data.banners.map((b: { id: string }) => b.id)).toEqual(['live']);
    expect(pub.body.data.banners_next_change_at).toBe(banners[1]!.starts_at);

    // Read keys can't ask for preview; write keys get every banner
    await get('/v2/seo/site/', { preview: '1' }).expect(403);
    const preview = await request(app.server).get('/v2/seo/site/').query({ preview: '1' }).set(auth).expect(200);
    expect(preview.body.data.banners.map((b: { id: string }) => b.id)).toEqual(['live', 'soon', 'ended']);

    // Stored settings keep everything
    const stored = await request(app.server).get('/v2/admin/seo/site/').set(auth).expect(200);
    expect(stored.body.data.banners).toHaveLength(3);
    expect(stored.body.data.banners_next_change_at).toBeUndefined();
  });

  it('stores social profiles and sharing, serves sharing with defaults and derives the organization sameAs (spec 062)', async () => {
    const auth = { Authorization: `Bearer ${write}` };
    const social = [
      { network: 'instagram', url: 'https://instagram.example/emberandoak', handle: '@emberandoak' },
      { network: 'email', url: 'mailto:hello@emberandoak.example' },
    ];
    await request(app.server).put('/v2/admin/seo/site/').set(auth).send({ ...site, social: [{ network: 'instagram', url: 'https://facebook.com/x' }] }).expect(422);
    await request(app.server).put('/v2/admin/seo/site/').set(auth).send({ ...site, sharing: { networks: ['x', 'x'] } }).expect(422);
    const saved = await request(app.server).put('/v2/admin/seo/site/').set(auth).send({ ...site, social }).expect(200);
    expect(saved.body.data.social).toEqual(social);
    expect(saved.body.data.sharing).toBeUndefined();

    const pub = await get('/v2/seo/site/').expect(200);
    expect(pub.body.data.social).toEqual(social);
    expect(pub.body.data.sharing).toEqual({ networks: ['x', 'linkedin', 'facebook', 'bluesky', 'email'], enabled_on: ['posts'], via: null });

    await request(app.server).put('/v2/admin/seo/site/').set(auth).send({ ...site, social, sharing: { enabled_on: ['posts', 'items'], via: '@emberandoak' } }).expect(200);
    const pub2 = await get('/v2/seo/site/').expect(200);
    expect(pub2.body.data.sharing).toEqual({ networks: ['x', 'linkedin', 'facebook', 'bluesky', 'email'], enabled_on: ['posts', 'items'], via: 'emberandoak' });
    const stored = await request(app.server).get('/v2/admin/seo/site/').set(auth).expect(200);
    expect(stored.body.data.sharing).toEqual({ enabled_on: ['posts', 'items'], via: '@emberandoak' });

    const post = await get('/v2/posts/roasting/').expect(200);
    const org = post.body.data.seo.json_ld.find((n: { '@type': string }) => n['@type'] === 'Organization');
    expect(org.sameAs).toEqual(['https://instagram.example/emberandoak']);
  });

  it('gives posts article:section and article:tag from their categories and tags (spec 062)', async () => {
    const postRow = await prisma.post.findFirstOrThrow({ where: { organizationId: orgId, slug: 'roasting' } });
    const cat = await prisma.category.create({ data: { organizationId: orgId, slug: 'craft', name: 'Craft' } });
    const tag1 = await prisma.tag.create({ data: { organizationId: orgId, slug: 'roast', name: 'Roast' } });
    const tag2 = await prisma.tag.create({ data: { organizationId: orgId, slug: 'heat', name: 'Heat' } });
    await prisma.postCategory.create({ data: { postId: postRow.id, categoryId: cat.id } });
    await prisma.postTag.createMany({ data: [{ postId: postRow.id, tagId: tag1.id }, { postId: postRow.id, tagId: tag2.id }] });
    const post = await get('/v2/posts/roasting/').expect(200);
    const tags = post.body.data.seo.meta_tags as Array<{ property?: string; content: string }>;
    expect(tags).toContainEqual({ property: 'og:url', content: 'https://emberandoak.example/blog/roasting' });
    expect(tags).toContainEqual({ property: 'article:author', content: 'Jane Doe' });
    expect(tags).toContainEqual({ property: 'article:section', content: 'Craft' });
    expect(tags.filter((t) => t.property === 'article:tag').map((t) => t.content).sort()).toEqual(['Heat', 'Roast']);
  });

  it('records banner changes in the audit log with field names only (spec 056)', async () => {
    const auth = { Authorization: `Bearer ${write}` };
    setAuditWriter(new AuditWriter({ sink: prismaAuditSink, flushIntervalMs: 60_000 }));
    onTestFinished(() => setAuditWriter(null));
    await request(app.server).put('/v2/admin/seo/site/').set(auth).send({ ...site, banners: [{ id: 'recall', message: 'Secret recall text', tone: 'critical' }] }).expect(200);
    await getAuditWriter().flush();
    const events = await prisma.auditEvent.findMany({ where: { organizationId: orgId, action: 'seo.site.updated' } });
    expect(events).toHaveLength(1);
    expect(JSON.stringify(events[0]!.metadata)).toContain('banners');
    expect(JSON.stringify(events[0]!.metadata)).not.toContain('Secret recall text');
  });

  it('audits the environment', async () => {
    const res = await request(app.server).get('/v2/admin/seo/audit/').set('Authorization', `Bearer ${write}`).query({ environment: 'production' }).expect(200);
    const { findings, summary } = res.body.data;
    const codes = (slug: string) => findings.filter((f: { item: { slug: string } | null }) => f.item?.slug === slug).map((f: { code: string }) => f.code);
    expect(codes('cold-brew')).toContain('broken_internal_link');
    expect(codes('cold-brew')).not.toContain('orphan_page'); // linked from the post
    expect(codes('secret')).toEqual(expect.arrayContaining(['noindex_in_production', 'orphan_page']));
    expect(codes('wip')).toContain('missing_description');
    expect(summary.warning).toBeGreaterThan(0);
    // Structured data the site emits is complete, so nothing is flagged
    expect(findings.filter((f: { code: string }) => f.code === 'invalid_structured_data')).toEqual([]);
    expect(findings[0].severity).toBe('error');
  });

  it('applies site defaults through internal provisioning without overriding explicit values', async () => {
    process.env.PROVISIONING_SECRET = 'test-provisioning-secret';
    await prisma.organization.update({ where: { id: orgId }, data: { externalId: 'env-staging' } });
    const call = (body: object) => request(app.server).put('/v2/internal/organizations/env-staging/site-defaults')
      .set('Authorization', 'Bearer test-provisioning-secret').send(body);

    expect((await call({ noindex: true }).expect(200)).body.data.noindex).toBe(true);
    await prisma.organization.update({ where: { id: orgId }, data: { settings: { site: { noindex: false } } } });
    expect((await call({ noindex: true }).expect(200)).body.data.noindex).toBe(false);
    delete process.env.PROVISIONING_SECRET;
  });

  it('stores the tenant and environment slugs for nightly backups without clobbering other settings (spec 058 §5)', async () => {
    process.env.PROVISIONING_SECRET = 'test-provisioning-secret';
    await prisma.organization.update({ where: { id: orgId }, data: { externalId: 'env-backups', settings: { site: { noindex: true }, retention: { forms_days: 7 } } } });
    const org = await prisma.organization.findUniqueOrThrow({ where: { id: orgId } });
    await request(app.server).put('/v2/internal/organizations/env-backups')
      .set('Authorization', 'Bearer test-provisioning-secret')
      .send({ name: org.name, slug: org.slug, tenant_slug: 'ember-oak', environment_slug: 'production' })
      .expect(200);
    const after = await prisma.organization.findUniqueOrThrow({ where: { id: orgId } });
    expect(after.settings).toEqual({
      site: { noindex: true },
      retention: { forms_days: 7 },
      provisioning: { tenant_slug: 'ember-oak', environment_slug: 'production' },
    });
    delete process.env.PROVISIONING_SECRET;
  });
});
