/**
 * Spec 076 §1: a save says which version it started from, and a save against a newer one is refused with who
 * saved and when. No silent overwrite.
 */
import { describe, it, expect, beforeAll, afterAll, beforeEach } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { buildApp } from '../../src/app.js';
import { prisma } from '../../src/shared/database/client.js';
import { localizationService } from '../../src/modules/localization/localization.service.js';
import { createAccessFixture, type AccessFixture } from './fixtures.js';

describe('stale-draft protection (database)', () => {
  let app: FastifyInstance;
  let fx: AccessFixture;
  let key: Record<string, string>;
  let ada: Record<string, string>;
  let org: string;
  type Res = Awaited<ReturnType<FastifyInstance['inject']>>;
  const call = (method: 'GET' | 'POST' | 'PATCH' | 'PUT', url: string, payload?: unknown, headers: Record<string, string> = key): Promise<Res> =>
    app.inject({ method, url, headers, ...(payload !== undefined && { payload: payload as object }) });

  // One item of each kind, and how to read and save it
  const kinds = {
    page: { read: '/v2/pages/*/about/?preview=1', save: '/v2/pages/*/about/', body: (text: string) => ({ fields: { title: 'About', body: text } }), facts: (r: Res) => r.json().data, text: (r: Res) => r.json().data.fields.body },
    post: { read: '/v2/posts/hello/?preview=1', save: '/v2/posts/hello/', body: (text: string) => ({ body: text }), facts: (r: Res) => r.json().data, text: (r: Res) => r.json().data.body },
    // (Collection items are read as a list)
    item: { read: '/v2/content/faq/?preview=1', save: '/v2/content/faq/1/', body: (text: string) => ({ fields: { answer: text } }), facts: (r: Res) => r.json().data.faq[0].meta, text: (r: Res) => r.json().data.faq[0].answer },
  } as const;
  type Kind = keyof typeof kinds;
  const KINDS = Object.keys(kinds) as Kind[];

  beforeAll(async () => {
    app = await buildApp({ logger: false });
    await app.ready();
  });
  afterAll(async () => app.close());
  beforeEach(async () => {
    fx = await createAccessFixture();
    key = fx.bearer(fx.env.aDev.write);
    ada = fx.as('aEditor', 'aDev')!;
    org = fx.env.aDev.id;
    expect((await call('POST', '/v2/pages/', { page_type: null, slug: 'about', status: 'published', fields: { title: 'About', body: 'First' } })).statusCode).toBeLessThan(300);
    await prisma.author.create({ data: { organizationId: org, slug: 'ada', firstName: 'Ada', lastName: 'L', email: 'ada@example.com' } });
    expect((await call('POST', '/v2/posts/', { slug: 'hello', title: 'Hello', body: 'First', status: 'published', author: 'ada' })).statusCode).toBeLessThan(300);
    expect((await call('POST', '/v2/admin/collections/', { key: 'faq', name: 'FAQ', schema: { fields: [{ key: 'question', name: 'Question', type: 'short_text' }, { key: 'answer', name: 'Answer', type: 'long_text' }] } })).statusCode).toBeLessThan(300);
    expect((await call('POST', '/v2/content/', { key: 'faq', status: 'published', fields: { question: 'Why?', answer: 'First' } })).statusCode).toBeLessThan(300);
  });

  describe.each(KINDS)('%s', (kind) => {
    const k = kinds[kind];

    it('a preview read says which version it shows and who saved it; a site\'s read does not', async () => {
      const facts = k.facts(await call('GET', k.read));
      expect(facts).toMatchObject({ version: 1, version_saved_by: { type: 'api_key' } });
      expect(new Date(facts.version_saved_at).getTime()).toBeGreaterThan(Date.now() - 60_000);
      const publicRead = await call('GET', k.read.replace('?preview=1', ''), undefined, fx.bearer(fx.env.aDev.read));
      expect(publicRead.statusCode).toBe(200);
      expect(publicRead.body).not.toContain('version_saved_by');
    });

    it('a save from the newest version is written and answers with the new version', async () => {
      const saved = await call('PATCH', k.save, { ...k.body('Second'), base_version: 1 }, ada);
      expect(saved.statusCode, saved.body).toBe(202);
      expect(saved.json().version).toBe(2);
      const read = await call('GET', k.read);
      expect(k.text(read)).toBe('Second');
      expect(k.facts(read)).toMatchObject({ version: 2, version_saved_by: { type: 'person', name: fx.people.aEditor.email } });
      // The same text again writes nothing, and the version stays
      expect((await call('PATCH', k.save, { ...k.body('Second'), base_version: 2 }, ada)).json().version).toBe(2);
    });

    it('a save from an older version is refused: 409 with who saved and when, and nothing is written', async () => {
      await call('PATCH', k.save, { ...k.body('Ada was here'), base_version: 1 }, ada);
      const late = await call('PATCH', k.save, { ...k.body('Grace was later'), base_version: 1 }, fx.as('aAdmin', 'aDev')!);
      expect(late.statusCode).toBe(409);
      const body = late.json();
      expect(body).toMatchObject({ code: 'STALE_DRAFT', details: { locale: 'en', base_version: 1, current_version: 2, saved_by: { type: 'person', name: fx.people.aEditor.email } } });
      expect(body.message).toContain(fx.people.aEditor.email);
      expect(new Date(body.details.saved_at).getTime()).toBeGreaterThan(Date.now() - 60_000);
      expect(body.details.changed_fields.length).toBeGreaterThan(0);
      // Names of fields, never their text
      expect(late.body).not.toContain('Ada was here');
      expect(late.body).not.toContain('Grace was later');
      const read = await call('GET', k.read);
      expect(k.text(read)).toBe('Ada was here');
      expect(k.facts(read).version).toBe(2);
      // With the newest version as its base, the same save goes through
      expect((await call('PATCH', k.save, { ...k.body('Grace was later'), base_version: 2 }, fx.as('aAdmin', 'aDev')!)).json().version).toBe(3);
    });

    it('a stale save changes nothing at all: not the status, not the address, not who may read it', async () => {
      const row = async () =>
        kind === 'page'
          ? prisma.page.findFirst({ where: { organizationId: org, deletedAt: null, OR: [{ slug: 'about' }, { slug: 'moved' }] }, select: { slug: true, status: true, publishedAt: true, accessMode: true } })
          : kind === 'post'
            ? prisma.post.findFirst({ where: { organizationId: org, deletedAt: null, OR: [{ slug: 'hello' }, { slug: 'moved' }] }, select: { slug: true, status: true, publishedAt: true, accessMode: true } })
            : prisma.collectionItem.findFirst({ where: { organizationId: org, numericId: 1 }, select: { status: true, publishedAt: true, accessMode: true } });
      await call('PATCH', k.save, { ...k.body('Second'), base_version: 1 }, ada);
      const before = await row();
      expect(before!.status).toBe('PUBLISHED');
      const versions = async () => (kind === 'page' ? prisma.pageVersion : kind === 'post' ? prisma.postVersion : prisma.collectionItemVersion).findMany({ select: { versionNumber: true, status: true }, orderBy: { versionNumber: 'asc' } } as never) as Promise<Array<{ versionNumber: number; status: string }>>;
      const versionsBefore = await versions();
      // Unpublish, publish with new text, rename, restrict: each from the old version, each refused
      const attempts: object[] = [{ status: 'draft' }, { ...k.body('Third'), status: 'published' }, { ...k.body('Third'), access: { mode: 'restricted', tags: ['members'] } }];
      if (kind !== 'item') attempts.push({ slug: 'moved' }, { ...k.body('Third'), slug: 'moved' });
      for (const attempt of attempts) {
        const res = await call('PATCH', k.save, { ...attempt, base_version: 1 }, fx.as('aAdmin', 'aDev')!);
        expect(res.statusCode, JSON.stringify(attempt)).toBe(409);
        expect(await row(), JSON.stringify(attempt)).toEqual(before);
      }
      expect(await versions()).toEqual(versionsBefore);
      expect(await prisma.redirect.count({ where: { organizationId: org } })).toBe(0);
      // A site still reads the page as it was
      expect((await call('GET', k.read.replace('?preview=1', ''), undefined, fx.bearer(fx.env.aDev.read))).statusCode).toBe(200);
    });

    it('losing the race for a version leaves nothing behind either', async () => {
      // Five publishes with new text from the same version, at once: one wins, and the page has exactly one
      // published version afterwards
      const base = k.facts(await call('GET', k.read)).version;
      const results = await Promise.all(Array.from({ length: 5 }, (_v, i) => call('PATCH', k.save, { ...k.body(`Publish ${i}`), status: 'published', base_version: base })));
      expect(results.map((r) => r.statusCode).sort()).toEqual([202, 409, 409, 409, 409]);
      const all = await ((kind === 'page' ? prisma.pageVersion : kind === 'post' ? prisma.postVersion : prisma.collectionItemVersion).findMany({ select: { versionNumber: true, status: true }, orderBy: { versionNumber: 'asc' } } as never) as Promise<Array<{ versionNumber: number; status: string }>>);
      expect(all.map((v) => v.status)).toEqual(['SUPERSEDED', 'PUBLISHED']);
    });

    it('PUT is checked like PATCH; a base newer than anything there is refused too', async () => {
      await call('PATCH', k.save, { ...k.body('Second'), base_version: 1 });
      if (kind !== 'post') expect((await call('PUT', k.save, { ...k.body('Third'), base_version: 1 })).statusCode).toBe(409);
      expect((await call('PATCH', k.save, { ...k.body('Third'), base_version: 7 })).statusCode).toBe(409);
      for (const bad of [-1, 1.5, '2', null, [2]]) expect((await call('PATCH', k.save, { ...k.body('Third'), base_version: bad })).statusCode, JSON.stringify(bad)).toBe(400);
      expect(k.text(await call('GET', k.read))).toBe('Second');
    });

    it('of several saves from one version at once, exactly one is written', async () => {
      for (let round = 1; round <= 4; round++) {
        const base = k.facts(await call('GET', k.read)).version;
        const results = await Promise.all(Array.from({ length: 5 }, (_v, i) => call('PATCH', k.save, { ...k.body(`Round ${round} writer ${i}`), base_version: base })));
        const codes = results.map((r) => r.statusCode).sort();
        expect(codes, `round ${round}`).toEqual([202, 409, 409, 409, 409]);
        const winner = results.findIndex((r) => r.statusCode === 202);
        const read = await call('GET', k.read);
        expect(k.text(read)).toBe(`Round ${round} writer ${winner}`);
        expect(k.facts(read).version).toBe(base + 1);
        expect(results.filter((r) => r.statusCode === 409).every((r) => r.json().code === 'STALE_DRAFT')).toBe(true);
      }
    });

    it('a save that names no base is written over whatever is there, as before, and never fails on a race', async () => {
      await call('PATCH', k.save, { ...k.body('Second'), base_version: 1 });
      expect((await call('PATCH', k.save, k.body('Third'))).statusCode).toBe(202);
      const results = await Promise.all(Array.from({ length: 5 }, (_v, i) => call('PATCH', k.save, k.body(`At once ${i}`))));
      expect(results.map((r) => r.statusCode)).toEqual([202, 202, 202, 202, 202]);
      expect(k.text(await call('GET', k.read))).toMatch(/^At once \d$/);
    });

    it('visitor access alone is not a new version and is not checked', async () => {
      await call('PATCH', k.save, { ...k.body('Second'), base_version: 1 });
      const res = await call('PATCH', k.save, { access: { mode: 'restricted', tags: ['members'] }, base_version: 1 });
      expect(res.statusCode, res.body).toBe(202);
      expect(k.facts(await call('GET', k.read)).version).toBe(2);
    });
  });

  it('versions are per locale: a newer German text does not make an English save stale, and a map checks each', async () => {
    await localizationService.addLocale(org, 'de');
    expect((await call('PATCH', '/v2/pages/*/about/', { locale: 'de', fields: { title: 'Über uns', body: 'Erste' } })).json().version).toBe(1);
    expect((await call('PATCH', '/v2/pages/*/about/', { locale: 'de', fields: { body: 'Zweite' }, base_version: 1 })).json().version).toBe(2);
    expect((await call('PATCH', '/v2/pages/*/about/', { fields: { title: 'About', body: 'Second' }, base_version: 1 })).statusCode).toBe(202);
    expect((await call('GET', '/v2/pages/*/about/?preview=1&locale=de')).json().data).toMatchObject({ version: 2, fields: { body: 'Zweite' } });
    // A map names a base per locale; a locale it leaves out is not checked
    expect((await call('PATCH', '/v2/pages/*/about/', { locale: 'de', fields: { body: 'Dritte' }, base_version: { de: 1 } })).statusCode).toBe(409);
    expect((await call('PATCH', '/v2/pages/*/about/', { locale: 'de', fields: { body: 'Dritte' }, base_version: { en: 99 } })).statusCode).toBe(202);
    // (Sent as text, so that the odd key really is a key of the body)
    const odd = await app.inject({ method: 'PATCH', url: '/v2/pages/*/about/', headers: { ...key, 'content-type': 'application/json' }, payload: '{"locale":"de","fields":{"body":"Vierte"},"base_version":{"de":3,"__proto__":1,"constructor":9}}' });
    expect([202, 400]).toContain(odd.statusCode);
    expect((await call('GET', '/v2/pages/*/about/?preview=1&locale=de')).json().data.version).toBe(odd.statusCode === 202 ? 4 : 3);
  });

  it('a doc page is protected through the docs route too', async () => {
    await call('POST', '/v2/admin/docs/', { key: 'api', name: 'API docs' });
    await call('POST', '/v2/admin/docs/api/versions/', { label: '1.0' });
    await call('POST', '/v2/admin/docs/api/versions/1.0/pages/', { slug: 'intro', title: 'Introduction', body: 'First' });
    // On a doc page `version` is the documentation's version; the version of its text has its own name
    expect((await call('GET', '/v2/docs/api/1.0/intro/?preview=1')).json().data).toMatchObject({ version: { label: '1.0' }, text_version: 1, text_saved_by: { type: 'api_key' } });
    const savedDoc = await call('PATCH', '/v2/admin/docs/api/versions/1.0/pages/intro/', { body: 'Second', base_version: 1 });
    expect(savedDoc.statusCode).toBe(200);
    expect(savedDoc.json().data.text_version).toBe(2);
    const late = await call('PATCH', '/v2/admin/docs/api/versions/1.0/pages/intro/', { body: 'Late', base_version: 1 });
    expect(late.statusCode).toBe(409);
    expect(late.json().code).toBe('STALE_DRAFT');
    expect((await call('GET', '/v2/docs/api/1.0/intro/?preview=1')).json().data).toMatchObject({ text_version: 2, fields: { body: 'Second' } });
  });

  it('restoring an old version is a save by someone, and makes an open editor stale', async () => {
    await call('PATCH', '/v2/pages/*/about/', { fields: { body: 'Second' }, base_version: 1 }, ada);
    const page = await prisma.page.findFirstOrThrow({ where: { organizationId: org, slug: 'about' } });
    const restored = await call('POST', `/v2/content/page/${page.id}/versions/1/restore/`, { restore_as: 'draft' }, fx.as('aAdmin', 'aDev')!);
    expect(restored.statusCode, restored.body).toBeLessThan(300);
    expect((await call('GET', '/v2/pages/*/about/?preview=1')).json().data).toMatchObject({ version: 3, version_saved_by: { type: 'person', name: fx.people.aAdmin.email } });
    expect((await call('PATCH', '/v2/pages/*/about/', { fields: { body: 'Mine' }, base_version: 2 }, ada)).statusCode).toBe(409);
  });

  it('the item of another environment is not there to be stale', async () => {
    const other = fx.bearer(fx.env.bDev.write);
    expect((await call('PATCH', '/v2/pages/*/about/', { fields: { body: 'x' }, base_version: 1 }, other)).statusCode).toBe(404);
    expect((await call('GET', '/v2/pages/*/about/?preview=1', undefined, other)).statusCode).toBe(404);
  });
});
