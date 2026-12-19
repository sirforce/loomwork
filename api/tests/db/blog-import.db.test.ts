/**
 * Spec 074: importing a site from a blog export file, through the routes and the job.
 */
import { describe, it, expect, beforeAll, afterAll, beforeEach, afterEach, vi } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { buildApp } from '../../src/app.js';
import { prisma } from '../../src/shared/database/client.js';
import { resetStorageDriver } from '../../src/shared/storage/index.js';
import { getAuditWriter } from '../../src/shared/audit/writer.js';
import { setHookSource } from '../../src/shared/hooks/index.js';
import { importsService, setImportEnqueue } from '../../src/modules/blog-import/imports.service.js';
import { processContentImport, setImportRequeue } from '../../src/jobs/content-import/index.js';
import { createAccessFixture, memoryStorage, TINY_PNG, TINY_JPEG, type AccessFixture, type PersonName } from './fixtures.js';

const fixture = (name: string) => readFileSync(fileURLToPath(new URL(`../fixtures/blog-export/${name}`, import.meta.url)));
const NS = 'xmlns:wp="http://wordpress.org/export/1.2/" xmlns:content="http://purl.org/rss/1.0/modules/content/" xmlns:excerpt="http://wordpress.org/export/1.2/excerpt/" xmlns:dc="http://purl.org/dc/elements/1.1/"';
const exportOf = (items: string, authors = '<wp:author><wp:author_login>ada</wp:author_login><wp:author_email>ada@harbor.example</wp:author_email><wp:author_display_name>Ada Lovelace</wp:author_display_name></wp:author>') =>
  `<?xml version="1.0" encoding="UTF-8"?><rss version="2.0" ${NS}><channel><title>Harbor Notes</title><link>https://old.harbor.example</link>${authors}${items}</channel></rss>`;
const postXml = (id: number, over: { title?: string; status?: string; slug?: string; content?: string } = {}) =>
  `<item><title>${over.title ?? `Post ${id}`}</title><link>https://old.harbor.example/archive/post-${id}/</link><dc:creator>ada</dc:creator><content:encoded><![CDATA[${over.content ?? `<p>Body ${id}</p>`}]]></content:encoded><wp:post_id>${id}</wp:post_id><wp:post_date_gmt>2026-01-0${(id % 9) + 1} 10:00:00</wp:post_date_gmt><wp:post_name>${over.slug ?? `post-${id}`}</wp:post_name><wp:status>${over.status ?? 'publish'}</wp:status><wp:post_type>post</wp:post_type></item>`;

