/**
 * Spec 075: versioned documentation workspaces, through the routes.
 */
import { describe, it, expect, beforeAll, afterAll, beforeEach, afterEach } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { buildApp } from '../../src/app.js';
import { prisma } from '../../src/shared/database/client.js';
import { getAuditWriter } from '../../src/shared/audit/writer.js';
import { setMembersSource } from '../../src/modules/notes/members.js';
import { localizationService } from '../../src/modules/localization/localization.service.js';
import { exportPackage } from '../../src/modules/transfer/export.service.js';
import { importPackage } from '../../src/modules/transfer/import.service.js';
import { createAccessFixture, type AccessFixture, type PersonName } from './fixtures.js';

describe('documentation workspaces (database)', () => {
  let app: FastifyInstance;
  let fx: AccessFixture;
  let key: Record<string, string>;
  let org: string;
  type Method = 'GET' | 'POST' | 'PATCH' | 'DELETE';
  const admin = (method: Method, path: string, headers: Record<string, string> | null = key, payload?: unknown) =>
    app.inject({ method, url: `/v2/admin/docs/${path}`, ...(headers && { headers }), ...(payload !== undefined && { payload: payload as object }) });
  const read = (path: string, who: 'read' | 'write' = 'read') => app.inject({ method: 'GET', url: `/v2/docs/${path}`, headers: fx.bearer(fx.env.aDev[who]) });
  const ok = async (res: Awaited<ReturnType<typeof admin>>, status = 200) => {
    expect(res.statusCode, res.body).toBe(status);
    return res.json().data;
  };
  const page = (label: string, body: object) => admin('POST', `api/versions/${label}/pages/`, key, body);
  const latestOf = async () => (await prisma.docVersion.findMany({ where: { workspace: { organizationId: org, key: 'api' }, isLatest: true } })).map((v) => v.label);

  /** A workspace `api` with version 1.0: intro, guides > install > linux, guides > upgrade; all published */
  async function world() {
    await ok(await admin('POST', '', key, { key: 'api', name: 'API docs' }), 201);
    await ok(await admin('POST', 'api/versions/', key, { label: '1.0' }), 201);
    const p = async (slug: string, title: string, parent: string | null, extra: object = {}) => ok(await page('1.0', { slug, title, body: `<p>${title} in 1.0</p>`, status: 'published', ...(parent && { parent }), ...extra }), 201);
    await p('intro', 'Introduction', null);
    await p('guides', 'Guides', null);
    await p('install', 'Install', 'guides', { summary: 'How to install' });
    await p('linux', 'On Linux', 'install');
    await p('upgrade', 'Upgrade', 'guides');
    await ok(await admin('PATCH', 'api/versions/1.0/', key, { status: 'published' }));
    await app.inject({ method: 'PUT', url: '/v2/admin/seo/site/', headers: key, payload: { name: 'Harbor', base_url: 'https://harbor.example', noindex: false } });
  }

  beforeAll(async () => {
    app = await buildApp({ logger: false });
    await app.ready();
  });
  afterAll(async () => app.close());
  beforeEach(async () => {
    fx = await createAccessFixture();
    key = fx.bearer(fx.env.aDev.write);
    org = fx.env.aDev.id;
    setMembersSource(async () => [
      { email: fx.people.aEditor.email, name: 'Ed', role: 'EDITOR' },
      { email: fx.people.aViewer.email, name: 'Vi', role: 'VIEWER' },
      { email: fx.people.aAdmin.email, name: 'Ad', role: 'ADMIN' },
    ]);
  });
  afterEach(() => setMembersSource(null));

  describe('workspaces and versions', () => {
    it('a workspace has versions; the first one published becomes the latest', async () => {
      const made = await ok(await admin('POST', '', key, { key: 'api', name: 'API docs' }), 201);
      expect(made).toMatchObject({ key: 'api', name: 'API docs', url_pattern: '/docs/{workspace}/{version}/{path}', locales: null, latest: null, versions: [], maintainers: [] });
      expect((await admin('POST', '', key, { key: 'api', name: 'Again' })).statusCode).toBe(409);
      const v = await ok(await admin('POST', 'api/versions/', key, { label: '1.0' }), 201);
      expect(v).toMatchObject({ version: { label: '1.0', status: 'draft', is_latest: false }, copied: 0, copied_from: null });
      expect(await latestOf()).toEqual([]);
      // A draft cannot be the latest
      expect((await admin('POST', 'api/versions/1.0/make-latest/')).statusCode).toBe(409);
      const published = await ok(await admin('PATCH', 'api/versions/1.0/', key, { status: 'published' }));
      expect(published).toMatchObject({ latest: '1.0', versions: [{ label: '1.0', status: 'published', is_latest: true, indexable: true }] });
      // A second published version does not take the mark by itself
      await ok(await admin('POST', 'api/versions/', key, { label: '2.0', copy_from: null }), 201);
      await ok(await admin('PATCH', 'api/versions/2.0/', key, { status: 'published' }));
      expect(await latestOf()).toEqual(['1.0']);
      expect((await ok(await admin('POST', 'api/versions/2.0/make-latest/'))).latest).toBe('2.0');
      expect(await latestOf()).toEqual(['2.0']);
      // Again: nothing changes
      await ok(await admin('POST', 'api/versions/2.0/make-latest/'));
      expect(await latestOf()).toEqual(['2.0']);
    });

    it('exactly one version is the latest, also when several people switch at once', async () => {
      await world();
      for (const label of ['2.0', '3.0', '4.0']) {
        await ok(await admin('POST', 'api/versions/', key, { label, copy_from: null }), 201);
        await ok(await admin('PATCH', `api/versions/${label}/`, key, { status: 'published' }));
      }
      for (let round = 0; round < 5; round++) {
        const results = await Promise.all(['1.0', '2.0', '3.0', '4.0', '2.0', '3.0'].map((label) => admin('POST', `api/versions/${label}/make-latest/`)));
        expect(results.every((r) => r.statusCode === 200), results.map((r) => r.statusCode).join()).toBe(true);
        const latest = await latestOf();
        expect(latest, `round ${round}`).toHaveLength(1);
        // What every later read says is the one the database holds
        expect((await ok(await admin('GET', 'api/'))).latest).toBe(latest[0]);
      }
      // The database itself refuses a second mark, whatever the code does
      const other = await prisma.docVersion.findFirstOrThrow({ where: { workspace: { organizationId: org }, isLatest: false } });
      await expect(prisma.docVersion.update({ where: { id: other.id }, data: { isLatest: true } })).rejects.toThrow();
    });

    it('the latest version cannot be archived, unpublished or deleted; a draft version can be deleted, its pages go to the trash', async () => {
      await world();
      for (const status of ['archived', 'draft']) {
        const res = await admin('PATCH', 'api/versions/1.0/', key, { status });
        expect(res.statusCode).toBe(409);
        expect(res.json().message).toMatch(/latest version/);
      }
      expect((await admin('DELETE', 'api/versions/1.0/')).statusCode).toBe(409);
      expect((await admin('DELETE', 'api/')).statusCode).toBe(409);
      const next = await ok(await admin('POST', 'api/versions/', key, { label: 'next' }), 201);
      expect(next.copied).toBe(5);
      const before = await prisma.page.count({ where: { organizationId: org, deletedAt: null } });
      const deleted = await admin('DELETE', 'api/versions/next/');
      expect(deleted.json()).toEqual({ deleted: true, pages: 5 });
      expect(await prisma.page.count({ where: { organizationId: org, deletedAt: null } })).toBe(before - 5);
      expect(await prisma.page.count({ where: { organizationId: org, deletedAt: { not: null } } })).toBe(5);
      expect((await ok(await admin('GET', 'api/'))).versions.map((v: { label: string }) => v.label)).toEqual(['1.0']);
      // A published version that is not the latest can be archived, and is then not delivered
      await ok(await admin('POST', 'api/versions/', key, { label: '2.0' }), 201);
      await ok(await admin('PATCH', 'api/versions/2.0/', key, { status: 'published' }));
      await ok(await admin('POST', 'api/versions/2.0/make-latest/'));
      await ok(await admin('PATCH', 'api/versions/1.0/', key, { status: 'archived' }));
      expect((await read('api/1.0/')).statusCode).toBe(404);
      expect((await read('api/1.0/intro/')).statusCode).toBe(404);
      expect((await admin('DELETE', 'api/versions/1.0/')).statusCode).toBe(409);
    });

    it('checks labels, keys and patterns', async () => {
      for (const bad of [{ key: 'API', name: 'x' }, { key: 'a b', name: 'x' }, { key: 'api' }, { key: 'api', name: '' }, { key: 'api', name: 'x', url_pattern: '/docs/{version}' }, { key: 'api', name: 'x', url_pattern: 'docs/{path}' }, { key: 'api', name: 'x', url_pattern: '/docs/{path}/{secret}' }, { key: 'api', name: 'x', url_pattern: '/docs//{path}' }, { key: 'api', name: 'x', extra: 1 }]) {
        expect((await admin('POST', '', key, bad)).statusCode, JSON.stringify(bad)).toBe(422);
      }
      await ok(await admin('POST', '', key, { key: 'api', name: 'API docs', url_pattern: '/reference/{version}/{path}' }), 201);
      for (const bad of ['latest', 'Latest', '', 'a b', '../x', 'x/y', '-x', 'v'.repeat(41)]) expect((await admin('POST', 'api/versions/', key, { label: bad })).statusCode, bad).toBe(422);
      await ok(await admin('POST', 'api/versions/', key, { label: '2.0-rc_1' }), 201);
      expect((await admin('POST', 'api/versions/', key, { label: '2.0-RC_1' })).statusCode).toBe(409);
      expect((await admin('POST', 'api/versions/', key, { label: '3.0', copy_from: 'nope' })).statusCode).toBe(422);
      expect((await admin('PATCH', 'api/versions/2.0-rc_1/', key, {})).statusCode).toBe(422);
      expect((await admin('PATCH', 'api/versions/2.0-rc_1/', key, { status: 'live' })).statusCode).toBe(422);
      // Names in the address that are not names are things that do not exist
      expect((await admin('GET', 'NOPE/')).statusCode).toBe(404);
      expect((await admin('GET', 'api/versions/..%2F/pages/')).statusCode).toBe(404);
      expect((await admin('PATCH', 'api/versions/2.0-rc_1/', key, { label: '2.0' })).statusCode).toBe(200);
      expect((await admin('GET', 'api/versions/2.0/pages/')).statusCode).toBe(200);
    });
  });

  describe('pages', () => {
    it('make a tree, in order, with paths', async () => {
      await world();
      const { pages } = await ok(await admin('GET', 'api/versions/1.0/pages/'));
      expect(pages.map((p: { path: string; depth: number; order: number; parent: string | null; status: string }) => [p.path, p.depth, p.order, p.parent, p.status])).toEqual([
        ['intro', 0, 0, null, 'published'],
        ['guides', 0, 1, null, 'published'],
        ['guides/install', 1, 0, 'guides', 'published'],
        ['guides/install/linux', 2, 0, 'install', 'published'],
        ['guides/upgrade', 1, 1, 'guides', 'published'],
      ]);
      // They are pages: each has an id and a slug the page editor uses, and no page type
      const row = await prisma.page.findFirstOrThrow({ where: { organizationId: org, docSlug: 'linux' }, include: { versions: true } });
      expect(row).toMatchObject({ pageTypeId: null, id: pages[3].id, slug: pages[3].page_slug });
      expect(row.slug).toMatch(/^doc-[a-z0-9]+-linux$/);
      expect(row.versions[0]!.fields).toEqual({ title: 'On Linux', body: '<p>On Linux in 1.0</p>' });
    });

    it('move, reorder, rename and delete', async () => {
      await world();
      // Under itself, or under something below it: refused
      for (const parent of ['guides', 'install', 'linux']) expect((await admin('PATCH', 'api/versions/1.0/pages/guides/', key, { parent })).statusCode, parent).toBe(422);
      expect((await admin('PATCH', 'api/versions/1.0/pages/upgrade/', key, { parent: 'nope' })).statusCode).toBe(422);
      // Upgrade before install; linux to the top
      await ok(await admin('PATCH', 'api/versions/1.0/pages/upgrade/', key, { order: 0 }));
      await ok(await admin('PATCH', 'api/versions/1.0/pages/install/', key, { order: 1 }));
      await ok(await admin('PATCH', 'api/versions/1.0/pages/linux/', key, { parent: null, order: 5 }));
      const paths = async () => (await ok(await admin('GET', 'api/versions/1.0/pages/'))).pages.map((p: { path: string }) => p.path);
      expect(await paths()).toEqual(['intro', 'guides', 'guides/upgrade', 'guides/install', 'linux']);
      // A rename keeps the page (its id, its history) and changes its path and what is under it
      const before = (await ok(await admin('GET', 'api/versions/1.0/pages/'))).pages.find((p: { slug: string }) => p.slug === 'guides');
      const renamed = await ok(await admin('PATCH', 'api/versions/1.0/pages/guides/', key, { slug: 'how-to', title: 'How to' }));
      expect(renamed).toMatchObject({ id: before.id, slug: 'how-to', title: 'How to' });
      expect(renamed.page_slug).not.toBe(before.page_slug);
      expect(await paths()).toEqual(['intro', 'how-to', 'how-to/upgrade', 'how-to/install', 'linux']);
      expect((await read('api/1.0/how-to/install/')).statusCode).toBe(200);
      expect((await read('api/1.0/guides/install/')).statusCode).toBe(404);
      // No redirect is made for it: a doc page has no address as a page
      expect(await prisma.redirect.count({ where: { organizationId: org } })).toBe(0);
      // A name that is taken; a slug that is not one
      expect((await admin('PATCH', 'api/versions/1.0/pages/intro/', key, { slug: 'linux' })).statusCode).toBe(409);
      expect((await page('1.0', { slug: 'intro', title: 'Again' })).statusCode).toBe(409);
      expect((await page('1.0', { slug: 'Not A Slug', title: 'x' })).statusCode).toBe(422);
      expect((await page('1.0', { slug: 'x', title: '' })).statusCode).toBe(422);
      // Deleting a page with pages under it moves them up to where it was
      expect((await admin('DELETE', 'api/versions/1.0/pages/how-to/')).statusCode).toBe(200);
      expect(await paths()).toEqual(['intro', 'upgrade', 'install', 'linux']);
      expect((await admin('DELETE', 'api/versions/1.0/pages/how-to/')).statusCode).toBe(404);
      // Its name is free again
      expect((await page('1.0', { slug: 'how-to', title: 'How to, again' })).statusCode).toBe(201);
    });

    it('the page routes cannot rename a doc page, and deleting one there moves its children up too', async () => {
      await world();
      const { pages } = await ok(await admin('GET', 'api/versions/1.0/pages/'));
      const guides = pages.find((p: { slug: string }) => p.slug === 'guides');
      const renamed = await app.inject({ method: 'PATCH', url: `/v2/pages/*/${guides.page_slug}/`, headers: key, payload: { slug: 'my-own-name' } });
      expect(renamed.statusCode).toBe(422);
      expect(renamed.body).toMatch(/documentation page/);
      expect((await app.inject({ method: 'DELETE', url: `/v2/pages/*/${guides.page_slug}/`, headers: key })).statusCode).toBeLessThan(300);
      expect((await ok(await admin('GET', 'api/versions/1.0/pages/'))).pages.map((p: { path: string }) => p.path)).toEqual(['install', 'install/linux', 'intro', 'upgrade']);
      // A name held by a page in the trash can be taken by a rename
      expect((await ok(await admin('PATCH', 'api/versions/1.0/pages/intro/', key, { slug: 'guides' }))).slug).toBe('guides');
      expect((await read('api/1.0/guides/')).json().data.title).toBe('Introduction');
    });

    it('nest at most six deep', async () => {
      await ok(await admin('POST', '', key, { key: 'api', name: 'API docs' }), 201);
      await ok(await admin('POST', 'api/versions/', key, { label: '1.0' }), 201);
      let parent: string | null = null;
      for (let depth = 1; depth <= 6; depth++) {
        expect((await page('1.0', { slug: `d${depth}`, title: `D${depth}`, ...(parent && { parent }) })).statusCode, `depth ${depth}`).toBe(201);
        parent = `d${depth}`;
      }
      expect((await page('1.0', { slug: 'd7', title: 'D7', parent: 'd6' })).statusCode).toBe(422);
    });

    it('are pages in every other way: history, review notes, access, and the page editor\'s own routes', async () => {
      await world();
      const { pages } = await ok(await admin('GET', 'api/versions/1.0/pages/'));
      const intro = pages.find((p: { slug: string }) => p.slug === 'intro');
      await ok(await admin('PATCH', 'api/versions/1.0/pages/intro/', key, { body: '<p>Changed</p>', status: 'draft' }));
      expect((await ok(await admin('GET', 'api/versions/1.0/pages/'))).pages.find((p: { slug: string }) => p.slug === 'intro').has_unpublished_changes).toBe(true);
      const history = await app.inject({ method: 'GET', url: `/v2/content/page/${intro.id}/versions/`, headers: key });
      expect(history.statusCode).toBe(200);
      expect(history.json().data.length).toBeGreaterThanOrEqual(2);
      const note = await app.inject({ method: 'POST', url: `/v2/content/page/${intro.id}/notes/`, headers: key, payload: { type: 'question', body: 'Is this still right?' } });
      expect(note.statusCode, note.body).toBe(201);
      // The page editor reads and saves it by its page slug
      const editor = await app.inject({ method: 'GET', url: `/v2/pages/*/${intro.page_slug}/?preview=1`, headers: key });
      expect(editor.statusCode).toBe(200);
      expect(editor.json().data.fields.body).toBe('<p>Changed</p>');
      expect((await app.inject({ method: 'PATCH', url: `/v2/pages/*/${intro.page_slug}/`, headers: key, payload: { status: 'published', fields: { title: 'Introduction', body: '<p>From the editor</p>' } } })).statusCode).toBe(202);
      expect((await read('api/1.0/intro/')).json().data.fields.body).toBe('<p>From the editor</p>');
      // Visitor access
      await ok(await admin('PATCH', 'api/versions/1.0/pages/install/', key, { access: { mode: 'restricted', tags: ['members'] } }));
      const tree = (await read('api/1.0/')).json().data.pages;
      expect(JSON.stringify(tree)).not.toContain('install');
      // A restricted page takes what is under it out of reach too: a page is reached through its parents
      expect(JSON.stringify(tree)).not.toContain('linux');
      expect((await read('api/1.0/guides/install/')).statusCode).toBe(404);
      expect((await read('api/1.0/guides/install/linux/')).statusCode).toBe(404);
      expect((await read('api/1.0/guides/install/?preview=1', 'write')).statusCode).toBe(200);
    });

    it('are in no ordinary page route', async () => {
      await world();
      await app.inject({ method: 'POST', url: '/v2/pages/', headers: key, payload: { page_type: null, slug: 'plain', status: 'published', fields: { title: 'Plain page with Introduction in it' } } });
      const list = async (url: string, who: 'read' | 'write' = 'read') => (await app.inject({ method: 'GET', url, headers: fx.bearer(fx.env.aDev[who]) })).json();
      expect((await list('/v2/pages/*/')).data.map((p: { slug: string }) => p.slug)).toEqual(['plain']);
      expect((await list('/v2/pages/*/')).meta.count).toBe(1);
      expect((await list('/v2/pages/*/?preview=1', 'write')).data.map((p: { slug: string }) => p.slug)).toEqual(['plain']);
      expect((await list('/v2/pages/search/?query=Introduction')).data.map((p: { slug: string }) => p.slug)).toEqual(['plain']);
      const slug = (await prisma.page.findFirstOrThrow({ where: { organizationId: org, docSlug: 'intro' } })).slug;
      expect((await app.inject({ method: 'GET', url: `/v2/pages/*/${slug}/`, headers: fx.bearer(fx.env.aDev.read) })).statusCode).toBe(404);
      expect((await app.inject({ method: 'GET', url: `/v2/pages/*/${slug}/`, headers: key })).statusCode).toBe(404);
    });
  });

  describe('a new version', () => {
    it('is a draft with a copy of the latest version\'s pages, as drafts, tree and all', async () => {
      await world();
      await ok(await admin('PATCH', 'api/versions/1.0/pages/upgrade/', key, { access: { mode: 'restricted', tags: ['members'] }, seo: { description: 'How to upgrade' } }));
      // An edit that is still a draft on a published page is what gets copied: the newest content
      await ok(await admin('PATCH', 'api/versions/1.0/pages/intro/', key, { body: '<p>Newest, not yet live</p>', status: 'draft' }));
      await ok(await admin('DELETE', 'api/versions/1.0/pages/linux/'));
      const before = await prisma.pageVersion.count({ where: { page: { organizationId: org } } });

      const made = await ok(await admin('POST', 'api/versions/', key, { label: '2.0' }), 201);
      expect(made).toMatchObject({ version: { label: '2.0', status: 'draft', is_latest: false }, copied: 4, copied_from: '1.0' });
      const copy = (await ok(await admin('GET', 'api/versions/2.0/pages/'))).pages;
      expect(copy.map((p: { path: string; status: string; order: number }) => [p.path, p.status, p.order])).toEqual([
        ['intro', 'draft', 0], ['guides', 'draft', 1], ['guides/install', 'draft', 0], ['guides/upgrade', 'draft', 1],
      ]);
      const original = (await ok(await admin('GET', 'api/versions/1.0/pages/'))).pages;
      // New pages, not the same ones: ids and page slugs differ
      expect(copy.map((p: { id: string }) => p.id).some((id: string) => original.map((o: { id: string }) => o.id).includes(id))).toBe(false);
      const intro = await prisma.page.findFirstOrThrow({ where: { organizationId: org, docSlug: 'intro', docVersion: { label: '2.0' } }, include: { versions: true } });
      expect(intro.versions).toHaveLength(1);
      expect(intro.versions[0]).toMatchObject({ versionNumber: 1, isDraft: true, status: 'DRAFT', title: 'Introduction' });
      expect((intro.versions[0]!.fields as { body: string }).body).toBe('<p>Newest, not yet live</p>');
      const upgrade = await prisma.page.findFirstOrThrow({ where: { organizationId: org, docSlug: 'upgrade', docVersion: { label: '2.0' } }, include: { versions: true } });
      expect(upgrade).toMatchObject({ accessMode: 'RESTRICTED', accessTags: ['members'], status: 'DRAFT' });
      expect(upgrade.versions[0]!.seo).toMatchObject({ description: 'How to upgrade' });
      // The source is untouched
      expect(await prisma.pageVersion.count({ where: { page: { organizationId: org, docVersion: { label: '1.0' } } } })).toBe(before);
      expect((await read('api/1.0/intro/')).json().data.fields.body).toBe('<p>Introduction in 1.0</p>');
      // Nothing of the new version is delivered: it is a draft, and so are its pages
      expect((await read('api/2.0/')).statusCode).toBe(404);
      expect((await read('api/2.0/?preview=1', 'write')).json().data.pages.map((p: { slug: string }) => p.slug)).toEqual(['intro', 'guides']);
      // Editing the copy does not touch the original
      await ok(await admin('PATCH', 'api/versions/2.0/pages/guides/', key, { title: 'Guides for 2.0', status: 'published' }));
      expect((await read('api/1.0/guides/')).json().data.title).toBe('Guides');
    });

    it('copies from a named version, or from none', async () => {
      await world();
      await ok(await admin('POST', 'api/versions/', key, { label: '2.0', copy_from: null }), 201);
      await ok(await page('2.0', { slug: 'only-in-two', title: 'Only in two' }), 201);
      expect((await ok(await admin('POST', 'api/versions/', key, { label: '2.1', copy_from: '2.0' }), 201)).copied).toBe(1);
      expect((await ok(await admin('POST', 'api/versions/', key, { label: '1.1', copy_from: '1.0' }), 201)).copied).toBe(5);
      expect((await ok(await admin('POST', 'api/versions/', key, { label: '3.0', copy_from: 'latest' }), 201)).copied_from).toBe('1.0');
    });

    it('is all or nothing: a copy that cannot finish leaves no version behind', async () => {
      await world();
      // The database refuses the third page of the copy (a trigger stands in for any failure part-way)
      const count = await prisma.docVersion.count();
      const pagesBefore = await prisma.page.count();
      await prisma.$executeRawUnsafe(`CREATE OR REPLACE FUNCTION refuse_third_copy() RETURNS trigger AS $$ BEGIN IF NEW."docSlug" = 'install' AND NEW.status = 'DRAFT' THEN RAISE EXCEPTION 'no'; END IF; RETURN NEW; END; $$ LANGUAGE plpgsql`);
      await prisma.$executeRawUnsafe(`CREATE TRIGGER refuse_third_copy BEFORE INSERT ON "Page" FOR EACH ROW EXECUTE FUNCTION refuse_third_copy()`);
      try {
        const res = await admin('POST', 'api/versions/', key, { label: '2.0' });
        expect(res.statusCode).toBe(500);
      } finally {
        await prisma.$executeRawUnsafe(`DROP TRIGGER refuse_third_copy ON "Page"`);
        await prisma.$executeRawUnsafe(`DROP FUNCTION refuse_third_copy()`);
      }
      expect(await prisma.docVersion.count()).toBe(count);
      expect(await prisma.page.count()).toBe(pagesBefore);
      expect((await ok(await admin('POST', 'api/versions/', key, { label: '2.0' }), 201)).copied).toBe(5);
    });
  });

  describe('delivery', () => {
    it('lists workspaces, a version\'s tree and a page by its path; `latest` is the latest version', async () => {
      await world();
      expect((await read('')).json().data).toEqual([expect.objectContaining({ key: 'api', name: 'API docs', latest: '1.0', versions: [expect.objectContaining({ label: '1.0', is_latest: true })] })]);
      expect((await read('')).body).not.toContain('maintainers');
      expect((await read('api/')).json().data.latest).toBe('1.0');
      const tree = (await read('api/1.0/')).json().data;
      expect(tree).toMatchObject({ workspace: { key: 'api', name: 'API docs' }, version: { label: '1.0', is_latest: true }, locale: 'en' });
      expect(tree.pages).toEqual([
        { slug: 'intro', path: 'intro', title: 'Introduction', summary: null, children: [] },
        { slug: 'guides', path: 'guides', title: 'Guides', summary: null, children: [
          { slug: 'install', path: 'guides/install', title: 'Install', summary: 'How to install', children: [{ slug: 'linux', path: 'guides/install/linux', title: 'On Linux', summary: null, children: [] }] },
          { slug: 'upgrade', path: 'guides/upgrade', title: 'Upgrade', summary: null, children: [] },
        ] },
      ]);
      expect((await read('api/latest/')).json().data.pages).toEqual(tree.pages);

      const page = (await read('api/latest/guides/install/')).json().data;
      expect(page).toMatchObject({
        slug: 'install', path: 'guides/install', title: 'Install', status: 'published', locale: 'en',
        fields: { title: 'Install', body: '<p>Install in 1.0</p>', summary: 'How to install' },
        access: { mode: 'public', tags: [] },
        breadcrumbs: [{ title: 'Guides', path: 'guides' }, { title: 'Install', path: 'guides/install' }],
        previous: { title: 'Guides', path: 'guides' },
        next: { title: 'On Linux', path: 'guides/install/linux' },
        workspace: { key: 'api', name: 'API docs' },
        version: { label: '1.0', is_latest: true },
        latest: { label: '1.0', path: null },
      });
      expect(page.id).toBeUndefined();
      expect((await read('api/1.0/intro/')).json().data).toMatchObject({ previous: null, next: { path: 'guides' } });
      expect((await read('api/1.0/guides/upgrade/')).json().data.next).toBeNull();
    });

    it('a path must be the page\'s real path; what does not exist is not found', async () => {
      await world();
      for (const wrong of ['api/1.0/install/', 'api/1.0/intro/install/', 'api/1.0/guides/linux/', 'api/1.0/guides/install/linux/extra/', 'api/1.0/nope/', 'api/9.9/intro/', 'nope/1.0/intro/', 'api/1.0/Guides/', 'api/1.0/guides/..%2Fintro/', 'api/latestx/intro/']) {
        expect((await read(wrong)).statusCode, wrong).toBe(404);
      }
      expect((await app.inject({ method: 'GET', url: '/v2/docs/api/1.0/intro/' })).statusCode).toBe(401);
      expect((await app.inject({ method: 'GET', url: '/v2/docs/api/1.0/intro/', headers: fx.bearer(fx.env.bDev.read) })).statusCode).toBe(404);
      expect((await app.inject({ method: 'GET', url: '/v2/docs/', headers: fx.bearer(fx.env.bDev.read) })).json().data).toEqual([]);
    });

    it('drafts are for a write key with preview: a draft page, a draft edit, a draft version', async () => {
      await world();
      await ok(await page('1.0', { slug: 'unfinished', title: 'Unfinished' }), 201);
      await ok(await admin('PATCH', 'api/versions/1.0/pages/intro/', key, { title: 'Introduction, revised', status: 'draft' }));
      expect((await read('api/1.0/unfinished/')).statusCode).toBe(404);
      expect(JSON.stringify((await read('api/1.0/')).json().data.pages)).not.toContain('unfinished');
      expect((await read('api/1.0/intro/')).json().data.title).toBe('Introduction');
      expect((await read('api/1.0/?preview=1')).statusCode).toBe(403);
      // A write key without preview reads as a site does
      expect((await read('api/1.0/unfinished/', 'write')).statusCode).toBe(404);
      const preview = (await read('api/1.0/intro/?preview=1', 'write')).json().data;
      expect(preview).toMatchObject({ title: 'Introduction, revised', has_unpublished_changes: true });
      expect(preview.id).toBeTruthy();
      expect((await read('api/1.0/unfinished/?preview=1', 'write')).statusCode).toBe(200);
      await ok(await admin('POST', 'api/versions/', key, { label: 'next' }), 201);
      expect((await read('')).json().data[0].versions.map((v: { label: string }) => v.label)).toEqual(['1.0']);
      expect((await read('?preview=1', 'write')).json().data[0].versions.map((v: { label: string }) => v.label)).toEqual(['1.0', 'next']);
      // A workspace with nothing published is not on any site
      await ok(await admin('POST', '', key, { key: 'internal', name: 'Internal' }), 201);
      expect((await read('')).json().data.map((w: { key: string }) => w.key)).toEqual(['api']);
      expect((await read('internal/')).statusCode).toBe(404);
    });

    it('search engines: the latest version is canonical and indexed; an older one points at it and is noindex', async () => {
      await world();
      await ok(await admin('POST', 'api/versions/', key, { label: '2.0' }), 201);
      for (const slug of ['intro', 'guides', 'install', 'upgrade']) await ok(await admin('PATCH', `api/versions/2.0/pages/${slug}/`, key, { status: 'published' }));
      await ok(await admin('PATCH', 'api/versions/2.0/', key, { status: 'published' }));
      const seo = async (path: string) => (await read(path)).json().data.seo;
      // Before the switch: 1.0 is the latest
      expect(await seo('api/1.0/guides/install/')).toMatchObject({ canonical: 'https://harbor.example/docs/api/1.0/guides/install', robots: expect.stringMatching(/^index/) });
      expect(await seo('api/2.0/guides/install/')).toMatchObject({ canonical: 'https://harbor.example/docs/api/1.0/guides/install', robots: expect.stringMatching(/^noindex/) });

      await ok(await admin('POST', 'api/versions/2.0/make-latest/'));
      const old = (await read('api/1.0/guides/install/')).json().data;
      expect(old.seo).toMatchObject({ canonical: 'https://harbor.example/docs/api/2.0/guides/install', robots: expect.stringMatching(/^noindex/) });
      expect(old.latest).toEqual({ label: '2.0', path: 'guides/install' });
      expect(await seo('api/latest/guides/install/')).toMatchObject({ canonical: 'https://harbor.example/docs/api/2.0/guides/install', robots: expect.stringMatching(/^index/) });
      // A page the latest version does not have (linux is still a draft there) is its own canonical, and still noindex
      const linux = (await read('api/1.0/guides/install/linux/')).json().data;
      expect(linux.seo).toMatchObject({ canonical: 'https://harbor.example/docs/api/1.0/guides/install/linux', robots: expect.stringMatching(/^noindex/) });
      expect(linux.latest).toEqual({ label: '2.0', path: null });
      // An older version marked indexable is found in its own right: indexed, and its own canonical
      await ok(await admin('PATCH', 'api/versions/1.0/', key, { indexable: true }));
      expect(await seo('api/1.0/guides/install/')).toMatchObject({ canonical: 'https://harbor.example/docs/api/1.0/guides/install', robots: expect.stringMatching(/^index/) });
      await ok(await admin('PATCH', 'api/versions/1.0/', key, { indexable: false }));
      // The workspace's own pattern
      await ok(await admin('PATCH', 'api/', key, { url_pattern: '/reference/{version}/{path}' }));
      expect((await seo('api/latest/intro/')).canonical).toBe('https://harbor.example/reference/2.0/intro');
      // An item's own canonical URL still wins
      await ok(await admin('PATCH', 'api/versions/2.0/pages/intro/', key, { seo: { canonical_url: 'https://elsewhere.example/intro' } }));
      expect((await seo('api/latest/intro/')).canonical).toBe('https://elsewhere.example/intro');
    });

    it('the sitemap and llms.txt list the latest version\'s pages at their docs addresses, and nothing else of the docs', async () => {
      await world();
      await ok(await admin('POST', 'api/versions/', key, { label: '2.0' }), 201);
      for (const slug of ['intro', 'guides', 'install']) await ok(await admin('PATCH', `api/versions/2.0/pages/${slug}/`, key, { status: 'published' }));
      await ok(await admin('PATCH', 'api/versions/2.0/', key, { status: 'published' }));
      await ok(await admin('POST', 'api/versions/2.0/make-latest/'));
      await ok(await admin('PATCH', 'api/versions/2.0/pages/install/', key, { access: { mode: 'restricted', tags: ['members'] } }));
      await ok(await admin('POST', 'api/versions/', key, { label: 'next' }), 201);
      const get = async (url: string) => (await app.inject({ method: 'GET', url, headers: fx.bearer(fx.env.aDev.read) })).body;
      const sitemap = await get('/v2/seo/sitemaps/pages.xml');
      const urls = [...sitemap.matchAll(/<loc>([^<]+)<\/loc>/g)].map((m) => m[1]).sort();
      // 2.0's published, public pages: not the restricted one, not a draft, nothing of 1.0 or of the draft version
      expect(urls).toEqual(['https://harbor.example/docs/api/2.0/guides', 'https://harbor.example/docs/api/2.0/intro']);
      expect(sitemap).not.toMatch(/\/doc-[a-z0-9]+-/);
      const llms = await get('/v2/seo/llms.txt');
      expect(llms).toContain('https://harbor.example/docs/api/2.0/intro');
      expect(llms).not.toContain('/docs/api/1.0/');
      expect(llms).not.toMatch(/\/doc-[a-z0-9]+-/);
      // A public page under the restricted one is not listed either: its address has its parent's name in it
      await ok(await admin('PATCH', 'api/versions/2.0/pages/linux/', key, { status: 'published' }));
      expect(await get('/v2/seo/sitemaps/pages.xml')).not.toContain('linux');
      expect(await get('/v2/seo/llms-full.txt')).not.toContain('On Linux');
      // Marked indexable, the older version is listed too
      await ok(await admin('PATCH', 'api/versions/1.0/', key, { indexable: true }));
      const both = [...(await get('/v2/seo/sitemaps/pages.xml')).matchAll(/<loc>([^<]+)<\/loc>/g)].map((m) => m[1]).filter((u) => u!.includes('/1.0/')).sort();
      // Every page of it, also those the latest version has too
      expect(both).toEqual(['guides', 'guides/install', 'guides/install/linux', 'guides/upgrade', 'intro'].map((path) => `https://harbor.example/docs/api/1.0/${path}`));
      // And llms.txt lists each address once
      const lines = (await get('/v2/seo/llms.txt')).split('\n').filter((l) => l.includes('/docs/api/'));
      expect(new Set(lines.map((l) => /\((https:[^)]+)\)/.exec(l)?.[1])).size).toBe(lines.length);
    });
  });

  describe('who may', () => {
    it('Viewers read; Editors write pages; maintainers and Admins manage versions; Admins manage workspaces', async () => {
      await world();
      await ok(await admin('PATCH', 'api/', key, { maintainers: [fx.people.aEditor.email.toUpperCase()] }));
      // (The Editor is a maintainer here; the next test is the Editor who is not)
      const cases: Array<[string, Method, string, object | undefined, Record<PersonName | 'key', number>]> = [
        ['list workspaces', 'GET', '', undefined, { superAdmin: 200, aOwner: 200, aAdmin: 200, aEditor: 200, aViewer: 200, bOwner: 403, nobody: 0, demoVisitor: 200, key: 200 }],
        ['read pages', 'GET', 'api/versions/1.0/pages/', undefined, { superAdmin: 200, aOwner: 200, aAdmin: 200, aEditor: 200, aViewer: 200, bOwner: 403, nobody: 0, demoVisitor: 200, key: 200 }],
        ['create a page', 'POST', 'api/versions/1.0/pages/', { slug: 'made-by-{who}', title: 'x' }, { superAdmin: 201, aOwner: 201, aAdmin: 201, aEditor: 201, aViewer: 403, bOwner: 403, nobody: 0, demoVisitor: 403, key: 201 }],
        ['edit a page', 'PATCH', 'api/versions/1.0/pages/intro/', { summary: 'by {who}' }, { superAdmin: 200, aOwner: 200, aAdmin: 200, aEditor: 200, aViewer: 403, bOwner: 403, nobody: 0, demoVisitor: 403, key: 200 }],
        ['create a version', 'POST', 'api/versions/', { label: 'v-{who}', copy_from: null }, { superAdmin: 201, aOwner: 201, aAdmin: 201, aEditor: 201, aViewer: 403, bOwner: 403, nobody: 0, demoVisitor: 403, key: 201 }],
        ['change a version', 'PATCH', 'api/versions/1.0/', { indexable: true }, { superAdmin: 200, aOwner: 200, aAdmin: 200, aEditor: 200, aViewer: 403, bOwner: 403, nobody: 0, demoVisitor: 403, key: 200 }],
        ['make latest', 'POST', 'api/versions/1.0/make-latest/', undefined, { superAdmin: 200, aOwner: 200, aAdmin: 200, aEditor: 200, aViewer: 403, bOwner: 403, nobody: 0, demoVisitor: 403, key: 200 }],
        ['change the workspace', 'PATCH', 'api/', { name: 'API docs' }, { superAdmin: 200, aOwner: 200, aAdmin: 200, aEditor: 403, aViewer: 403, bOwner: 403, nobody: 0, demoVisitor: 403, key: 200 }],
        ['create a workspace', 'POST', '', { key: 'ws-{who}', name: 'x' }, { superAdmin: 201, aOwner: 201, aAdmin: 201, aEditor: 403, aViewer: 403, bOwner: 403, nobody: 0, demoVisitor: 403, key: 201 }],
        ['install the review workflow', 'POST', 'review-workflow/', undefined, { superAdmin: 200, aOwner: 200, aAdmin: 200, aEditor: 403, aViewer: 403, bOwner: 403, nobody: 0, demoVisitor: 403, key: 200 }],
      ];
      for (const [what, method, path, body, expected] of cases) {
        for (const [who, status] of Object.entries(expected)) {
          if (status === 0) continue;
          const headers = who === 'key' ? key : (fx.as(who as PersonName, 'aDev') ?? fx.replay(who as PersonName, 'bDev', 'aDev'));
          const payload = body ? JSON.parse(JSON.stringify(body).replaceAll('{who}', who.toLowerCase())) : undefined;
          expect((await admin(method, path, headers, payload)).statusCode, `${who}: ${what}`).toBe(status);
        }
      }
      // No key, a read key
      expect((await admin('GET', '', null)).statusCode).toBe(401);
      expect((await admin('GET', '', fx.bearer(fx.env.aDev.read))).statusCode).toBe(403);
      expect((await admin('POST', 'api/versions/', fx.bearer(fx.env.aDev.read), { label: 'x' })).statusCode).toBe(403);
    });

    it('an Editor who is not a maintainer cannot touch versions; one who is, can; a Viewer named as one still cannot', async () => {
      await world();
      const editor = fx.as('aEditor', 'aDev');
      const viewer = fx.as('aViewer', 'aDev');
      for (const [method, path, body] of [['POST', 'api/versions/', { label: '2.0' }], ['PATCH', 'api/versions/1.0/', { indexable: true }], ['POST', 'api/versions/1.0/make-latest/', undefined], ['DELETE', 'api/versions/1.0/', undefined]] as const) {
        const res = await admin(method, path, editor, body);
        expect(res.statusCode, `${method} ${path}`).toBe(403);
        expect(res.json().message).toMatch(/maintainers and Admins/);
      }
      expect((await ok(await admin('GET', 'api/'))).versions).toHaveLength(1);
      // Pages are still theirs to edit
      expect((await admin('PATCH', 'api/versions/1.0/pages/intro/', editor, { summary: 'Editors edit pages' })).statusCode).toBe(200);

      // Maintainers must be members who can edit: a Viewer and a stranger are refused, and nothing is saved
      for (const bad of [[fx.people.aViewer.email], ['stranger@elsewhere.example'], [fx.people.aEditor.email, fx.people.aViewer.email]]) {
        const res = await admin('PATCH', 'api/', key, { maintainers: bad });
        expect(res.statusCode, bad.join()).toBe(422);
      }
      expect((await ok(await admin('GET', 'api/'))).maintainers).toEqual([]);
      expect((await ok(await admin('PATCH', 'api/', key, { maintainers: [fx.people.aEditor.email] }))).maintainers).toEqual([fx.people.aEditor.email]);
      expect((await admin('POST', 'api/versions/', editor, { label: '2.0' })).statusCode).toBe(201);
      expect((await admin('POST', 'api/versions/', viewer, { label: '3.0' })).statusCode).toBe(403);
      // Still not the workspace itself
      expect((await admin('PATCH', 'api/', editor, { name: 'Mine now' })).statusCode).toBe(403);
      expect((await admin('DELETE', 'api/', editor)).statusCode).toBe(403);
      // A maintainer here is nobody in another environment's workspace of the same key
      await app.inject({ method: 'POST', url: '/v2/admin/docs/', headers: fx.bearer(fx.env.aProd.write), payload: { key: 'api', name: 'Prod docs' } });
      expect((await app.inject({ method: 'POST', url: '/v2/admin/docs/api/versions/', headers: fx.as('aEditor', 'aProd')!, payload: { label: 'x' } })).statusCode).toBe(403);
      // Who is a member cannot be asked: the maintainers are left as they were
      setMembersSource(async () => null);
      expect((await admin('PATCH', 'api/', key, { maintainers: [] })).statusCode).toBe(200);
      expect((await admin('PATCH', 'api/', key, { maintainers: [fx.people.aAdmin.email] })).statusCode).toBe(503);
    });

    it('one environment\'s docs are not another\'s', async () => {
      await world();
      for (const other of [fx.bearer(fx.env.bDev.write), fx.bearer(fx.env.aProd.write)]) {
        expect((await admin('GET', '', other)).json().data).toEqual([]);
        expect((await admin('GET', 'api/', other)).statusCode).toBe(404);
        expect((await admin('GET', 'api/versions/1.0/pages/', other)).statusCode).toBe(404);
        expect((await admin('POST', 'api/versions/', other, { label: 'x' })).statusCode).toBe(404);
        expect((await admin('PATCH', 'api/versions/1.0/pages/intro/', other, { title: 'Taken over' })).statusCode).toBe(404);
        expect((await admin('DELETE', 'api/versions/1.0/pages/intro/', other)).statusCode).toBe(404);
      }
      expect((await read('api/1.0/intro/')).json().data.title).toBe('Introduction');
    });

    it('is audited', async () => {
      await world();
      await admin('POST', 'api/versions/1.0/make-latest/', fx.as('aAdmin', 'aDev'));
      await admin('POST', 'api/versions/', fx.as('aViewer', 'aDev'), { label: 'nope' });
      await getAuditWriter().flush();
      const actions = (await prisma.auditEvent.findMany({ where: { organizationId: org, OR: [{ action: { startsWith: 'docs.' } }, { path: { startsWith: '/v2/admin/docs' }, outcome: 'denied' }] }, orderBy: { timestamp: 'asc' } })).map((e) => `${e.action}:${e.outcome}`);
      expect(actions).toEqual(['docs.workspace.created:success', 'docs.version.created:success', ...Array(5).fill('docs.page.created:success'), 'docs.version.updated:success', 'docs.version.made_latest:success', 'access.denied:denied']);
    });
  });

  it('the two-stage review installs once, as a definition of the existing engine', async () => {
    const first = await ok(await admin('POST', 'review-workflow/'));
    expect(first).toMatchObject({ installed: true, workflow: { name: 'Documentation review' } });
    const again = await ok(await admin('POST', 'review-workflow/'));
    expect(again).toEqual({ installed: false, workflow: first.workflow });
    const defined = (await app.inject({ method: 'GET', url: `/v2/workflows/${first.workflow.id}/`, headers: key })).json().data;
    expect(defined.stages.map((s: { id: string; name: string; is_final?: boolean }) => [s.id, s.name, s.is_final === true])).toEqual([['content', 'Content review', false], ['technical', 'Technical review', true]]);
    expect(defined.content_types).toEqual(['page']);
    // A doc page goes through it like any page
    await world();
    const intro = (await ok(await admin('GET', 'api/versions/1.0/pages/'))).pages[0];
    const started = await app.inject({ method: 'POST', url: `/v2/content/page/${intro.id}/workflow/start/`, headers: fx.as('aEditor', 'aDev')!, payload: { workflow_id: first.workflow.id } });
    expect(started.statusCode, started.body).toBeLessThan(300);
    expect((await app.inject({ method: 'GET', url: `/v2/content/page/${intro.id}/workflow/`, headers: key })).json().data).toMatchObject({ current_stage: { id: 'content' } });
  });

  describe('found by the independent review', () => {
    it('a page written without a locale is in the documentation\'s default locale, not in English by habit', async () => {
      await localizationService.addLocale(org, 'de');
      await localizationService.setDefaultLocale(org, 'de');
      await ok(await admin('POST', '', key, { key: 'api', name: 'API docs' }), 201);
      await ok(await admin('POST', 'api/versions/', key, { label: '1.0' }), 201);
      await ok(await page('1.0', { slug: 'intro', title: 'Einleitung', body: '<p>Hallo</p>', status: 'published' }), 201);
      await ok(await admin('PATCH', 'api/versions/1.0/', key, { status: 'published' }));
      expect((await prisma.pageVersion.findMany({ where: { page: { organizationId: org } }, select: { locale: true } })).map((v) => v.locale)).toEqual(['de']);
      expect((await read('api/1.0/intro/')).json().data).toMatchObject({ title: 'Einleitung', locale: 'de' });
      // A locale the documentation does not have is refused
      expect((await page('1.0', { slug: 'other', title: 'x', locale: 'fr' })).statusCode).toBe(422);
      expect((await admin('PATCH', 'api/versions/1.0/pages/intro/', key, { title: 'x', locale: 'fr' })).statusCode).toBe(422);
      // Publishing in a locale the page has no text in makes no empty page there
      const res = await admin('PATCH', 'api/versions/1.0/pages/intro/', key, { status: 'published', locale: 'en' });
      expect(res.statusCode).toBe(422);
      expect(res.body).toMatch(/no text in en/);
      expect(await prisma.pageVersion.count({ where: { page: { organizationId: org }, locale: 'en' } })).toBe(0);
      // Written in English too, it is read in English, and falls back where it is not
      await ok(await admin('PATCH', 'api/versions/1.0/pages/intro/', key, { title: 'Introduction', body: '<p>Hello</p>', locale: 'en', status: 'published' }));
      expect((await read('api/1.0/intro/?locale=en')).json().data).toMatchObject({ title: 'Introduction', locale: 'en' });
      expect((await read('api/1.0/?locale=en')).json().data.pages[0].title).toBe('Introduction');
      // A workspace's own locales decide for it
      await ok(await admin('PATCH', 'api/', key, { locales: { locales: ['en'], default_locale: 'en' } }));
      expect((await page('1.0', { slug: 'english', title: 'English by default' })).statusCode).toBe(201);
      expect((await page('1.0', { slug: 'deutsch', title: 'x', locale: 'de' })).statusCode).toBe(422);
      expect((await prisma.pageVersion.findFirstOrThrow({ where: { page: { organizationId: org, docSlug: 'english' } } })).locale).toBe('en');
    });

    it('a read shows the newest published text, however long the page\'s history', async () => {
      await world();
      for (let i = 1; i <= 6; i++) await ok(await admin('PATCH', 'api/versions/1.0/pages/intro/', key, { title: `Introduction ${i}`, body: `<p>Edit ${i}</p>`, summary: `Summary ${i}`, status: 'published' }));
      await ok(await admin('PATCH', 'api/versions/1.0/pages/intro/', key, { title: 'Not yet', status: 'draft' }));
      expect((await read('api/1.0/')).json().data.pages[0]).toMatchObject({ title: 'Introduction 6', summary: 'Summary 6' });
      expect((await read('api/1.0/intro/')).json().data).toMatchObject({ title: 'Introduction 6', fields: { body: '<p>Edit 6</p>' } });
      expect((await read('api/1.0/guides/')).json().data.previous).toEqual({ title: 'Introduction 6', path: 'intro' });
      expect((await read('api/1.0/?preview=1', 'write')).json().data.pages[0].title).toBe('Not yet');
      expect((await ok(await admin('GET', 'api/versions/1.0/pages/'))).pages[0]).toMatchObject({ title: 'Not yet', has_unpublished_changes: true });
    });

    it('moving a page counts what is under it, and two moves at once cannot make a loop', async () => {
      await ok(await admin('POST', '', key, { key: 'api', name: 'API docs' }), 201);
      await ok(await admin('POST', 'api/versions/', key, { label: '1.0' }), 201);
      // Two chains: a1 > a2 > a3 > a4 and b1 > b2 > b3
      for (const chain of ['a', 'b']) for (let i = 1; i <= (chain === 'a' ? 4 : 3); i++) expect((await page('1.0', { slug: `${chain}${i}`, title: `${chain}${i}`, ...(i > 1 && { parent: `${chain}${i - 1}` }) })).statusCode).toBe(201);
      // b1 brings three levels: under a3 (level 3) is six, under a4 would be seven
      expect((await admin('PATCH', 'api/versions/1.0/pages/b1/', key, { parent: 'a4' })).statusCode).toBe(422);
      expect((await admin('PATCH', 'api/versions/1.0/pages/b1/', key, { parent: 'a3' })).statusCode).toBe(200);
      const all = async () => (await ok(await admin('GET', 'api/versions/1.0/pages/')));
      expect((await all()).pages.map((p: { path: string }) => p.path)).toContain('a1/a2/a3/b1/b2/b3');
      // Nothing more fits under the deepest
      expect((await page('1.0', { slug: 'too-deep', title: 'x', parent: 'b3' })).statusCode).toBe(422);
      // Every page is still on the list
      expect(await all()).toMatchObject({ unplaced: 0 });
      expect((await all()).pages).toHaveLength(7);

      // x under y and y under x, at once, several times: never both
      await ok(await page('1.0', { slug: 'x', title: 'x' }), 201);
      await ok(await page('1.0', { slug: 'y', title: 'y' }), 201);
      for (let round = 0; round < 6; round++) {
        const [one, two] = await Promise.all([admin('PATCH', 'api/versions/1.0/pages/x/', key, { parent: 'y' }), admin('PATCH', 'api/versions/1.0/pages/y/', key, { parent: 'x' })]);
        expect([one.statusCode, two.statusCode].sort(), `round ${round}`).toEqual([200, 422]);
        expect(await all()).toMatchObject({ unplaced: 0 });
        await admin('PATCH', 'api/versions/1.0/pages/x/', key, { parent: null });
        await admin('PATCH', 'api/versions/1.0/pages/y/', key, { parent: null });
      }
    });

    it('deleting a version cannot take the latest with it, and leaves no page behind as an ordinary page', async () => {
      await world();
      for (let round = 0; round < 5; round++) {
        const label = `r${round}`;
        await ok(await admin('POST', 'api/versions/', key, { label }), 201);
        await ok(await admin('PATCH', `api/versions/${label}/pages/intro/`, key, { status: 'published' }));
        const [deleted, published, added] = await Promise.all([
          admin('DELETE', `api/versions/${label}/`),
          admin('PATCH', `api/versions/${label}/`, key, { status: 'published' }),
          page(label, { slug: `late-${round}`, title: 'Late', status: 'published' }),
        ]);
        const versions = (await ok(await admin('GET', 'api/'))).versions as Array<{ label: string; is_latest: boolean }>;
        expect(versions.filter((v) => v.is_latest).map((v) => v.label)).toEqual(['1.0']);
        // One of the two won, never both
        expect([deleted.statusCode, published.statusCode].sort(), `round ${round}`).toEqual(deleted.statusCode === 200 ? [200, 404] : [200, 409]);
        if (deleted.statusCode === 200) {
          expect(versions.some((v) => v.label === label)).toBe(false);
          expect([201, 404, 409]).toContain(added.statusCode);
        } else {
          await ok(await admin('PATCH', `api/versions/${label}/`, key, { status: 'draft' }));
          expect((await admin('DELETE', `api/versions/${label}/`)).statusCode).toBe(200);
        }
        // No doc page is left as a live page of no version
        expect(await prisma.page.count({ where: { organizationId: org, deletedAt: null, docVersionId: null, slug: { startsWith: 'doc-' } } })).toBe(0);
        expect((await app.inject({ method: 'GET', url: '/v2/pages/*/', headers: fx.bearer(fx.env.aDev.read) })).json().meta.count).toBe(0);
      }
    });

    it('a reference to a doc page embeds nothing', async () => {
      await world();
      const intro = (await ok(await admin('GET', 'api/versions/1.0/pages/'))).pages[0];
      const made = await app.inject({ method: 'POST', url: '/v2/admin/page-types/', headers: key, payload: { slug: 'card', name: 'Card', schema: { fields: [{ key: 'name', name: 'Name', type: 'short_text' }, { key: 'see', name: 'See', type: 'reference' }] } } });
      expect(made.statusCode, made.body).toBeLessThan(300);
      await app.inject({ method: 'POST', url: '/v2/pages/', headers: key, payload: { page_type: 'card', slug: 'pointer', status: 'published', fields: { name: 'Pointer', see: `/v2/pages/*/${intro.page_slug}/` } } });
      for (const levels of [1, 2, 5]) {
        const body = (await app.inject({ method: 'GET', url: `/v2/pages/card/pointer/?levels=${levels}`, headers: fx.bearer(fx.env.aDev.read) })).body;
        expect(body, `levels ${levels}`).not.toContain('Introduction in 1.0');
      }
    });

    it('labels that differ only in case are one label, on rename too; an archived version\'s pages cannot be deleted', async () => {
      await world();
      await ok(await admin('POST', 'api/versions/', key, { label: 'rc', copy_from: null }), 201);
      await ok(await admin('POST', 'api/versions/', key, { label: 'beta', copy_from: '1.0' }), 201);
      expect((await admin('PATCH', 'api/versions/beta/', key, { label: 'RC' })).statusCode).toBe(409);
      expect((await admin('PATCH', 'api/versions/beta/', key, { label: 'Beta' })).statusCode).toBe(200);
      await ok(await admin('PATCH', 'api/versions/Beta/', key, { status: 'archived' }));
      for (const [method, path, body] of [['DELETE', 'api/versions/Beta/pages/intro/', undefined], ['PATCH', 'api/versions/Beta/pages/intro/', { title: 'x' }], ['POST', 'api/versions/Beta/pages/', { slug: 'new', title: 'x' }]] as const) {
        expect((await admin(method, path, key, body)).statusCode, `${method} ${path}`).toBe(409);
      }
    });

    it('a package\'s tree is not taken on trust', async () => {
      await world();
      const pkg = JSON.parse(JSON.stringify(await exportPackage(org, { includeMedia: 'inline' })));
      pkg.version = 1;
      delete pkg.manifest;
      const docOf = (slug: string) => pkg.pages.find((p: { doc?: { slug: string } }) => p.doc?.slug === slug);
      // A loop, a page under itself, a chain deeper than pages go, a doc page with a page type
      docOf('intro').doc.parent = 'guides';
      docOf('guides').doc.parent = 'intro';
      docOf('upgrade').doc.parent = 'upgrade';
      let parent = 'linux';
      for (let i = 0; i < 8; i++) {
        pkg.pages.push({ ...JSON.parse(JSON.stringify(docOf('linux'))), slug: `doc-deep-${i}`, doc: { workspace: 'api', version: '1.0', slug: `deep-${i}`, parent, order: 0 } });
        parent = `deep-${i}`;
      }
      pkg.page_types = [{ slug: 'guide', name: 'Guide', schema: { fields: [{ key: 'title', name: 'Title', type: 'short_text' }] } }];
      pkg.pages.push({ ...JSON.parse(JSON.stringify(docOf('linux'))), slug: 'typed-doc', page_type: 'guide', doc: { workspace: 'api', version: '1.0', slug: 'typed', parent: null, order: 0 } });
      // Published versions and none of them the latest; a pattern that is not one; a version called latest
      pkg.docs[0].versions = [{ label: '1.0', status: 'published', is_latest: false, indexable: false }, { label: 'latest', status: 'published', is_latest: true, indexable: false }];
      pkg.docs[0].url_pattern = 'https://evil.example/{path}/{secret}';
      pkg.docs.push({ key: '../x', name: 'Bad', versions: [] }, null, { key: 'no-versions', name: 'x' });

      const report = await importPackage(fx.env.bDev.id, pkg, { mode: 'merge' });
      expect(report.warnings.join('\n')).toMatch(/moved to the top/);
      expect(report.warnings.join('\n')).toMatch(/cannot have a page type/);
      const there = (method: Method, path: string) => app.inject({ method, url: `/v2/admin/docs/${path}`, headers: fx.bearer(fx.env.bDev.write) });
      const ws = (await there('GET', '')).json().data;
      expect(ws).toHaveLength(1);
      expect(ws[0]).toMatchObject({ key: 'api', latest: '1.0', url_pattern: '/docs/{workspace}/{version}/{path}' });
      expect(ws[0].versions.map((v: { label: string }) => v.label)).toEqual(['1.0']);
      const listed = (await there('GET', 'api/versions/1.0/pages/')).json().data;
      // Every page is on the list, none deeper than pages go, none with a type
      expect(listed.unplaced).toBe(0);
      expect(listed.pages).toHaveLength(13);
      expect(Math.max(...listed.pages.map((p: { depth: number }) => p.depth))).toBeLessThan(6);
      expect(listed.pages.some((p: { slug: string }) => p.slug === 'typed')).toBe(false);
      // What is not a package is refused as one
      await expect(importPackage(fx.env.bDev.id, { ...pkg, docs: { key: 'api' } }, { mode: 'merge' })).rejects.toMatchObject({ status: 422 });
    });

    it('restoring over an environment brings the documentation back as it was, and keeps who maintains it', async () => {
      await world();
      await ok(await admin('PATCH', 'api/', key, { maintainers: [fx.people.aEditor.email], locales: { locales: ['en'], default_locale: 'en' } }));
      await ok(await admin('PATCH', 'api/versions/1.0/', key, { indexable: true }));
      const pkg = JSON.parse(JSON.stringify(await exportPackage(org, { includeMedia: 'inline' })));
      // Afterwards: a second version becomes the latest, the first is renamed, a workspace is added
      await ok(await admin('POST', 'api/versions/', key, { label: '2.0' }), 201);
      await ok(await admin('PATCH', 'api/versions/2.0/', key, { status: 'published' }));
      await ok(await admin('POST', 'api/versions/2.0/make-latest/'));
      await ok(await admin('PATCH', 'api/versions/1.0/', key, { label: 'old', indexable: false }));
      await ok(await admin('POST', '', key, { key: 'later', name: 'Made later' }), 201);

      await importPackage(org, pkg, { mode: 'replace' });
      const restored = await ok(await admin('GET', ''));
      expect(restored).toHaveLength(1);
      expect(restored[0]).toMatchObject({ key: 'api', latest: '1.0', maintainers: [fx.people.aEditor.email], locales: { locales: ['en'], default_locale: 'en' } });
      expect(restored[0].versions).toEqual([expect.objectContaining({ label: '1.0', status: 'published', is_latest: true })]);
      expect((await read('api/latest/guides/install/linux/')).json().data.title).toBe('On Linux');
      expect((await ok(await admin('GET', 'api/versions/1.0/pages/'))).pages).toHaveLength(5);
    });
  });

  it('travels in packages: workspaces, versions, the tree, and which version is the latest', async () => {
    await world();
    await ok(await admin('POST', 'api/versions/', key, { label: '2.0' }), 201);
    await ok(await admin('PATCH', 'api/', key, { maintainers: [fx.people.aEditor.email], url_pattern: '/reference/{version}/{path}' }));
    const pkg = JSON.parse(JSON.stringify(await exportPackage(org, { includeMedia: 'inline' })));
    expect(pkg.docs).toEqual([{ key: 'api', name: 'API docs', url_pattern: '/reference/{version}/{path}', locales: null, versions: [{ label: '1.0', status: 'published', is_latest: true, indexable: false }, { label: '2.0', status: 'draft', is_latest: false, indexable: false }] }]);
    // People stay behind
    expect(JSON.stringify(pkg)).not.toContain(fx.people.aEditor.email);
    expect(pkg.pages.find((p: { doc?: { slug: string; version: string } }) => p.doc?.slug === 'linux' && p.doc.version === '1.0').doc).toEqual({ workspace: 'api', version: '1.0', slug: 'linux', parent: 'install', order: 0 });

    const report = await importPackage(fx.env.bDev.id, pkg, { mode: 'merge' });
    expect(report.created.pages).toBe(10);
    const there = (url: string) => app.inject({ method: 'GET', url, headers: fx.bearer(fx.env.bDev.read) });
    expect((await there('/v2/docs/')).json().data).toEqual([expect.objectContaining({ key: 'api', latest: '1.0', url_pattern: '/reference/{version}/{path}' })]);
    expect((await there('/v2/docs/api/latest/')).json().data.pages.map((p: { path: string; children: Array<{ path: string }> }) => [p.path, p.children.map((c) => c.path)])).toEqual([['intro', []], ['guides', ['guides/install', 'guides/upgrade']]]);
    expect((await there('/v2/docs/api/1.0/guides/install/linux/')).json().data.fields.body).toBe('<p>On Linux in 1.0</p>');
    // A doc page keeps its slug as a page where that is free (a backup's history and notes find it by that)
    const slugs = (await prisma.page.findMany({ where: { organizationId: fx.env.bDev.id }, select: { slug: true } })).map((p) => p.slug).sort();
    expect(slugs).toEqual((await prisma.page.findMany({ where: { organizationId: org }, select: { slug: true } })).map((p) => p.slug).sort());
    // Where it is taken by something else, it gets one made for the version there
    const taken = pkg.pages.find((p: { doc?: { slug: string; version: string } }) => p.doc?.slug === 'intro' && p.doc.version === '1.0').slug;
    await app.inject({ method: 'POST', url: '/v2/pages/', headers: fx.bearer(fx.env.aProd.write), payload: { page_type: null, slug: taken, status: 'published', fields: { title: 'In the way' } } });
    await importPackage(fx.env.aProd.id, pkg, { mode: 'merge' });
    const stagingRead = await app.inject({ method: 'GET', url: '/v2/docs/api/1.0/intro/', headers: fx.bearer(fx.env.aProd.read) });
    expect(stagingRead.json().data.title).toBe('Introduction');
    expect((await app.inject({ method: 'GET', url: `/v2/pages/*/${taken}/`, headers: fx.bearer(fx.env.aProd.read) })).json().data.fields.title).toBe('In the way');
    // Again: nothing is added, the tree is as it was
    const again = await importPackage(fx.env.bDev.id, pkg, { mode: 'merge' });
    expect(again.created.pages).toBe(0);
    expect(await prisma.page.count({ where: { organizationId: fx.env.bDev.id } })).toBe(10);
    expect(await prisma.docVersion.count({ where: { workspace: { organizationId: fx.env.bDev.id } } })).toBe(2);
    expect(await prisma.docVersion.count({ where: { workspace: { organizationId: fx.env.bDev.id }, isLatest: true } })).toBe(1);
    // A package from before there were docs imports as before
    const old = JSON.parse(JSON.stringify(pkg));
    old.version = 1;
    delete old.manifest;
    delete old.docs;
    old.pages = old.pages.filter((p: { doc?: unknown }) => !p.doc);
    await expect(importPackage(fx.env.aProd.id, old, { mode: 'merge' })).resolves.toBeTruthy();
  });
});