describe('importing a blog export file (database)', () => {
  let app: FastifyInstance;
  let fx: AccessFixture;
  let key: Record<string, string>;
  let org: string;
  let storage: ReturnType<typeof memoryStorage>;
  let queued: string[];
  let requeued: string[];
  let fetched: string[];
  let files: Record<string, { status?: number; body?: Buffer; location?: string }>;

  type Method = 'GET' | 'POST' | 'DELETE';
  const call = (method: Method, path: string, headers: Record<string, string> | null = key, payload?: unknown) =>
    app.inject({ method, url: `/v2/admin/imports/${path}`, ...(headers && { headers }), ...(payload !== undefined && { payload: payload as object }) });
  const upload = (xml: Buffer | string, headers: Record<string, string> | null = key, type = 'application/xml') =>
    app.inject({ method: 'POST', url: '/v2/admin/imports/blog/?filename=export.xml', headers: { ...(headers ?? {}), 'content-type': type }, payload: xml });
  const runQueued = async () => {
    const ids = queued.splice(0);
    for (const importId of ids) await processContentImport({ data: { importId } });
  };
  const imported = async (xml: Buffer | string, options: object = {}) => {
    const up = await upload(xml);
    expect(up.statusCode, up.body).toBe(201);
    const id = up.json().data.id as string;
    const started = await call('POST', `${id}/start/`, key, options);
    expect(started.statusCode, started.body).toBe(202);
    await runQueued();
    return { id, report: up.json().data.report, final: (await call('GET', `${id}/`)).json().data };
  };
  const itemsOf = async (id: string, query = '') => (await call('GET', `${id}/items/?page_size=100${query}`)).json().data as Array<{ kind: string; source_id: string; status: string; action: string | null; message: string | null; result: Record<string, string> | null; title: string }>;
  const post = (slug: string) => prisma.post.findFirst({ where: { organizationId: org, slug }, include: { versions: { orderBy: { versionNumber: 'desc' } }, author: true, categories: { include: { category: true } }, tags: { include: { tag: true } } } });
  const counts = async () => ({ posts: await prisma.post.count({ where: { organizationId: org } }), pages: await prisma.page.count({ where: { organizationId: org } }), media: await prisma.media.count({ where: { organizationId: org } }), authors: await prisma.author.count({ where: { organizationId: org } }), redirects: await prisma.redirect.count({ where: { organizationId: org } }) });

  beforeAll(async () => {
    app = await buildApp({ logger: false });
    await app.ready();
  });
  afterAll(async () => app.close());

  beforeEach(async () => {
    fx = await createAccessFixture();
    org = fx.env.aDev.id;
    key = fx.bearer(fx.env.aDev.write);
    storage = memoryStorage();
    resetStorageDriver(storage.driver);
    queued = [];
    setImportEnqueue(async (id) => void queued.push(id));
    requeued = [];
    setImportRequeue(async (id) => void requeued.push(id));
    fetched = [];
    files = {
      'https://old.harbor.example/files/uploads/2026/01/ice.jpg': { body: TINY_JPEG },
      'https://old.harbor.example/files/uploads/2026/01/plan.png': { body: TINY_PNG },
    };
    vi.stubGlobal('fetch', async (url: string | URL) => {
      const address = String(url);
      fetched.push(address);
      const file = files[address];
      if (!file) return new Response('not found', { status: 404 });
      if (file.location) return new Response(null, { status: file.status ?? 302, headers: { location: file.location } });
      return new Response(file.body ?? Buffer.alloc(0), { status: file.status ?? 200 });
    });
  });
  afterEach(() => {
    vi.unstubAllGlobals();
    setHookSource('test-074', null);
  });

  describe('the report', () => {
    it('says what an import would do, and writes nothing', async () => {
      const before = await counts();
      const res = await upload(fixture('small.xml'));
      expect(res.statusCode, res.body).toBe(201);
      const data = res.json().data;
      expect(data).toMatchObject({ status: 'ready', source: 'blog_export', file_name: 'export.xml', file_bytes: 9152, site: { title: 'Harbor Notes', host: 'old.harbor.example' }, options: null, progress: { total: 12, processed: 0, percent: 0 } });
      expect(data.report).toMatchObject({
        site: { title: 'Harbor Notes', host: 'old.harbor.example' },
        counts: { posts: 3, pages: 2, media: 2, authors: 2, categories: 2, tags: 1 },
        skipped: { comments: 2, trashed: 1, other_types: { 'nav-menu-item': 1 }, media_on_other_hosts: 0, cannot_import: 0 },
        statuses: { publish: 4, draft: 1 },
        with_password: 1,
        already_imported: 0,
        slug_conflicts: { count: 0 },
        shortcodes: { gallery: 1 },
        captions_converted: 1,
        media: { to_fetch: 2, other_hosts: [] },
        // Two posts and one page move (the other page keeps its address); one post's old address is only a query
        redirects: { to_create: 3, without_a_path: 1, address_in_use: 0, first: [{ from: '/2026/01/winter-harbor', to: '/blog/winter-harbor' }, { from: '/2026/02/berths', to: '/blog/berths' }, { from: '/about/team', to: '/about-team' }] },
        problems: { count: 0 },
      });
      expect(data.report.authors).toEqual([
        { login: 'ada', name: 'Ada Lovelace', email: 'ada@harbor.example', posts: 2, match: null },
        { login: 'grace.h', name: 'Grace', email: 'grace@harbor.example', posts: 1, match: null },
      ]);
      expect(await counts()).toEqual(before);
      expect(fetched).toEqual([]);
      expect(queued).toEqual([]);
      // No comment, and no password, is anywhere in what was kept
      const kept = JSON.stringify(await prisma.contentImportItem.findMany({ where: { importId: data.id } }));
      expect(kept).not.toContain('reader@elsewhere.example');
      expect(kept).not.toContain('letmein');
    });

    it('matches authors that are here, sees slugs that are taken, and counts what was imported before', async () => {
      await prisma.author.create({ data: { organizationId: org, slug: 'a-lovelace', firstName: 'Ada', lastName: 'L', email: 'ADA@harbor.example' } });
      const author = await prisma.author.create({ data: { organizationId: org, slug: 'grace-h', firstName: 'Grace', lastName: 'Hopper' } });
      await prisma.post.create({ data: { organizationId: org, slug: 'winter-harbor', status: 'DRAFT', authorId: author.id, versions: { create: [{ locale: 'en', versionNumber: 1, status: 'DRAFT', isDraft: true, title: 'Mine', body: 'x' }] } } });
      await prisma.page.create({ data: { organizationId: org, slug: 'about', status: 'DRAFT', versions: { create: [{ locale: 'en', versionNumber: 1, status: 'DRAFT', isDraft: true, title: 'About', fields: {} }] } } });
      const report = (await upload(fixture('small.xml'))).json().data.report;
      expect(report.authors.map((a: { login: string; match: unknown }) => [a.login, a.match])).toEqual([
        ['ada', { slug: 'a-lovelace', name: 'Ada L' }],
        ['grace.h', { slug: 'grace-h', name: 'Grace Hopper' }],
      ]);
      expect(report.slug_conflicts).toEqual({ count: 2, first: [{ type: 'post', title: 'Winter & the harbor', slug: 'winter-harbor', becomes: 'winter-harbor-2' }, { type: 'page', title: 'About', slug: 'about', becomes: 'about-2' }] });
      // /about is the address of the page that is here: no redirect will be made from it
      expect(report.redirects).toMatchObject({ address_in_use: 1 });
      expect(report.redirects.first.map((r: { from: string }) => r.from)).not.toContain('/about');
    });

    it.each([
      ['a document type declaration (entity expansion)', 'hostile-entities.xml', 'IMPORT_DOCTYPE'],
      ['external entities', 'hostile-external.xml', 'IMPORT_DOCTYPE'],
      ['a truncated file', 'malformed.xml', 'IMPORT_NOT_XML'],
      ['an undefined entity', 'undefined-entity.xml', 'IMPORT_NOT_XML'],
      ['a feed that is not an export', 'feed.xml', 'IMPORT_NOT_AN_EXPORT'],
      ['a file that is not XML', 'not-xml.xml', 'IMPORT_NOT_XML'],
    ])('refuses %s with 422, and keeps nothing of it', async (_name, file, code) => {
      const res = await upload(fixture(file));
      expect(res.statusCode, res.body).toBe(422);
      expect(res.json().code).toBe(code);
      expect(res.body).not.toContain('root:');
      expect(await prisma.contentImport.count({ where: { organizationId: org } })).toBe(0);
      expect(await prisma.contentImportItem.count()).toBe(0);
    });

    it('refuses a file that says nothing of its site, an empty body, JSON, and a file over the size limit', async () => {
      const nowhere = await upload(`<?xml version="1.0"?><rss ${NS}><channel><title>T</title>${postXml(1)}</channel></rss>`);
      expect(nowhere.statusCode).toBe(422);
      expect(nowhere.json().message).toMatch(/which site/);
      expect((await upload('')).statusCode).toBe(422);
      expect((await app.inject({ method: 'POST', url: '/v2/admin/imports/blog/', headers: { ...key, 'content-type': 'application/json' }, payload: { xml: '<rss/>' } })).statusCode).toBe(415);
      // Over the size limit: refused as too large, and nothing of it is kept (the limit itself is 100 MB)
      const big = exportOf(Array.from({ length: 40 }, (_, i) => postXml(i + 1)).join(''));
      const error = await importsService.createFromStream(org, { type: 'api_key', id: 'k' }, (async function* () { yield Buffer.from(big); })(), {}, { maxBytes: 2000 }).catch((e) => e);
      expect(error).toMatchObject({ status: 413, code: 'IMPORT_TOO_LARGE' });
      expect(await prisma.contentImport.count()).toBe(0);
      expect(await prisma.contentImportItem.count()).toBe(0);
    });
  });

  describe('the import', () => {
    it('brings in posts, pages, authors, terms, media and redirects, as drafts', async () => {
      const { id, final } = await imported(fixture('small.xml'));
      expect(final).toMatchObject({ status: 'completed', options: { status: 'draft', authors: {}, media: true, redirects: true }, progress: { total: 12, processed: 12, percent: 100, created: 12, updated: 0, skipped: 0, failed: 0, redirects: 3 } });
      expect(final.started_at).toBeTruthy();
      expect(final.completed_at).toBeTruthy();

      const winter = (await post('winter-harbor'))!;
      expect(winter).toMatchObject({ status: 'DRAFT', publishedAt: null, importRef: 'blog:old.harbor.example:101', author: { slug: 'ada', firstName: 'Ada', lastName: 'Lovelace', email: 'ada@harbor.example' } });
      const v = winter.versions[0]!;
      expect(v).toMatchObject({ title: 'Winter & the harbor', summary: 'Ice came early this year.', isDraft: true });
      // The image's address is the new one (it was a sized variant), block markers are gone, the shortcode is left as text
      const iceUrl = (await prisma.media.findFirstOrThrow({ where: { organizationId: org, importRef: 'blog:old.harbor.example:201' } })).url;
      expect(v.body).toContain(`<img src="${iceUrl}" alt="Ice on the quay" />`);
      expect(v.body).not.toContain('wp:paragraph');
      expect(v.body).not.toContain('old.harbor.example/files');
      expect(v.body).toContain('[gallery ids="201,202"]');
      expect(v.featuredImage).toBe(iceUrl);
      expect(winter.categories.map((c) => [c.category.slug, c.category.name]).sort()).toEqual([['boat-care', 'Boat care & repair'], ['news', 'News']]);
      expect(winter.tags.map((t) => [t.tag.slug, t.tag.name])).toEqual([['winter', 'Winter']]);

      // A classic post: paragraphs, a caption as a figure
      const spring = (await post('spring-plans'))!;
      expect(spring.author.slug).toBe('grace-h');
      expect(spring.versions[0]!.body).toContain('<p>First line of a classic post.</p>');
      expect(spring.versions[0]!.body).toContain('<p>Second paragraph<br />with a line break.</p>');
      expect(spring.versions[0]!.body).toMatch(/<figure><img src="http:\/\/blob\.test\/media\/[^"]+" alt="" \/><figcaption>The plan<\/figcaption><\/figure>/);

      // Pages: hierarchy becomes the slug
      const pages = await prisma.page.findMany({ where: { organizationId: org }, include: { versions: true }, orderBy: { slug: 'asc' } });
      expect(pages.map((p) => [p.slug, p.pageTypeId, p.status, p.importRef])).toEqual([['about', null, 'DRAFT', 'blog:old.harbor.example:110'], ['about-team', null, 'DRAFT', 'blog:old.harbor.example:111']]);
      expect(pages[1]!.versions[0]!.fields).toEqual({ title: 'The team', body: '<p>Who we are.</p>' });

      // Media: two files, fetched once each from the source host
      expect(fetched.sort()).toEqual(['https://old.harbor.example/files/uploads/2026/01/ice.jpg', 'https://old.harbor.example/files/uploads/2026/01/plan.png']);
      expect(storage.files.size).toBe(2);

      // Redirects from every old address that is a path and differs from the new one
      const redirects = await prisma.redirect.findMany({ where: { organizationId: org }, orderBy: { from: 'asc' } });
      expect(redirects.map((r) => [r.from, r.to, r.status])).toEqual([
        ['/2026/01/winter-harbor', '/blog/winter-harbor', 301],
        ['/2026/02/berths', '/blog/berths', 301],
        ['/about/team', '/about-team', 301],
      ].concat([]).sort((a, b) => String(a[0]).localeCompare(String(b[0]))));

      // The report after: what each item became; the content of the rows is gone
      const items = await itemsOf(id);
      expect(items.map((i) => i.kind)).toEqual(['author', 'author', 'category', 'category', 'tag', 'media', 'media', 'post', 'post', 'post', 'page', 'page']);
      expect(items.find((i) => i.source_id === '103')).toMatchObject({ status: 'done', action: 'created', message: 'It had a password on the old site, so it is a draft here', result: { slug: 'berths', path: '/blog/berths' } });
      expect(await prisma.contentImportItem.count({ where: { importId: id, NOT: { payload: { equals: null as never } } } })).toBe(0);
    });

    it('keeps the published status and the original dates when asked; private and password items stay drafts', async () => {
      const { id } = await imported(fixture('small.xml'), { status: 'keep' });
      const winter = (await post('winter-harbor'))!;
      expect(winter.status).toBe('PUBLISHED');
      expect(winter.publishedAt?.toISOString()).toBe('2026-01-05T09:30:00.000Z');
      expect(winter.versions[0]!.isDraft).toBe(false);
      expect((await post('spring-plans'))!.status).toBe('DRAFT');
      expect((await post('berths'))!.status).toBe('DRAFT');
      const about = await prisma.page.findFirstOrThrow({ where: { organizationId: org, slug: 'about' } });
      expect(about.status).toBe('PUBLISHED');
      expect(about.publishedAt?.toISOString()).toBe('2025-06-01T12:00:00.000Z');
      // Readable by a read key now, with a canonical address the redirect points at
      const read = await app.inject({ method: 'GET', url: `/v2/posts/winter-harbor/?auth_token=${fx.env.aDev.read}` });
      expect(read.statusCode).toBe(200);
      expect(read.json().data.title).toBe('Winter & the harbor');
      expect((await itemsOf(id, '&kind=post')).filter((i) => i.result?.status === 'published').map((i) => i.source_id)).toEqual(['101']);
    });

    it('a second import of the same site updates what is there and adds nothing', async () => {
      await imported(fixture('small.xml'));
      const before = await counts();
      const versionsBefore = await prisma.postVersion.count({ where: { post: { organizationId: org, slug: 'winter-harbor' } } });

      const changed = fixture('small.xml').toString().replace('Ice came early. See', 'Ice came EARLIER than ever. See');
      const up = await upload(changed);
      expect(up.json().data.report).toMatchObject({ already_imported: 5, slug_conflicts: { count: 0 } });
      expect(up.json().data.report.authors.every((a: { match: unknown }) => a.match !== null)).toBe(true);
      await call('POST', `${up.json().data.id}/start/`, key, {});
      fetched.length = 0;
      await runQueued();
      const final = (await call('GET', `${up.json().data.id}/`)).json().data;
      expect(final.progress).toMatchObject({ processed: 12, created: 0, updated: 12, failed: 0 });
      expect(await counts()).toEqual(before);
      // Files are not fetched again
      expect(fetched).toEqual([]);
      const winter = (await post('winter-harbor'))!;
      expect(winter.versions[0]!.body).toContain('Ice came EARLIER than ever.');
      expect(winter.versions.length).toBe(versionsBefore + 1);
      // An unchanged post makes no new version
      expect(await prisma.postVersion.count({ where: { post: { organizationId: org, slug: 'berths' } } })).toBe(1);
    });

    it('an update to something published arrives as a draft on top of it', async () => {
      await imported(fixture('small.xml'), { status: 'keep' });
      const changed = fixture('small.xml').toString().replace('Ice came early. See', 'Rewritten on the old site. See');
      await imported(changed, { status: 'keep' });
      const live = await app.inject({ method: 'GET', url: `/v2/posts/winter-harbor/?auth_token=${fx.env.aDev.read}` });
      expect(live.json().data.body).toContain('Ice came early.');
      const draft = await app.inject({ method: 'GET', url: '/v2/posts/winter-harbor/?preview=1', headers: key });
      expect(draft.json().data).toMatchObject({ has_unpublished_changes: true });
      expect(draft.json().data.body).toContain('Rewritten on the old site.');
    });

    it('uses the authors the Admin mapped, and refuses a mapping to an author that is not here', async () => {
      await prisma.author.create({ data: { organizationId: org, slug: 'staff-writer', firstName: 'Staff', lastName: 'Writer' } });
      const up = await upload(fixture('small.xml'));
      const id = up.json().data.id as string;
      const bad = await call('POST', `${id}/start/`, key, { authors: { ada: 'nobody-here' } });
      expect(bad.statusCode).toBe(422);
      expect(bad.body).toContain('nobody-here');
      expect(queued).toEqual([]);
      expect((await call('POST', `${id}/start/`, key, { authors: { ada: 'staff-writer' } })).statusCode).toBe(202);
      await runQueued();
      expect((await post('winter-harbor'))!.author.slug).toBe('staff-writer');
      expect((await post('spring-plans'))!.author.slug).toBe('grace-h');
      expect(await prisma.author.count({ where: { organizationId: org } })).toBe(2);
    });

    it('leaves media and redirects alone when told to', async () => {
      const { final } = await imported(fixture('small.xml'), { media: false, redirects: false });
      expect(final.progress).toMatchObject({ skipped: 2, redirects: 0, failed: 0 });
      expect(fetched).toEqual([]);
      expect(await prisma.media.count({ where: { organizationId: org } })).toBe(0);
      expect(await prisma.redirect.count({ where: { organizationId: org } })).toBe(0);
      // The text keeps the old addresses of files that were not brought in
      expect((await post('winter-harbor'))!.versions[0]!.body).toContain('https://old.harbor.example/files/uploads/2026/01/ice-1024x683.jpg');
    });

    it('gives a slug that is taken a number, and two items of the same slug different ones', async () => {
      const author = await prisma.author.create({ data: { organizationId: org, slug: 'me', firstName: 'Me', lastName: 'Myself' } });
      await prisma.post.create({ data: { organizationId: org, slug: 'post-1', status: 'DRAFT', authorId: author.id, versions: { create: [{ locale: 'en', versionNumber: 1, status: 'DRAFT', isDraft: true, title: 'Mine', body: 'mine' }] } } });
      const { final } = await imported(exportOf(postXml(1) + postXml(2, { slug: 'post-1' }) + postXml(3, { slug: '' , title: 'Post 1' })));
      expect(final.report.slug_conflicts.count).toBe(3);
      expect(final.progress).toMatchObject({ failed: 0 });
      const mine = (await post('post-1'))!;
      expect(mine.importRef).toBeNull();
      expect(mine.versions[0]!.body).toBe('mine');
      expect((await prisma.post.findMany({ where: { organizationId: org, importRef: { not: null } }, orderBy: { slug: 'asc' } })).map((p) => p.slug)).toEqual(['post-1-2', 'post-1-3', 'post-1-4']);
    });
  });

  describe('what is already here is left alone', () => {
    it('a redirect is never made over another redirect, or from the address of other content', async () => {
      // A live page at /about that did not come from this site, and redirects someone made
      await prisma.page.create({ data: { organizationId: org, slug: 'about', status: 'PUBLISHED', publishedAt: new Date(), versions: { create: [{ locale: 'en', versionNumber: 1, status: 'PUBLISHED', isDraft: false, title: 'About us', fields: { title: 'About us' } }] } } });
      await prisma.redirect.createMany({ data: [
        { organizationId: org, from: '/2026/01/winter-harbor', to: '/somewhere-chosen', status: 302 },
        { organizationId: org, from: '/2026/02/berths', to: '', status: 410, isActive: false },
        { organizationId: org, from: '/blog/winter-harbor', to: '/kept', status: 301 },
        { organizationId: org, from: '/old-team', to: '/about/team', status: 301 },
      ] });
      const { id, final } = await imported(fixture('small.xml'), { status: 'keep' });
      expect(final.report.redirects).toMatchObject({ to_create: 1, address_in_use: 3 });
      expect(final.progress.redirects).toBe(1);
      const redirects = await prisma.redirect.findMany({ where: { organizationId: org }, orderBy: { from: 'asc' } });
      expect(redirects.map((r) => [r.from, r.to, r.status, r.isActive])).toEqual([
        ['/2026/01/winter-harbor', '/somewhere-chosen', 302, true],
        ['/2026/02/berths', '', 410, false],
        ['/about/team', '/about-team', 301, true],
        ['/blog/winter-harbor', '/kept', 301, true],
        ['/old-team', '/about/team', 301, true],
      ]);
      // The page that was here is still what /about is: nothing redirects away from it
      expect(redirects.some((r) => r.from === '/about')).toBe(false);
      const items = await itemsOf(id);
      expect(items.find((i) => i.source_id === '101')!.message).toMatch(/old address \(\/2026\/01\/winter-harbor\) is in use here/);
      expect(items.find((i) => i.source_id === '110')).toMatchObject({ status: 'done', result: { slug: 'about-2' } });
    });

    it('the report shows the redirects before any is made, whatever the file asks for', async () => {
      const item = (id: number, path: string) => `<item><title>P${id}</title><link>https://old.harbor.example${path}</link><dc:creator>ada</dc:creator><content:encoded><![CDATA[<p>x</p>]]></content:encoded><wp:post_id>${id}</wp:post_id><wp:post_name>p-${id}</wp:post_name><wp:status>publish</wp:status><wp:post_type>post</wp:post_type></item>`;
      const up = await upload(exportOf(item(1, '/login/') + item(2, '/blog/') + item(3, '/') + item(4, '/../../etc/passwd') + item(5, '//evil.example/x')));
      expect(up.json().data.report.redirects.first).toEqual([
        { from: '/login', to: '/blog/p-1' }, { from: '/blog', to: '/blog/p-2' }, { from: '/etc/passwd', to: '/blog/p-4' }, { from: '/evil.example/x', to: '/blog/p-5' },
      ]);
      // Every target is an address of this site
      expect(up.json().data.report.redirects.first.every((r: { to: string }) => /^\/blog\/p-\d$/.test(r.to))).toBe(true);
    });

    it('importing again changes nothing that is live: not the text, not the author, not the categories', async () => {
      await imported(fixture('small.xml'), { status: 'keep' });
      const live = async () => (await app.inject({ method: 'GET', url: `/v2/posts/winter-harbor/?auth_token=${fx.env.aDev.read}` })).json().data;
      const before = await live();
      const versions = () => prisma.postVersion.count({ where: { post: { organizationId: org } } });
      const pageVersions = () => prisma.pageVersion.count({ where: { page: { organizationId: org } } });
      const [v1, pv1] = [await versions(), await pageVersions()];

      // The same file again: nothing is written, and nothing waits as "unpublished changes"
      const { id } = await imported(fixture('small.xml'), { status: 'keep' });
      expect([await versions(), await pageVersions()]).toEqual([v1, pv1]);
      expect((await itemsOf(id, '&kind=post')).find((i) => i.source_id === '101')!.message).toBe('Unchanged');
      const draft = (await app.inject({ method: 'GET', url: '/v2/posts/winter-harbor/?preview=1', headers: key })).json().data;
      expect(draft.has_unpublished_changes).toBe(false);

      // The old site moved the post to another author and other categories, and changed its text
      const changed = fixture('small.xml').toString()
        .replace('<dc:creator><![CDATA[ada]]></dc:creator>\n    <guid', '<dc:creator><![CDATA[grace.h]]></dc:creator>\n    <guid')
        .replace('<category domain="category" nicename="news"><![CDATA[News]]></category>', '<category domain="category" nicename="recalled"><![CDATA[Recalled]]></category>')
        .replace('Ice came early. See', 'Rewritten. See');
      await imported(changed, { status: 'keep' });
      const after = await live();
      expect(after.body).toBe(before.body);
      expect(after.author.slug).toBe('ada');
      expect(after.categories.map((c: { slug: string }) => c.slug).sort()).toEqual(['boat-care', 'news']);
      // The new text waits as a draft
      expect((await app.inject({ method: 'GET', url: '/v2/posts/winter-harbor/?preview=1', headers: key })).json().data.body).toContain('Rewritten.');
      // A draft post, which nobody reads yet, does follow the old site
      const spring = fixture('small.xml').toString().replace('<title><![CDATA[Spring plans]]></title>', '<title><![CDATA[Spring plans, revised]]></title>');
      await imported(spring, { status: 'keep' });
      expect((await post('spring-plans'))!.versions[0]!.title).toBe('Spring plans, revised');
    });

    it('"add as a new author" adds one, also when someone here has the same address', async () => {
      await prisma.author.create({ data: { organizationId: org, slug: 'ada', firstName: 'Another', lastName: 'Ada', email: 'ada@harbor.example' } });
      const up = await upload(fixture('small.xml'));
      expect(up.json().data.report.authors[0].match).toEqual({ slug: 'ada', name: 'Another Ada' });
      await call('POST', `${up.json().data.id}/start/`, key, { authors: { ada: null } });
      await runQueued();
      const winter = (await post('winter-harbor'))!;
      expect(winter.author).toMatchObject({ slug: 'ada-2', firstName: 'Ada', lastName: 'Lovelace' });
      expect(await prisma.author.count({ where: { organizationId: org } })).toBe(3);
    });

    it('takes five imports waiting to be started, and no more', async () => {
      for (let i = 1; i <= 5; i++) expect((await upload(exportOf(postXml(i)))).statusCode).toBe(201);
      const sixth = await upload(exportOf(postXml(6)));
      expect(sixth.statusCode).toBe(409);
      expect(sixth.json().message).toMatch(/Start or discard one first/);
      const first = (await call('GET', '?page_size=100')).json().data.pop().id as string;
      await call('DELETE', `${first}/`);
      expect((await upload(exportOf(postXml(6)))).statusCode).toBe(201);
    });

    it('a file cannot name an address inside the network as its site, and a large JSON body is not read before the key is checked', async () => {
      for (const site of ['http://127.0.0.1', 'http://169.254.169.254', 'http://localhost', 'http://db.internal', 'http://2130706433']) {
        const res = await upload(exportOf(postXml(1)).replace('<link>https://old.harbor.example</link>', `<link>${site}</link>`));
        expect(res.statusCode, site).toBe(422);
        expect(res.json().message, site).toMatch(/which site/);
      }
      expect(fetched).toEqual([]);
      const big = await app.inject({ method: 'POST', url: '/v2/admin/imports/blog/', headers: { 'content-type': 'application/json' }, payload: JSON.stringify({ x: 'y'.repeat(2 * 1024 * 1024) }) });
      expect(big.statusCode).toBe(413);
    });
  });

  describe('hostile content', () => {
    it('nothing executable is stored, and files are fetched only from the source host', async () => {
      files['https://old.harbor.example/files/uploads/huge.jpg'] = { body: Buffer.alloc(11 * 1024 * 1024, 0xff) };
      files['https://old.harbor.example/files/uploads/page.jpg'] = { body: Buffer.from('<html><script>alert(1)</script></html>') };
      const { id, final } = await imported(fixture('hostile-content.xml'), { status: 'keep' });
      expect(final.report).toMatchObject({ counts: { posts: 1, media: 2 }, skipped: { media_on_other_hosts: 2 }, media: { to_fetch: 2, other_hosts: ['169.254.169.254', 'files.other-host.example'] } });
      expect(final.report.embeds_removed).toBe(5);

      // Only the source host was asked, never the other host and never the metadata address
      expect(fetched.sort()).toEqual(['https://old.harbor.example/files/uploads/huge.jpg', 'https://old.harbor.example/files/uploads/page.jpg']);
      const items = await itemsOf(id);
      expect(items.filter((i) => i.kind === 'media').map((i) => [i.source_id, i.status]).sort()).toEqual([['601', 'skipped'], ['602', 'skipped'], ['603', 'failed'], ['604', 'failed']]);
      expect(items.find((i) => i.source_id === '603')!.message).toMatch(/larger/);
      expect(items.find((i) => i.source_id === '604')!.message).toBeTruthy();
      expect(storage.files.size).toBe(0);
      expect(await prisma.media.count({ where: { organizationId: org } })).toBe(0);

      const stored = await prisma.post.findFirstOrThrow({ where: { organizationId: org }, include: { versions: true, author: true, categories: { include: { category: true } } } });
      const everything = JSON.stringify([stored, await prisma.author.findMany({ where: { organizationId: org } }), await prisma.category.findMany({ where: { organizationId: org } }), await prisma.redirect.findMany({ where: { organizationId: org } })]);
      expect(everything).not.toMatch(/<script|javascript:|vbscript:|onerror|onclick|onload|<iframe|<object|<embed|<style|<form|<svg|<math|data:text/i);
      expect(stored.slug).toBe('etc-passwd');
      expect(stored.versions[0]!.title).toBe('Hello world');
      expect(stored.author).toMatchObject({ slug: 'mallory-script-alert-1-script', firstName: 'Mallory', email: null });
      expect(stored.categories.map((c) => [c.category.slug, c.category.name])).toEqual([['script', 'script']]);
      // Its old address was not an address: no redirect from it
      expect(await prisma.redirect.count({ where: { organizationId: org } })).toBe(0);
    });

    it('a file whose address redirects is followed on the source host only', async () => {
      const item = (id: number, url: string) => `<item><title>f${id}</title><wp:post_id>${id}</wp:post_id><wp:post_type>attachment</wp:post_type><wp:status>inherit</wp:status><wp:attachment_url>${url}</wp:attachment_url></item>`;
      files['https://old.harbor.example/a.png'] = { location: 'https://www.old.harbor.example/moved/a.png', status: 301 };
      files['https://www.old.harbor.example/moved/a.png'] = { body: TINY_PNG };
      files['https://old.harbor.example/b.png'] = { location: 'https://evil.example/b.png' };
      files['https://evil.example/b.png'] = { body: TINY_PNG };
      files['https://old.harbor.example/c.png'] = { location: 'http://169.254.169.254/latest/meta-data/c.png' };
      files['https://old.harbor.example/loop.png'] = { location: '/loop.png' };
      const { id } = await imported(exportOf(item(1, 'https://old.harbor.example/a.png') + item(2, 'https://old.harbor.example/b.png') + item(3, 'https://old.harbor.example/c.png') + item(4, 'https://old.harbor.example/loop.png')));
      const items = await itemsOf(id, '&kind=media');
      expect(items.map((i) => [i.source_id, i.status])).toEqual([['1', 'done'], ['2', 'failed'], ['3', 'failed'], ['4', 'failed']]);
      expect(items[1]!.message).toMatch(/another host/);
      expect(items[3]!.message).toMatch(/too many times/);
      expect(fetched).not.toContain('https://evil.example/b.png');
      expect(fetched.some((u) => u.includes('169.254.169.254'))).toBe(false);
      expect(fetched.filter((u) => u.endsWith('/loop.png'))).toHaveLength(4);
    });

    it('an item that is too long cannot be imported, is in the report, and does not stop the rest', async () => {
      const long = `<p>${'word '.repeat(25_000)}</p>`;
      const up = await upload(exportOf(postXml(1, { content: long }) + postXml(2)));
      expect(up.json().data.report).toMatchObject({ counts: { posts: 1 }, skipped: { cannot_import: 1 }, problems: { count: 1, first: [{ type: 'post', source_id: '1', title: 'Post 1' }] } });
      expect(up.json().data.report.problems.first[0].reason).toMatch(/100,000/);
    });
  });

  describe('running as a job', () => {
    it('shows progress, stops when cancelled, and carries on when started again', async () => {
      const xml = exportOf(Array.from({ length: 8 }, (_, i) => postXml(i + 1)).join(''));
      const up = await upload(xml);
      const id = up.json().data.id as string;
      expect((await call('POST', `${id}/cancel/`)).statusCode).toBe(409);
      await call('POST', `${id}/start/`, key, {});
      expect((await call('GET', `${id}/`)).json().data.status).toBe('queued');
      expect((await call('POST', `${id}/start/`, key, {})).statusCode).toBe(409);
      expect((await call('DELETE', `${id}/`)).statusCode).toBe(409);

      // Cancel arrives while the fourth post is being written: a hook is where a test can stand in the middle
      let seen = 0;
      setHookSource('test-074', (event) => (event !== 'content:post:before_create' ? [] : [{ name: 'watch', kind: 'gate' as const, source: 'module' as const, priority: 1, timeoutMs: 2000, failMode: 'closed' as const, call: async () => {
        if (++seen === 4) expect((await call('POST', `${id}/cancel/`)).statusCode).toBe(200);
        return { allow: true };
      } }]));
      await runQueued();
      const cancelled = (await call('GET', `${id}/`)).json().data;
      expect(cancelled.status).toBe('cancelled');
      // The author and four posts were done; the item in hand was finished, nothing after it was begun
      expect(cancelled.progress.processed).toBe(5);
      expect(await prisma.post.count({ where: { organizationId: org } })).toBe(4);
      expect((await itemsOf(id, '&status=pending')).length).toBe(4);

      setHookSource('test-074', null);
      expect((await call('POST', `${id}/start/`, key, {})).statusCode).toBe(202);
      await runQueued();
      const done = (await call('GET', `${id}/`)).json().data;
      expect(done).toMatchObject({ status: 'completed', progress: { total: 9, processed: 9, created: 9, failed: 0, percent: 100 } });
      expect(await prisma.post.count({ where: { organizationId: org } })).toBe(8);
      // Finished: it cannot be started again, and can be deleted; the content stays
      expect((await call('POST', `${id}/start/`, key, {})).statusCode).toBe(409);
      expect((await call('DELETE', `${id}/`)).statusCode).toBe(200);
      expect((await call('GET', `${id}/`)).statusCode).toBe(404);
      expect(await prisma.post.count({ where: { organizationId: org } })).toBe(8);
    });

    it('a job delivered twice does the work once: the second finds the import busy and asks to look again later', async () => {
      const up = await upload(exportOf(postXml(1) + postXml(2)));
      const id = up.json().data.id as string;
      await call('POST', `${id}/start/`, key, {});
      const results = await Promise.all([processContentImport({ data: { importId: id } }), processContentImport({ data: { importId: id } })]);
      expect(results.map((r) => r.status).sort()).toEqual(['BUSY', 'COMPLETED']);
      expect(requeued).toEqual([id]);
      expect(await prisma.post.count({ where: { organizationId: org } })).toBe(2);
      expect((await call('GET', `${id}/`)).json().data.progress).toMatchObject({ processed: 3, created: 3 });
      // The look-again job, and any later delivery, finds it finished
      expect((await processContentImport({ data: { importId: id } })).status).toBe('COMPLETED');
      expect(await prisma.post.count({ where: { organizationId: org } })).toBe(2);
      expect((await processContentImport({ data: { importId: 'no-such-import' } })).status).toBe('GONE');
    });

    it('a run that died is taken over once it has been quiet, and what it had begun is not made twice', async () => {
      const up = await upload(exportOf(postXml(1) + postXml(2) + postXml(3)));
      const id = up.json().data.id as string;
      await call('POST', `${id}/start/`, key, {});
      queued.length = 0;
      // As a worker leaves things when it dies in the middle of the second post: the author and the first post
      // done, the second post made but not yet marked as this import's, its row still "being worked"
      const author = await prisma.author.create({ data: { organizationId: org, slug: 'ada', firstName: 'Ada', lastName: 'Lovelace', email: 'ada@harbor.example' } });
      const made = (slug: string, title: string, ref: string | null) => prisma.post.create({ data: { organizationId: org, slug, status: 'DRAFT', authorId: author.id, importRef: ref, versions: { create: [{ locale: 'en', versionNumber: 1, status: 'DRAFT', isDraft: true, title, body: `<p>Body ${slug.slice(-1)}</p>`, summary: '' }] } } });
      const startedAt = new Date(Date.now() - 60_000);
      await made('post-1', 'Post 1', 'blog:old.harbor.example:1');
      await made('post-2', 'Post 2', null);
      await prisma.contentImport.update({ where: { id }, data: { status: 'RUNNING', startedAt, runnerId: 'a-dead-run', heartbeatAt: new Date(Date.now() - 30_000), processedItems: 2, createdCount: 2 } });
      await prisma.contentImportItem.updateMany({ where: { importId: id, kind: 'author' }, data: { status: 'done', action: 'created', result: { slug: 'ada' } } });
      await prisma.contentImportItem.updateMany({ where: { importId: id, kind: 'post', sourceId: '1' }, data: { status: 'done', action: 'created' } });
      await prisma.contentImportItem.updateMany({ where: { importId: id, kind: 'post', sourceId: '2' }, data: { status: 'working' } });

      // Half a minute of silence is not death: the import is left to the run that has it
      expect((await importsService.run(id)).status).toBe('BUSY');
      expect(await prisma.post.count({ where: { organizationId: org } })).toBe(2);
      // Quiet for longer than the window: taken over
      expect((await importsService.run(id, console, 10_000)).status).toBe('COMPLETED');
      const posts = await prisma.post.findMany({ where: { organizationId: org }, orderBy: { slug: 'asc' } });
      expect(posts.map((p) => [p.slug, p.importRef])).toEqual([['post-1', 'blog:old.harbor.example:1'], ['post-2', 'blog:old.harbor.example:2'], ['post-3', 'blog:old.harbor.example:3']]);
      expect((await call('GET', `${id}/`)).json().data.progress).toMatchObject({ total: 4, processed: 4, failed: 0 });
      // A post of that slug that was here before the import began is somebody else's, and is not taken up
      const second = await upload(exportOf(postXml(9, { slug: 'post-3' })).replace('old.harbor.example', 'other.harbor.example'));
      await call('POST', `${second.json().data.id}/start/`, key, {});
      await prisma.contentImportItem.updateMany({ where: { importId: second.json().data.id, kind: 'post' }, data: { status: 'retry' } });
      await runQueued();
      expect((await prisma.post.findMany({ where: { organizationId: org, slug: { startsWith: 'post-3' } }, orderBy: { slug: 'asc' } })).map((p) => [p.slug, p.importRef])).toEqual([['post-3', 'blog:old.harbor.example:3'], ['post-3-2', 'blog:other.harbor.example:9']]);
    });

    it('an import that stopped unexpectedly says so, is on record, and can be started again', async () => {
      const up = await upload(exportOf(postXml(1) + postXml(2)));
      const id = up.json().data.id as string;
      await call('POST', `${id}/start/`, key, {});
      queued.length = 0;
      await importsService.abandon(id);
      const stopped = (await call('GET', `${id}/`)).json().data;
      expect(stopped).toMatchObject({ status: 'failed', error: 'The import stopped unexpectedly. Start it again to carry on.' });
      expect((await call('POST', `${id}/start/`, key, {})).statusCode).toBe(202);
      await runQueued();
      expect((await call('GET', `${id}/`)).json().data).toMatchObject({ status: 'completed', error: null, progress: { processed: 3, created: 3 } });
      await getAuditWriter().flush();
      expect((await prisma.auditEvent.findMany({ where: { organizationId: org, action: { in: ['import.failed', 'import.completed'] } }, orderBy: { timestamp: 'asc' } })).map((e) => [e.action, e.outcome])).toEqual([['import.failed', 'failure'], ['import.completed', 'success']]);
      // One that has said nothing for a day while "running" is marked as stopped by the daily clean-up
      const stale = (await upload(exportOf(postXml(5)))).json().data.id as string;
      await prisma.contentImport.update({ where: { id: stale }, data: { status: 'RUNNING', runnerId: 'gone', heartbeatAt: new Date(Date.now() - 25 * 3600_000) } });
      await processContentImport({ data: {} });
      expect((await call('GET', `${stale}/`)).json().data.status).toBe('failed');
    });

    it('hooks fire for each item: a gate can refuse one, which is then reported and does not stop the rest', async () => {
      const seen: string[] = [];
      setHookSource('test-074', (event) => {
        if (event === 'content:post:before_create') return [{ name: 'no-secrets', kind: 'gate' as const, source: 'module' as const, priority: 1, timeoutMs: 2000, failMode: 'closed' as const, call: async (p: any) => (seen.push(p.input.title), { allow: !/secret/i.test(p.input.title), message: 'Titles may not say secret' }) }];
        return [];
      });
      const { id, final } = await imported(exportOf(postXml(1) + postXml(2, { title: 'A secret plan' }) + postXml(3)));
      expect(seen).toEqual(['Post 1', 'A secret plan', 'Post 3']);
      expect(final.progress).toMatchObject({ processed: 4, created: 3, failed: 1 });
      expect((await itemsOf(id, '&status=failed')).map((i) => [i.source_id, i.message])).toEqual([['2', 'Titles may not say secret']]);
      expect(await prisma.post.count({ where: { organizationId: org } })).toBe(2);
    });

    it('imports a few hundred items with their terms', async () => {
      const many = Array.from({ length: 300 }, (_, i) => `<item><title>Post ${i}</title><link>https://old.harbor.example/p/${i}/</link><dc:creator>ada</dc:creator><content:encoded><![CDATA[<p>Body ${i}</p>]]></content:encoded><wp:post_id>${i + 1}</wp:post_id><wp:post_name>p-${i}</wp:post_name><wp:status>publish</wp:status><wp:post_type>post</wp:post_type><category domain="category" nicename="c${i % 7}">C${i % 7}</category><category domain="post_tag" nicename="t${i % 31}">T${i % 31}</category></item>`).join('');
      const { final } = await imported(exportOf(many), { status: 'keep' });
      expect(final).toMatchObject({ status: 'completed', progress: { total: 339, processed: 339, created: 339, failed: 0, redirects: 300 } });
      expect(await prisma.post.count({ where: { organizationId: org, status: 'PUBLISHED' } })).toBe(300);
      expect(await prisma.category.count({ where: { organizationId: org } })).toBe(7);
      expect(await prisma.tag.count({ where: { organizationId: org } })).toBe(31);
    }, 120_000);

    it('cleans up imports never started, and old reports', async () => {
      const day = 24 * 3600_000;
      const a = (await upload(exportOf(postXml(1)))).json().data.id as string;
      const b = (await upload(exportOf(postXml(2)))).json().data.id as string;
      const { id: c } = await imported(exportOf(postXml(3)));
      const { id: d } = await imported(exportOf(postXml(4)));
      await prisma.contentImport.update({ where: { id: a }, data: { createdAt: new Date(Date.now() - 8 * day) } });
      await prisma.contentImport.update({ where: { id: c }, data: { completedAt: new Date(Date.now() - 31 * day) } });
      // A cancelled import still holds the content it read: it goes after a week, not a month
      const e = (await upload(exportOf(postXml(5)))).json().data.id as string;
      const f = (await upload(exportOf(postXml(6)))).json().data.id as string;
      await prisma.contentImport.update({ where: { id: e }, data: { status: 'CANCELLED', startedAt: new Date(Date.now() - 9 * day), completedAt: new Date(Date.now() - 8 * day) } });
      await prisma.contentImport.update({ where: { id: f }, data: { status: 'CANCELLED', startedAt: new Date(Date.now() - 3 * day), completedAt: new Date(Date.now() - 2 * day) } });
      expect(await processContentImport({ data: {} })).toEqual({ status: 'PURGED', processed: 3 });
      expect((await prisma.contentImport.findMany({ where: { organizationId: org }, select: { id: true } })).map((r) => r.id).sort()).toEqual([b, d, f].sort());
      expect(await prisma.contentImportItem.count({ where: { importId: { in: [a, c, e] } } })).toBe(0);
      // Imported content is not part of an import's record
      expect(await prisma.post.count({ where: { organizationId: org } })).toBe(2);
    });
  });

  describe('who may', () => {
    it('only Admins, of the environment the import is in', async () => {
      const mine = (await upload(exportOf(postXml(1)))).json().data.id as string;
      const cases: Array<[PersonName | 'bare write key' | 'read key' | 'no key', number]> = [
        ['superAdmin', 200], ['aOwner', 200], ['aAdmin', 200], ['aEditor', 403], ['aViewer', 403], ['bOwner', 403], ['bare write key', 200], ['read key', 403], ['no key', 401],
      ];
      for (const [who, expected] of cases) {
        const headers = who === 'bare write key' ? key : who === 'read key' ? fx.bearer(fx.env.aDev.read) : who === 'no key' ? null : (fx.as(who, 'aDev') ?? fx.replay(who, 'bDev', 'aDev'));
        expect((await call('GET', '', headers)).statusCode, `${who} lists`).toBe(expected);
        expect((await call('GET', `${mine}/`, headers)).statusCode, `${who} reads`).toBe(expected);
        expect((await call('GET', `${mine}/items/`, headers)).statusCode, `${who} reads items`).toBe(expected);
        if (expected !== 200) {
          expect((await upload(exportOf(postXml(2)), headers)).statusCode, `${who} uploads`).toBe(expected);
          expect((await call('POST', `${mine}/start/`, headers, {})).statusCode, `${who} starts`).toBe(expected);
          expect((await call('POST', `${mine}/cancel/`, headers)).statusCode, `${who} cancels`).toBe(expected);
          expect((await call('DELETE', `${mine}/`, headers)).statusCode, `${who} deletes`).toBe(expected);
        }
      }
      // Refused callers changed nothing
      expect((await call('GET', `${mine}/`)).json().data.status).toBe('ready');
      expect(await prisma.contentImport.count()).toBe(1);
      expect(queued).toEqual([]);

      // Another environment's Admin: the import is not there for them, in any route, and stays untouched
      for (const other of [fx.bearer(fx.env.bDev.write), fx.bearer(fx.env.aProd.write), fx.as('bOwner', 'bDev')!, fx.as('aAdmin', 'aProd')!]) {
        expect((await call('GET', `${mine}/`, other)).statusCode).toBe(404);
        expect((await call('GET', `${mine}/items/`, other)).statusCode).toBe(404);
        expect((await call('POST', `${mine}/start/`, other, {})).statusCode).toBe(404);
        expect((await call('POST', `${mine}/cancel/`, other)).statusCode).toBe(404);
        expect((await call('DELETE', `${mine}/`, other)).statusCode).toBe(404);
        expect((await call('GET', '', other)).json().data).toEqual([]);
      }
      expect(queued).toEqual([]);
      // An Editor of Development who is only a Viewer of Production, and an id that is not one
      expect((await call('POST', `${mine}/start/`, fx.as('aEditor', 'aProd'), {})).statusCode).toBe(403);
      expect((await call('GET', '..%2F..%2Fetc/', key)).statusCode).toBe(404);
    });

    it('checks what start is sent', async () => {
      const id = (await upload(exportOf(postXml(1)))).json().data.id as string;
      for (const bad of [{ status: 'published' }, { media: 'yes' }, { redirects: 1 }, { authors: { ada: 'Not A Slug' } }, { authors: ['ada'] }, { authors: { ada: '' } }, { extra: true }, { status: null }]) {
        expect((await call('POST', `${id}/start/`, key, bad)).statusCode, JSON.stringify(bad)).toBe(422);
      }
      expect(queued).toEqual([]);
      expect((await call('GET', `${id}/items/?kind=comment`)).statusCode).toBe(422);
      expect((await call('GET', '?page_size=1000')).statusCode).toBe(422);
    });

    it('is audited: the upload, the start, what the job did; never content', async () => {
      const { id } = await imported(exportOf(postXml(1, { title: 'A very private title', content: '<p>Private body text</p>' })));
      await call('DELETE', `${id}/`, fx.as('aAdmin', 'aDev'));
      await upload(exportOf(postXml(2)), fx.as('aEditor', 'aDev'));
      await getAuditWriter().flush();
      const events = await prisma.auditEvent.findMany({ where: { organizationId: org, OR: [{ action: { startsWith: 'import.' } }, { path: { startsWith: '/v2/admin/imports' } }] }, orderBy: { timestamp: 'asc' } });
      expect(events.map((e) => [e.action, e.outcome])).toEqual([
        ['import.uploaded', 'success'],
        ['import.started', 'success'],
        ['import.completed', 'success'],
        ['import.deleted', 'success'],
        ['access.denied', 'denied'],
      ]);
      expect(events[2]).toMatchObject({ actorType: 'system', resourceType: 'content_import', resourceId: id, resourceName: 'old.harbor.example' });
      expect(events[2]!.metadata).toMatchObject({ total: 2, processed: 2, created: 2, failed: 0 });
      const text = JSON.stringify(events);
      expect(text).not.toContain('A very private title');
      expect(text).not.toContain('Private body text');
      expect(text).not.toContain('ada@harbor.example');
    });
  });

  it('a copy of the environment keeps where things came from, so that importing the old site again still updates', async () => {
    await imported(fixture('small.xml'));
    const { exportPackage } = await import('../../src/modules/transfer/export.service.js');
    const { importPackage } = await import('../../src/modules/transfer/import.service.js');
    const pkg = JSON.parse(JSON.stringify(await exportPackage(org, { includeMedia: 'inline' })));
    expect(pkg.posts.find((p: { slug: string }) => p.slug === 'winter-harbor').import_ref).toBe('blog:old.harbor.example:101');
    await importPackage(fx.env.bDev.id, pkg, { mode: 'merge' });
    const there = await prisma.post.findFirstOrThrow({ where: { organizationId: fx.env.bDev.id, slug: 'winter-harbor' } });
    expect(there.importRef).toBe('blog:old.harbor.example:101');
    expect((await prisma.page.findFirstOrThrow({ where: { organizationId: fx.env.bDev.id, slug: 'about-team' } })).importRef).toBe('blog:old.harbor.example:111');
  });

  it('a large file that is refused partway still gets its answer: the connection is not cut under the sender', async () => {
    const { request } = await import('node:http');
    const address = await app.listen({ port: 0, host: '127.0.0.1' });
    const send = (body: Buffer) =>
      new Promise<{ status: number; body: string }>((resolve, reject) => {
        const req = request(`${address}/v2/admin/imports/blog/`, { method: 'POST', headers: { ...key, 'content-type': 'application/xml', 'content-length': String(body.length) } }, (res) => {
          let text = '';
          res.on('data', (c: Buffer) => (text += c.toString()));
          res.on('end', () => resolve({ status: res.statusCode ?? 0, body: text }));
        });
        req.on('error', reject);
        // In pieces, as a real upload arrives: the refusal comes while most of the file is still on its way
        let at = 0;
        const more = () => {
          if (at >= body.length) return void req.end();
          req.write(body.subarray(at, (at += 256 * 1024)), () => setTimeout(more, 2));
        };
        more();
      });
    // A flood of attributes in the first kilobytes, then megabytes more
    const flood = Buffer.from(`<?xml version="1.0"?><rss ${NS}><channel><title>T</title><link>https://old.harbor.example</link><item><category ${Array.from({ length: 500_000 }, (_, i) => `a${i}="1"`).join(' ')}>x</category></item></channel></rss>`);
    expect(flood.length).toBeGreaterThan(5 * 1024 * 1024);
    const refused = await send(flood);
    expect(refused.status).toBe(413);
    expect(JSON.parse(refused.body).code).toBe('IMPORT_TOO_LARGE');
    // A declaration in the first line of a long file
    const declared = await send(Buffer.concat([Buffer.from(`<?xml version="1.0"?><!DOCTYPE x [<!ENTITY a "b">]><rss ${NS}><channel><title>&a;</title>`), Buffer.alloc(4 * 1024 * 1024, 0x20)]));
    expect(declared.status).toBe(422);
    expect(JSON.parse(declared.body).code).toBe('IMPORT_DOCTYPE');
    // And the server is still there for the next request
    expect((await send(Buffer.from(exportOf(postXml(1))))).status).toBe(201);
    expect(await prisma.contentImport.count({ where: { organizationId: org } })).toBe(1);
  }, 60_000);

  it('the service refuses to run what is not queued', async () => {
    const id = (await upload(exportOf(postXml(1)))).json().data.id as string;
    expect(await importsService.run(id)).toEqual({ status: 'READY', processed: 0 });
    expect(await prisma.post.count({ where: { organizationId: org } })).toBe(0);
  });
});
