/**
 * Spec 078: copy and sync between environments, driven through the API alone, each environment with its own key.
 */
import { describe, it, expect, beforeAll, afterAll, beforeEach, vi } from 'vitest';

const { add } = vi.hoisted(() => ({ add: vi.fn(async () => ({})) }));
vi.mock('../../src/jobs/webhooks/webhook.queue.js', () => ({ getWebhookQueue: () => ({ add }) }));
import type { FastifyInstance } from 'fastify';
import { buildApp } from '../../src/app.js';
import { prisma } from '../../src/shared/database/client.js';
import { resetStorageDriver } from '../../src/shared/storage/index.js';
import { getAuditWriter } from '../../src/shared/audit/writer.js';
import { createAccessFixture, memoryStorage, type AccessFixture, type EnvName } from './fixtures.js';

type Headers = Record<string, string>;
interface Thing { key: string; kind: string; title: string; state: string; changed: string[]; target_key?: string; paired_by?: string }

describe('copy and sync between environments (database)', () => {
  let app: FastifyInstance;
  let fx: AccessFixture;
  let storage: ReturnType<typeof memoryStorage>;
  let dev: Headers;
  let prod: Headers;

  const call = async (method: 'GET' | 'POST' | 'PATCH' | 'DELETE', url: string, headers: Headers, payload?: unknown) => {
    const res = await app.inject({ method, url, headers, ...(payload !== undefined && { payload: payload as object }) });
    return { status: res.statusCode, body: res.body ? res.json() : {} };
  };
  const ok = async (method: 'GET' | 'POST' | 'PATCH' | 'DELETE', url: string, headers: Headers, payload?: unknown) => {
    const res = await call(method, url, headers, payload);
    if (res.status >= 300) throw new Error(`${method} ${url} -> ${res.status} ${JSON.stringify(res.body).slice(0, 400)}`);
    return res.body.data ?? res.body;
  };
  const manifestOf = (from: Headers) => ok('GET', '/v2/admin/sync/manifest/', from);
  const compare = async (from: Headers, to: Headers): Promise<{ things: Thing[]; counts: Record<string, number>; last_synced_at: string | null }> =>
    ok('POST', '/v2/admin/sync/compare/', to, { manifest: await manifestOf(from) });
  const stateOf = async (from: Headers, to: Headers) => Object.fromEntries((await compare(from, to)).things.map((t) => [t.title, t.state]));
  const keyOf = async (from: Headers, title: string) => ((await manifestOf(from)).entries as Array<{ key: string; title: string }>).find((e) => e.title === title)!.key;

  /** The whole exchange, as a script or the Admin UI does it */
  const sync = async (from: Headers, to: Headers, slug: string, options: { items?: string[] | 'changed' | 'all'; raw?: boolean; record?: boolean } & Record<string, unknown> = {}) => {
    const { items = 'changed', raw, record = true, ...run } = options;
    const manifest = await manifestOf(from);
    const compared = await ok('POST', '/v2/admin/sync/compare/', to, { manifest });
    const things = compared.things as Thing[];
    const wanted = Array.isArray(items) ? items : things.filter((t) => t.state !== 'only_target' && (items === 'all' || t.state !== 'same')).map((t) => t.key);
    if (!wanted.length) return { status: 200, body: { data: { created: [], updated: [], removed: [], nothing: true } } };
    const have = things.filter((t) => t.state !== 'only_source').map((t) => t.key);
    const built = await ok('POST', '/v2/admin/sync/package/', from, { items: wanted, have });
    const res = await call('POST', '/v2/admin/sync/run/', to, { ...built, manifest, confirm: slug, ...run });
    if (res.status === 200 && !run.dry_run && record && res.body.data.record) await ok('POST', '/v2/admin/sync/record/', from, res.body.data.record);
    if (!raw && res.status !== 200) throw new Error(`run -> ${res.status} ${JSON.stringify(res.body).slice(0, 600)}`);
    return res;
  };
  const pageIn = async (headers: Headers, slug: string, extra = '') => (await call('GET', `/v2/pages/*/${slug}/?${extra}`, headers)).body.data;

  beforeAll(async () => {
    app = await buildApp({ logger: false });
    await app.ready();
  });
  afterAll(async () => app.close());
  beforeEach(async () => {
    storage = memoryStorage();
    resetStorageDriver(storage.driver);
    fx = await createAccessFixture();
    dev = fx.bearer(fx.env.aDev.write);
    prod = fx.bearer(fx.env.aProd.write);

    // Development: a file, a collection of items with no slug, a page that shows the file and refers to an item
    const fileKey = `${fx.env.aDev.id}/uploads/hero.png`;
    storage.files.set(fileKey, { body: Buffer.from('89504e470d0a1a0a0000000d49484452000000010000000108060000001f15c4890000000d49444154789c626001000000050001a5f645400000000049454e44ae426082', 'hex'), contentType: 'image/png' });
    await prisma.media.create({ data: { organizationId: fx.env.aDev.id, filename: 'hero.png', mimeType: 'image/png', size: storage.files.get(fileKey)!.body.length, url: storage.driver.publicUrl(fileKey), storageKey: fileKey } });
    await ok('POST', '/v2/admin/collections/', dev, { key: 'faq', name: 'FAQ', schema: { fields: [{ key: 'question', name: 'Question', type: 'short_text' }, { key: 'answer', name: 'Answer', type: 'long_text' }] } });
    await ok('POST', '/v2/content/', dev, { key: 'faq', status: 'published', fields: { question: 'Do you ship?', answer: 'Yes' } });
    await ok('POST', '/v2/content/', dev, { key: 'faq', status: 'published', fields: { question: 'Do you gift wrap?', answer: 'Yes' } });
    await prisma.pageType.create({
      data: { organizationId: fx.env.aDev.id, slug: 'landing', name: 'Landing', schema: { fields: [{ key: 'title', type: 'short_text' }, { key: 'body', type: 'long_text' }, { key: 'hero', type: 'media' }, { key: 'questions', type: 'reference', reference_type: 'collection', collection_key: 'faq', multiple: true }] } },
    });
    await ok('POST', '/v2/pages/', dev, { page_type: 'landing', slug: 'home', status: 'published', fields: { title: 'Home', body: 'Welcome', hero: storage.driver.publicUrl(fileKey), questions: [2] } });
    await ok('POST', '/v2/pages/', dev, { page_type: null, slug: 'about', status: 'published', fields: { title: 'About', body: 'Who we are' } });
    await prisma.author.create({ data: { organizationId: fx.env.aDev.id, slug: 'ada', firstName: 'A', lastName: 'L', email: 'a@example.com' } });
    await ok('POST', '/v2/posts/', dev, { slug: 'hello', title: 'Hello', body: 'First post', status: 'published', author: 'ada' });
    // Production numbers its own items: one is there already, so nothing can match by number
    await ok('POST', '/v2/admin/collections/', prod, { key: 'notices', name: 'Notices', schema: { fields: [{ key: 'text', name: 'Text', type: 'short_text' }] } });
    await ok('POST', '/v2/content/', prod, { key: 'notices', status: 'published', fields: { text: 'Only in production' } });
  });

  describe('comparing', () => {
    it('lists what each side has, with names of what differs and never a value', async () => {
      const manifest = await manifestOf(dev);
      const text = JSON.stringify(manifest);
      expect(text).not.toContain('Who we are');
      expect(text).not.toContain('Welcome');
      expect(text).not.toContain('blob.test');
      expect(manifest.entries.map((e: { kind: string }) => e.kind).sort()).toEqual(['author', 'collection', 'item', 'item', 'media', 'page', 'page', 'page_type', 'post']);

      const result = await compare(dev, prod);
      expect(result.last_synced_at).toBeNull();
      expect(result.counts).toMatchObject({ only_source: 9, only_target: 2, same: 0 });
      expect(result.things.filter((t) => t.state === 'only_target').map((t) => t.title).sort()).toEqual(['Notices', 'Only in production']);
    });

    it('refuses another tenant and the environment itself', async () => {
      const other = await call('POST', '/v2/admin/sync/compare/', fx.bearer(fx.env.bDev.write), { manifest: await manifestOf(dev) });
      expect(other.status).toBe(422);
      expect(other.body.code).toBe('NOT_A_SIBLING');
      const self = await call('POST', '/v2/admin/sync/compare/', dev, { manifest: await manifestOf(dev) });
      expect(self.body.code).toBe('SAME_ENVIRONMENT');
    });
  });

  describe('content that does not fit its type (spec 079)', () => {
    const spoil = async () => {
      const type = await prisma.pageType.findFirstOrThrow({ where: { organizationId: fx.env.aDev.id, slug: 'landing' } });
      const schema = type.schema as { fields: object[] };
      await prisma.pageType.update({ where: { id: type.id }, data: { schema: { fields: [...schema.fields, { key: 'lead', name: 'Lead', type: 'short_text', required: true }] } } });
    };

    it('is refused when it would arrive live, with nothing changed; a preview says so', async () => {
      await spoil();
      const preview = await sync(dev, prod, 'a-prod', { arrive: 'keep', dry_run: true });
      expect(preview.body.data.warnings.join('\n')).toMatch(/landing\/home.*Lead is required/);
      const res = await sync(dev, prod, 'a-prod', { arrive: 'keep', raw: true });
      expect(res).toMatchObject({ status: 422, body: { code: 'CONTENT_INVALID', details: { problems: [{ item: 'page landing/home', path: 'lead' }] } } });
      expect(await prisma.page.count({ where: { organizationId: fx.env.aProd.id } })).toBe(0);
    });

    it('may arrive as a draft', async () => {
      await spoil();
      expect((await sync(dev, prod, 'a-prod', { arrive: 'draft' })).status).toBe(200);
      expect(await prisma.page.findFirst({ where: { organizationId: fx.env.aProd.id, slug: 'home' } })).toMatchObject({ status: 'DRAFT' });
    });
  });

  describe('a first sync, arriving as it is', () => {
    it('brings content, its file, its references, history, notes and schedules; then both sides are the same', async () => {
      // History: a second version of About. A review note by a person. A schedule in the future.
      await ok('PATCH', '/v2/pages/*/about/', dev, { fields: { title: 'About', body: 'Who we are, revised' }, status: 'published' });
      const about = await prisma.page.findFirstOrThrow({ where: { organizationId: fx.env.aDev.id, slug: 'about' } });
      await ok('POST', `/v2/content/page/${about.id}/notes/`, fx.as('aAdmin', 'aDev')!, { type: 'question', body: 'Is this the final wording?' });
      const later = new Date(Date.now() + 7 * 86_400_000);
      await prisma.contentSchedule.create({ data: { organizationId: fx.env.aDev.id, contentType: 'PAGE', contentId: about.id, scheduleType: 'ONE_TIME', unpublishAt: later, timezone: 'UTC', status: 'PENDING', nextExecutionAt: later } });

      const res = await sync(dev, prod, 'a-prod', { arrive: 'keep' });
      const report = res.body.data;
      expect(report.created).toHaveLength(9);
      expect(report.updated).toEqual([]);
      expect(report.safety_backup.id).toBeTruthy();
      expect(report.history).toBeGreaterThanOrEqual(6);
      expect(report.notes).toBe(1);
      expect(report.schedules.brought).toBe(1);

      // The file is production's own copy
      const file = await prisma.media.findFirstOrThrow({ where: { organizationId: fx.env.aProd.id } });
      expect(file.storageKey.startsWith(`${fx.env.aProd.id}/`)).toBe(true);
      expect(storage.files.has(file.storageKey)).toBe(true);
      // The page shows it, and refers to the same question under production's number for it
      const home = (await call('GET', '/v2/pages/landing/home/?levels=2', fx.bearer(fx.env.aProd.read))).body.data;
      expect(home.fields.hero).toBe(file.url);
      expect(JSON.stringify(home.fields.questions)).toContain('Do you gift wrap?');
      const wrapped = await prisma.collectionItem.findFirstOrThrow({ where: { organizationId: fx.env.aProd.id, collection: { key: 'faq' }, versions: { some: { fields: { path: ['question'], equals: 'Do you gift wrap?' } } } } });
      expect(wrapped.numericId).not.toBe(2);

      // History, the note with its author, and the schedule
      const there = await prisma.page.findFirstOrThrow({ where: { organizationId: fx.env.aProd.id, slug: 'about' }, include: { versions: { orderBy: { versionNumber: 'asc' } } } });
      expect(there.versions.map((v) => v.versionNumber)).toEqual((await prisma.pageVersion.findMany({ where: { pageId: about.id }, orderBy: { versionNumber: 'asc' } })).map((v) => v.versionNumber));
      expect((await pageIn(fx.bearer(fx.env.aProd.read), 'about')).fields.body).toBe('Who we are, revised');
      const note = await prisma.contentNote.findFirstOrThrow({ where: { organizationId: fx.env.aProd.id } });
      expect(note.contentId).toBe(there.id);
      expect((note.author as { email?: string }).email).toBe('admin@a.test');
      expect(await prisma.contentSchedule.count({ where: { organizationId: fx.env.aProd.id, contentId: there.id, status: 'PENDING' } })).toBe(1);

      const after = await compare(dev, prod);
      expect(after.counts).toMatchObject({ same: 9, only_source: 0, only_target: 2, different: 0 });
      expect(after.last_synced_at).not.toBeNull();
      // The other way round they are the same too
      expect((await compare(prod, dev)).counts).toMatchObject({ same: 9, only_source: 2 });
    });

    it('a second sync brings only what changed, and adds nothing twice', async () => {
      await sync(dev, prod, 'a-prod', { arrive: 'keep' });
      const before = { pages: await prisma.page.count(), items: await prisma.collectionItem.count(), media: await prisma.media.count(), notes: await prisma.contentNote.count() };
      await ok('PATCH', '/v2/content/faq/1/', dev, { fields: { answer: 'Yes, worldwide' }, status: 'published' });
      expect(await stateOf(dev, prod)).toMatchObject({ 'Do you ship?': 'source_changed', 'Do you gift wrap?': 'same', Home: 'same' });
      const changed = (await compare(dev, prod)).things.find((t) => t.title === 'Do you ship?')!;
      expect(changed.changed).toEqual(['en.fields.answer']);

      const report = (await sync(dev, prod, 'a-prod', { arrive: 'keep' })).body.data;
      expect(report.updated).toHaveLength(1);
      expect(report.created).toEqual([]);
      expect({ pages: await prisma.page.count(), items: await prisma.collectionItem.count(), media: await prisma.media.count(), notes: await prisma.contentNote.count() }).toEqual(before);
      expect((await compare(dev, prod)).counts).toMatchObject({ same: 9, source_changed: 0 });
      // Nothing to do: nothing is written
      expect((await sync(dev, prod, 'a-prod', { arrive: 'keep' })).body.data.nothing).toBe(true);
    });
  });

  describe('back again', () => {
    it('a change made in the target is seen from the source, comes back, and brings no second copy of a note', async () => {
      const about = await prisma.page.findFirstOrThrow({ where: { organizationId: fx.env.aDev.id, slug: 'about' } });
      await ok('POST', `/v2/content/page/${about.id}/notes/`, fx.as('aAdmin', 'aDev')!, { type: 'question', body: 'Is this the final wording?' });
      await sync(dev, prod, 'a-prod', { arrive: 'keep' });
      // Production fixes the page and answers the note
      await ok('PATCH', '/v2/pages/*/about/', prod, { fields: { title: 'About', body: 'Fixed in production' }, status: 'published' });
      const there = await prisma.page.findFirstOrThrow({ where: { organizationId: fx.env.aProd.id, slug: 'about' } });
      const note = await prisma.contentNote.findFirstOrThrow({ where: { organizationId: fx.env.aProd.id } });
      await ok('POST', `/v2/content/page/${there.id}/notes/${note.id}/replies/`, fx.as('aAdmin', 'aProd')!, { body: 'Yes, it is.' });

      // Development knows what it sent: the change is production's alone
      expect(await stateOf(prod, dev)).toMatchObject({ About: 'source_changed', Hello: 'same' });
      expect(await stateOf(dev, prod)).toMatchObject({ About: 'target_changed' });
      const report = (await sync(prod, dev, 'a-dev', { arrive: 'keep' })).body.data;
      expect(report.updated).toHaveLength(1);
      expect((await pageIn(fx.bearer(fx.env.aDev.read), 'about')).fields.body).toBe('Fixed in production');
      const notes = await prisma.contentNote.findMany({ where: { organizationId: fx.env.aDev.id }, include: { replies: true } });
      expect(notes).toHaveLength(1);
      expect(notes[0]!.replies.map((r) => r.body)).toEqual(['Yes, it is.']);
      expect(await stateOf(dev, prod)).toMatchObject({ About: 'same' });
    });

    it('a schedule whose time has passed is shown and not brought, unless it is asked for', async () => {
      const about = await prisma.page.findFirstOrThrow({ where: { organizationId: fx.env.aDev.id, slug: 'about' } });
      const past = new Date(Date.now() - 86_400_000);
      await prisma.contentSchedule.create({ data: { organizationId: fx.env.aDev.id, contentType: 'PAGE', contentId: about.id, scheduleType: 'ONE_TIME', unpublishAt: past, timezone: 'UTC', status: 'PENDING', nextExecutionAt: past } });
      const key = await keyOf(dev, 'About');
      const report = (await sync(dev, prod, 'a-prod', { arrive: 'keep', items: [key] })).body.data;
      expect(report.schedules).toEqual({ brought: 0, past: [key] });
      expect(await prisma.contentSchedule.count({ where: { organizationId: fx.env.aProd.id } })).toBe(0);
      await ok('PATCH', '/v2/pages/*/about/', dev, { fields: { title: 'About', body: 'Once more' }, status: 'published' });
      const asked = (await sync(dev, prod, 'a-prod', { arrive: 'keep', items: [key], run_past_schedules: [key] })).body.data;
      expect(asked.schedules.brought).toBe(1);
    });
  });

  describe('arriving as drafts', () => {
    it('what is live stays live; the new text waits as a draft, and is not brought twice', async () => {
      await sync(dev, prod, 'a-prod', { arrive: 'keep' });
      await ok('PATCH', '/v2/pages/*/about/', dev, { fields: { title: 'About', body: 'New in development' }, status: 'published' });
      const report = (await sync(dev, prod, 'a-prod')).body.data;
      expect(report.arrive).toBe('draft');
      expect(report.updated).toHaveLength(1);

      expect((await pageIn(fx.bearer(fx.env.aProd.read), 'about')).fields.body).toBe('Who we are');
      expect((await pageIn(prod, 'about', 'preview=1')).fields.body).toBe('New in development');
      expect(await stateOf(dev, prod)).toMatchObject({ About: 'pending' });
      const versions = await prisma.pageVersion.count({ where: { page: { organizationId: fx.env.aProd.id, slug: 'about' } } });
      const again = (await sync(dev, prod, 'a-prod', { items: [await keyOf(dev, 'About')] })).body.data;
      expect(again.unchanged).toHaveLength(1);
      expect(await prisma.pageVersion.count({ where: { page: { organizationId: fx.env.aProd.id, slug: 'about' } } })).toBe(versions);
    });

    it('something new arrives as a draft and reaches no visitor', async () => {
      const report = (await sync(dev, prod, 'a-prod', { items: [await keyOf(dev, 'About')] })).body.data;
      expect(report.created).toHaveLength(1);
      expect((await call('GET', '/v2/pages/*/about/', fx.bearer(fx.env.aProd.read))).status).toBe(404);
      expect((await pageIn(prod, 'about', 'preview=1')).fields.body).toBe('Who we are');
      expect((await prisma.page.findFirstOrThrow({ where: { organizationId: fx.env.aProd.id, slug: 'about' } })).status).toBe('DRAFT');
      // With history too, it reads as waiting, not as different
      await ok('PATCH', '/v2/pages/*/about/', dev, { fields: { title: 'About', body: 'Second version' }, status: 'published' });
      await sync(dev, prod, 'a-prod', { items: [await keyOf(dev, 'Home'), 'page_type:landing', 'collection:faq'] });
      expect(await stateOf(dev, prod)).toMatchObject({ Home: 'pending' });
    });
  });

  describe('changed on both sides', () => {
    beforeEach(async () => {
      await sync(dev, prod, 'a-prod', { arrive: 'keep' });
      await ok('PATCH', '/v2/pages/*/about/', dev, { fields: { title: 'About', body: 'Changed in development' }, status: 'published' });
      await ok('PATCH', '/v2/pages/*/about/', prod, { fields: { title: 'About', body: 'Changed in production' }, status: 'published' });
      await ok('PATCH', '/v2/posts/hello/', prod, { title: 'Hello', body: 'Fixed a typo in production', status: 'published' });
    });

    it('is shown as a conflict, and a run without a choice is refused and changes nothing', async () => {
      expect(await stateOf(dev, prod)).toMatchObject({ About: 'conflict', Hello: 'target_changed' });
      const res = await sync(dev, prod, 'a-prod', { arrive: 'keep', raw: true, items: [await keyOf(dev, 'About'), await keyOf(dev, 'Hello')] });
      expect(res.status).toBe(409);
      expect(res.body.code).toBe('SYNC_CONFLICTS');
      expect(JSON.stringify(res.body)).not.toContain('Changed in');
      expect((await pageIn(fx.bearer(fx.env.aProd.read), 'about')).fields.body).toBe('Changed in production');
    });

    it('each is settled by the choice made for it', async () => {
      const about = await keyOf(dev, 'About');
      const hello = await keyOf(dev, 'Hello');
      const report = (await sync(dev, prod, 'a-prod', { arrive: 'keep', items: [about, hello], resolutions: { [about]: 'source', [hello]: 'target' } })).body.data;
      expect(report.updated).toEqual([about]);
      expect(report.left).toEqual([hello]);
      expect((await pageIn(fx.bearer(fx.env.aProd.read), 'about')).fields.body).toBe('Changed in development');
      expect((await call('GET', '/v2/posts/hello/', fx.bearer(fx.env.aProd.read))).body.data.body).toBe('Fixed a typo in production');
      expect(await stateOf(dev, prod)).toMatchObject({ About: 'same', Hello: 'target_changed' });
    });
  });

  describe('removing', () => {
    beforeEach(async () => {
      await sync(dev, prod, 'a-prod', { arrive: 'keep' });
      await ok('POST', '/v2/pages/', prod, { page_type: null, slug: 'old-offer', status: 'published', fields: { title: 'Old offer' } });
    });

    it('nothing that is only in the target is removed unless it is named', async () => {
      await ok('PATCH', '/v2/pages/*/about/', dev, { fields: { title: 'About', body: 'Again' }, status: 'published' });
      const report = (await sync(dev, prod, 'a-prod', { arrive: 'keep' })).body.data;
      expect(report.removed).toEqual([]);
      expect((await call('GET', '/v2/pages/*/old-offer/', fx.bearer(fx.env.aProd.read))).status).toBe(200);
    });

    it('a named thing is removed; one the source also has is kept', async () => {
      const old = await keyOf(prod, 'Old offer');
      const about = await keyOf(dev, 'About');
      const report = (await sync(dev, prod, 'a-prod', { arrive: 'keep', items: [await keyOf(dev, 'Home')], remove: [old, about] })).body.data;
      expect(report.removed).toEqual([old]);
      expect(report.kept.map((k: { key: string }) => k.key)).toEqual([about]);
      expect((await call('GET', '/v2/pages/*/old-offer/', fx.bearer(fx.env.aProd.read))).status).toBe(404);
      expect((await call('GET', '/v2/pages/*/about/', fx.bearer(fx.env.aProd.read))).status).toBe(200);
      // In the trash, not gone
      expect(await prisma.page.count({ where: { organizationId: fx.env.aProd.id, slug: 'old-offer', deletedAt: { not: null } } })).toBe(1);
    });

    it('removing without the whole manifest is refused', async () => {
      const built = await ok('POST', '/v2/admin/sync/package/', dev, { items: [await keyOf(dev, 'Home')] });
      const res = await call('POST', '/v2/admin/sync/run/', prod, { ...built, confirm: 'a-prod', remove: [await keyOf(prod, 'Old offer')] });
      expect(res.status).toBe(422);
    });

    it('replace all makes the target a mirror, and still never removes a form', async () => {
      await prisma.form.create({ data: { organizationId: fx.env.aProd.id, key: 'contact', name: 'Contact', status: 'published' } });
      const report = (await sync(dev, prod, 'a-prod', { arrive: 'keep', items: 'all', replace_all: true })).body.data;
      expect(report.removed).toHaveLength(2);
      expect(report.kept.map((k: { key: string }) => k.key)).toEqual(['form:contact']);
      expect(await prisma.form.count({ where: { organizationId: fx.env.aProd.id } })).toBe(1);
      const after = await compare(dev, prod);
      expect(after.things.filter((t) => t.state === 'only_target').map((t) => t.kind).sort()).toEqual(['collection', 'form']);
    });
  });

  describe('replacing one kind', () => {
    it('mirrors only the kinds asked for', async () => {
      await sync(dev, prod, 'a-prod', { arrive: 'keep' });
      await ok('POST', '/v2/pages/', prod, { page_type: null, slug: 'old-offer', status: 'published', fields: { title: 'Old offer' } });
      await prisma.author.create({ data: { organizationId: fx.env.aProd.id, slug: 'grace', firstName: 'G', lastName: 'H', email: 'g@example.com' } });
      await ok('POST', '/v2/posts/', prod, { slug: 'only-here', title: 'Only here', body: 'x', status: 'published', author: 'grace' });
      const oldOffer = await keyOf(prod, 'Old offer');
      const report = (await sync(dev, prod, 'a-prod', { arrive: 'keep', items: [await keyOf(dev, 'About')], replace: ['page'] })).body.data;
      expect(report.removed).toEqual([oldOffer]);
      expect((await call('GET', '/v2/posts/only-here/', fx.bearer(fx.env.aProd.read))).status).toBe(200);
      expect((await call('GET', '/v2/pages/*/old-offer/', fx.bearer(fx.env.aProd.read))).status).toBe(404);
      // Only removable kinds can be named
      const bad = await sync(dev, prod, 'a-prod', { raw: true, arrive: 'keep', items: [await keyOf(dev, 'About')], replace: ['form'] });
      expect(bad.status).toBe(400);
    });
  });

  describe('the webhook', () => {
    it('one environment.synced event per run that changed something, with counts and kinds and no content', async () => {
      add.mockClear();
      await prisma.webhook.create({ data: { organizationId: fx.env.aProd.id, name: 'Site', url: 'https://site.example.test/hook', events: ['ENVIRONMENT_SYNCED'], isActive: true } });
      await sync(dev, prod, 'a-prod', { arrive: 'keep' });
      const calls = add.mock.calls.map((c) => c[1] as { event: string; payload: { data: Record<string, unknown> } });
      const synced = calls.filter((c) => c.event === 'environment.synced');
      expect(synced).toHaveLength(1);
      expect(synced[0]!.payload.data).toMatchObject({ type: 'environment', source: { slug: 'a-dev' }, arrive: 'keep', counts: { created: 9, updated: 0, removed: 0 } });
      expect(synced[0]!.payload.data.kinds).toEqual(['author', 'collection', 'item', 'media', 'page', 'page_type', 'post']);
      expect(JSON.stringify(synced)).not.toContain('Who we are');
      // No per-item content events
      expect(calls.filter((c) => c.event.startsWith('page.'))).toHaveLength(0);
      // A preview, and a run that changes nothing, send none
      add.mockClear();
      await sync(dev, prod, 'a-prod', { arrive: 'keep', dry_run: true, items: [await keyOf(dev, 'About')] });
      await sync(dev, prod, 'a-prod', { arrive: 'keep', items: [await keyOf(dev, 'About')] });
      expect(add.mock.calls.filter((c) => (c[1] as { event: string }).event === 'environment.synced')).toHaveLength(0);
    });
  });

  describe('commerce', () => {
    const product = (price: number, stock: number, extra: object[] = []) => ({
      title: 'Kettle', slug: 'kettle', status: 'active',
      variants: [{ sku: 'KET-1', title: 'Steel', price, currency: 'USD', stock }, ...extra],
    });
    beforeEach(async () => {
      await ok('POST', '/v2/admin/commerce/catalog/install/', dev, {});
      await ok('POST', '/v2/content/', dev, { key: 'products', status: 'published', fields: product(40, 100) });
      await sync(dev, prod, 'a-prod', { arrive: 'keep' });
      // Production sells some
      const there = await prisma.collectionItem.findFirstOrThrow({ where: { organizationId: fx.env.aProd.id, collection: { key: 'products' } } });
      await ok('PATCH', `/v2/content/products/${there.numericId}/`, prod, { fields: product(40, 7), status: 'published' });
      await prisma.order.create({ data: { organizationId: fx.env.aProd.id, tokenHash: 'order-one', provider: 'stripe', status: 'paid', fulfillmentStatus: 'unfulfilled', currency: 'USD', subtotal: 4000, total: 4000, lines: [{ sku: 'KET-1', title: 'Kettle', quantity: 1, unit_price: 4000, total: 4000 }], testMode: true } });
    });
    const stockIn = async (env: EnvName) => {
      const item = await prisma.collectionItem.findFirstOrThrow({ where: { organizationId: fx.env[env].id, collection: { key: 'products' }, deletedAt: null }, include: { versions: { orderBy: { versionNumber: 'desc' }, take: 1 } } });
      return (item.versions[0]!.fields as { variants: Array<{ sku: string; stock: number; price: number }> }).variants;
    };

    it('stock is not a difference, and a price change is listed before it is made', async () => {
      expect(await stateOf(dev, prod)).toMatchObject({ Kettle: 'same' });
      const here = await prisma.collectionItem.findFirstOrThrow({ where: { organizationId: fx.env.aDev.id, collection: { key: 'products' } } });
      await ok('PATCH', `/v2/content/products/${here.numericId}/`, dev, { fields: product(45, 100, [{ sku: 'KET-2', title: 'Copper', price: 60, currency: 'USD', stock: 12 }]), status: 'published' });

      const preview = (await sync(dev, prod, 'a-prod', { arrive: 'keep', dry_run: true })).body.data;
      expect(preview.dry_run).toBe(true);
      expect(preview.commerce.price_changes).toEqual([{ product: 'Kettle', sku: 'KET-1', from: 40, to: 45, currency: 'USD' }]);
      expect(preview.commerce.new_variants).toEqual([{ product: 'Kettle', sku: 'KET-2', stock: 12 }]);
      expect(preview.commerce.with_orders).toEqual([{ product: 'Kettle', skus: ['KET-1'] }]);
      expect((await stockIn('aProd')).map((v) => v.price)).toEqual([40]);

      await sync(dev, prod, 'a-prod', { arrive: 'keep' });
      expect(await stockIn('aProd')).toMatchObject([{ sku: 'KET-1', stock: 7, price: 45 }, { sku: 'KET-2', stock: 12, price: 60 }]);
      expect(await prisma.order.count({ where: { organizationId: fx.env.aProd.id } })).toBe(1);
      expect(await prisma.order.count({ where: { organizationId: fx.env.aDev.id } })).toBe(0);
      expect(await stateOf(dev, prod)).toMatchObject({ Kettle: 'same' });
    });

    it('a product someone has paid for and not received is removed with a warning in the preview, and its order stays', async () => {
      const here = await prisma.collectionItem.findFirstOrThrow({ where: { organizationId: fx.env.aDev.id, collection: { key: 'products' } } });
      await ok('DELETE', `/v2/content/products/${here.numericId}/`, dev);
      const kettle = await keyOf(prod, 'Kettle');
      const preview = (await sync(dev, prod, 'a-prod', { arrive: 'keep', items: [await keyOf(dev, 'About')], remove: [kettle], dry_run: true })).body.data;
      expect(preview.commerce.removed_with_orders).toEqual([{ product: 'Kettle', skus: ['KET-1'] }]);
      expect(preview.removed).toEqual([kettle]);
      const report = (await sync(dev, prod, 'a-prod', { arrive: 'keep', items: [await keyOf(dev, 'About')], remove: [kettle] })).body.data;
      expect(report.removed).toEqual([kettle]);
      expect(report.commerce.removed_with_orders).toHaveLength(1);
      expect(await prisma.collectionItem.count({ where: { organizationId: fx.env.aProd.id, collection: { key: 'products' }, deletedAt: null } })).toBe(0);
      expect(await prisma.order.count({ where: { organizationId: fx.env.aProd.id, status: 'paid' } })).toBe(1);
    });
  });

  describe('settings', () => {
    it('each banner and the theme move on their own; the site address never does', async () => {
      const devOrg = await prisma.organization.findUniqueOrThrow({ where: { id: fx.env.aDev.id } });
      await prisma.organization.update({ where: { id: devOrg.id }, data: { settings: { ...(devOrg.settings as object), site: { base_url: 'https://dev.example.test', theme: { radius: 'soft' }, banners: [{ id: 'sale', message: 'Sale on now', tone: 'info', scope: 'site' }, { id: 'hours', message: 'Closed Monday', tone: 'info', scope: 'site' }] } } } });
      const prodOrg = await prisma.organization.findUniqueOrThrow({ where: { id: fx.env.aProd.id } });
      await prisma.organization.update({ where: { id: prodOrg.id }, data: { settings: { ...(prodOrg.settings as object), site: { base_url: 'https://www.example.test', banners: [{ id: 'cookies', message: 'We use none', tone: 'info', scope: 'site' }] } } } });

      const kinds = (await compare(dev, prod)).things.filter((t) => ['banner', 'theme'].includes(t.kind)).map((t) => `${t.key}:${t.state}`).sort();
      expect(kinds).toEqual(['banner:cookies:only_target', 'banner:hours:only_source', 'banner:sale:only_source', 'theme:only_source']);
      await sync(dev, prod, 'a-prod', { arrive: 'keep', items: ['banner:sale'] });
      const site = ((await prisma.organization.findUniqueOrThrow({ where: { id: fx.env.aProd.id } })).settings as { site: { base_url: string; theme?: unknown; banners: Array<{ id: string }> } }).site;
      expect(site.banners.map((b) => b.id)).toEqual(['cookies', 'sale']);
      expect(site.theme).toBeUndefined();
      expect(site.base_url).toBe('https://www.example.test');

      await sync(dev, prod, 'a-prod', { arrive: 'keep', items: ['theme'], remove: ['banner:cookies'] });
      const after = ((await prisma.organization.findUniqueOrThrow({ where: { id: fx.env.aProd.id } })).settings as { site: { base_url: string; theme?: unknown; banners: Array<{ id: string }> } }).site;
      expect(after.theme).toEqual({ radius: 'soft' });
      expect(after.banners.map((b) => b.id)).toEqual(['sale']);
      expect(after.base_url).toBe('https://www.example.test');
    });
  });

  describe('safety', () => {
    it('a dry run changes nothing, and a real run needs the target named', async () => {
      const before = await prisma.page.count({ where: { organizationId: fx.env.aProd.id } });
      const preview = (await sync(dev, prod, 'a-prod', { dry_run: true, arrive: 'keep' })).body.data;
      expect(preview.created).toHaveLength(9);
      expect(preview.safety_backup).toBeUndefined();
      expect(await prisma.page.count({ where: { organizationId: fx.env.aProd.id } })).toBe(before);
      expect(await prisma.media.count({ where: { organizationId: fx.env.aProd.id } })).toBe(0);
      expect(await prisma.contentBackup.count({ where: { organizationId: fx.env.aProd.id } })).toBe(0);
      expect(await prisma.syncBaseline.count()).toBe(0);

      for (const confirm of [undefined, 'a-dev', 'yes']) {
        const res = await sync(dev, prod, confirm as string, { raw: true, arrive: 'keep' });
        expect(res.status).toBe(422);
        expect(res.body.code).toBe('CONFIRMATION_REQUIRED');
      }
      expect(await prisma.page.count({ where: { organizationId: fx.env.aProd.id } })).toBe(before);
    });

    it('things that were already in both are paired by name, or by content when they have no name', async () => {
      // Production was filled by hand with the same content: other keys, other numbers
      await ok('POST', '/v2/admin/collections/', prod, { key: 'faq', name: 'FAQ', schema: { fields: [{ key: 'question', name: 'Question', type: 'short_text' }, { key: 'answer', name: 'Answer', type: 'long_text' }] } });
      await ok('POST', '/v2/content/', prod, { key: 'faq', status: 'published', fields: { question: 'Do you gift wrap?', answer: 'Yes' } });
      await ok('POST', '/v2/pages/', prod, { page_type: null, slug: 'about', status: 'published', fields: { title: 'About', body: 'Older text' } });
      const things = (await compare(dev, prod)).things;
      expect(things.find((t) => t.title === 'About')).toMatchObject({ state: 'different', paired_by: 'name' });
      expect(things.find((t) => t.title === 'Do you gift wrap?')).toMatchObject({ state: 'same', paired_by: 'content' });

      await sync(dev, prod, 'a-prod', { arrive: 'keep', items: 'all' });
      expect(await prisma.page.count({ where: { organizationId: fx.env.aProd.id, slug: 'about' } })).toBe(1);
      expect(await prisma.collectionItem.count({ where: { organizationId: fx.env.aProd.id, collection: { key: 'faq' } } })).toBe(2);
      const after = (await compare(dev, prod)).things;
      expect(after.filter((t) => t.paired_by)).toEqual([]);
      expect(after.find((t) => t.title === 'About')!.state).toBe('same');
    });

    it('two runs into one environment at once: one is written, the other is told to compare again', async () => {
      const manifest = await manifestOf(dev);
      const built = await ok('POST', '/v2/admin/sync/package/', dev, { items: [await keyOf(dev, 'About')] });
      const body = { ...built, manifest, confirm: 'a-prod', arrive: 'keep' };
      const results = await Promise.all([call('POST', '/v2/admin/sync/run/', prod, body), call('POST', '/v2/admin/sync/run/', prod, body), call('POST', '/v2/admin/sync/run/', prod, body)]);
      expect(results.map((r) => r.status).sort()).toEqual([200, 409, 409]);
      expect(results.filter((r) => r.status === 409).every((r) => r.body.code === 'SYNC_IN_PROGRESS')).toBe(true);
      expect(await prisma.page.count({ where: { organizationId: fx.env.aProd.id, slug: 'about' } })).toBe(1);
      expect(await prisma.pageVersion.count({ where: { page: { organizationId: fx.env.aProd.id, slug: 'about' } } })).toBe(1);
      // Afterwards a run goes through again
      expect((await call('POST', '/v2/admin/sync/run/', prod, body)).status).toBe(200);
    });

    it('one audit entry on each side, with counts and no content', async () => {
      await sync(dev, prod, 'a-prod', { arrive: 'keep' });
      await getAuditWriter().flush();
      const target = await prisma.auditEvent.findMany({ where: { organizationId: fx.env.aProd.id, action: 'environment.synced' } });
      const source = await prisma.auditEvent.findMany({ where: { organizationId: fx.env.aDev.id, action: 'environment.sync.sent' } });
      expect(target).toHaveLength(1);
      expect(source).toHaveLength(1);
      expect(target[0]!.metadata).toMatchObject({ source: 'a-dev', created: 9, updated: 0, removed: 0 });
      expect(source[0]!.metadata).toMatchObject({ target: 'a-prod', created: 9 });
      expect(JSON.stringify([target, source])).not.toContain('Who we are');
      // No per-item content events were recorded for what arrived
      expect(await prisma.auditEvent.count({ where: { organizationId: fx.env.aProd.id, action: { startsWith: 'content.page' } } })).toBe(0);
    });
  });

  describe('found by the independent review', () => {
    it('a draft that arrived and was published in the target is the same afterwards, not "changed in the target"', async () => {
      await sync(dev, prod, 'a-prod', { arrive: 'keep' });
      await ok('PATCH', '/v2/pages/*/about/', dev, { fields: { title: 'About', body: 'Approved upstream' }, status: 'published' });
      await sync(dev, prod, 'a-prod');
      expect(await stateOf(dev, prod)).toMatchObject({ About: 'pending' });
      await ok('PATCH', '/v2/pages/*/about/', prod, { status: 'published' });
      expect((await pageIn(fx.bearer(fx.env.aProd.read), 'about')).fields.body).toBe('Approved upstream');
      expect(await stateOf(dev, prod)).toMatchObject({ About: 'same' });
      // And back down: no stale draft comes along to sit over what is live
      await ok('PATCH', '/v2/pages/*/about/', prod, { fields: { title: 'About', body: 'Edited in production' }, status: 'published' });
      await sync(prod, dev, 'a-dev', { arrive: 'keep' });
      const about = await prisma.page.findFirstOrThrow({ where: { organizationId: fx.env.aDev.id, slug: 'about' }, include: { versions: { orderBy: { versionNumber: 'desc' }, take: 1 } } });
      expect(about.versions[0]).toMatchObject({ isDraft: false });
      expect((about.versions[0]!.fields as { body: string }).body).toBe('Edited in production');
    });

    it('a page here with the same address and another type is paired, and a draft arrival leaves it live as it is', async () => {
      await prisma.pageType.create({ data: { organizationId: fx.env.aProd.id, slug: 'basic', name: 'Basic', schema: { fields: [{ key: 'title', type: 'short_text' }] } } });
      await ok('POST', '/v2/pages/', prod, { page_type: 'basic', slug: 'home', status: 'published', fields: { title: 'The live home page' } });
      const there = await prisma.page.findFirstOrThrow({ where: { organizationId: fx.env.aProd.id, slug: 'home' }, include: { versions: true } });
      expect((await compare(dev, prod)).things.find((t) => t.title === 'Home')).toMatchObject({ state: 'different', paired_by: 'name' });
      await sync(dev, prod, 'a-prod', { items: [await keyOf(dev, 'Home'), 'page_type:landing', 'collection:faq'] });
      const after = await prisma.page.findUniqueOrThrow({ where: { id: there.id }, include: { versions: { orderBy: { versionNumber: 'asc' } }, pageType: true } });
      expect(after.status).toBe('PUBLISHED');
      expect(after.pageType?.slug).toBe('basic');
      // Its history is still its own, with the arrival on top as a draft
      expect(after.versions[0]!.id).toBe(there.versions[0]!.id);
      expect(after.versions.at(-1)!.isDraft).toBe(true);
      expect((await call('GET', '/v2/pages/basic/home/', fx.bearer(fx.env.aProd.read))).body.data.fields.title).toBe('The live home page');
    });

    it('an item here that once had the same slug is not taken for the new one', async () => {
      await ok('POST', '/v2/admin/collections/', dev, { key: 'offers', name: 'Offers', schema: { fields: [{ key: 'slug', name: 'Slug', type: 'short_text' }, { key: 'text', name: 'Text', type: 'short_text' }] } });
      await sync(dev, prod, 'a-prod', { arrive: 'keep', items: ['collection:offers'] });
      const made = await ok('POST', '/v2/content/', prod, { key: 'offers', status: 'published', fields: { slug: 'summer-sale', text: 'Renamed since' } });
      const id = (await prisma.collectionItem.findFirstOrThrow({ where: { organizationId: fx.env.aProd.id, collection: { key: 'offers' } } })).numericId;
      await ok('PATCH', `/v2/content/offers/${id}/`, prod, { fields: { slug: 'winter-sale', text: 'Renamed since' }, status: 'published' });
      await ok('POST', '/v2/content/', dev, { key: 'offers', status: 'published', fields: { slug: 'summer-sale', text: 'A new offer' } });
      void made;
      const report = (await sync(dev, prod, 'a-prod', { items: [await keyOf(dev, 'summer-sale')] })).body.data;
      expect(report.created).toHaveLength(1);
      const items = await prisma.collectionItem.findMany({ where: { organizationId: fx.env.aProd.id, collection: { key: 'offers' } }, orderBy: { numericId: 'asc' } });
      expect(items.map((i) => i.status)).toEqual(['PUBLISHED', 'DRAFT']);
      expect((await call('GET', '/v2/content/offers/', fx.bearer(fx.env.aProd.read))).body.data.offers.map((o: { text: string }) => o.text)).toEqual(['Renamed since']);
    });

    it('an address held by something in the trash here is said, not overwritten', async () => {
      await ok('POST', '/v2/pages/', prod, { page_type: null, slug: 'about', status: 'published', fields: { title: 'Another about' } });
      await ok('DELETE', '/v2/pages/*/about/', prod);
      const res = await sync(dev, prod, 'a-prod', { raw: true, items: [await keyOf(dev, 'About')] });
      expect(`${res.status} ${res.body.code}`).toBe('409 NAME_TAKEN');
      expect(res.body.message).toContain('in the trash');
    });

    it('a schedule arrives over a finished one, and one that already started is not brought unasked', async () => {
      await sync(dev, prod, 'a-prod', { arrive: 'keep' });
      const here = await prisma.page.findFirstOrThrow({ where: { organizationId: fx.env.aDev.id, slug: 'about' } });
      const there = await prisma.page.findFirstOrThrow({ where: { organizationId: fx.env.aProd.id, slug: 'about' } });
      await prisma.contentSchedule.create({ data: { organizationId: fx.env.aProd.id, contentType: 'PAGE', contentId: there.id, scheduleType: 'ONE_TIME', publishAt: new Date(Date.now() - 86_400_000), timezone: 'UTC', status: 'COMPLETED' } });
      const soon = new Date(Date.now() + 86_400_000);
      const made = await prisma.contentSchedule.create({ data: { organizationId: fx.env.aDev.id, contentType: 'PAGE', contentId: here.id, scheduleType: 'ONE_TIME', unpublishAt: soon, timezone: 'UTC', status: 'PENDING', nextExecutionAt: soon } });
      const key = await keyOf(dev, 'About');
      const report = (await sync(dev, prod, 'a-prod', { arrive: 'keep', items: [key] })).body.data;
      expect(report.schedules.brought).toBe(1);
      expect((await prisma.contentSchedule.findMany({ where: { organizationId: fx.env.aProd.id, contentId: there.id } })).map((s) => s.status)).toEqual(['PENDING']);

      // Published an hour ago, to be unpublished tomorrow: it would publish the moment it arrived
      await prisma.contentSchedule.update({ where: { id: made.id }, data: { publishAt: new Date(Date.now() - 3_600_000), status: 'ACTIVE' } });
      const second = (await sync(dev, prod, 'a-prod', { arrive: 'keep', items: [key] })).body.data;
      expect(second.schedules).toEqual({ brought: 0, past: [key] });
    });

    it('review notes written since come along even when the content did not change', async () => {
      await sync(dev, prod, 'a-prod', { arrive: 'keep' });
      const about = await prisma.page.findFirstOrThrow({ where: { organizationId: fx.env.aDev.id, slug: 'about' } });
      await ok('POST', `/v2/content/page/${about.id}/notes/`, fx.as('aAdmin', 'aDev')!, { type: 'task', body: 'Check the address' });
      const report = (await sync(dev, prod, 'a-prod', { arrive: 'keep', items: [await keyOf(dev, 'About')] })).body.data;
      expect(report.unchanged).toHaveLength(1);
      expect(report.notes).toBe(1);
      expect(await prisma.contentNote.count({ where: { organizationId: fx.env.aProd.id } })).toBe(1);
    });

    it('a package relabelled as one that needs no checking, and a manifest that leaves a thing out, are refused', async () => {
      const about = await keyOf(dev, 'About');
      const built = await ok('POST', '/v2/admin/sync/package/', dev, { items: [about] });
      built.package.version = 1;
      built.package.pages[0].versions[0].fields.body = 'Something the source never said';
      const relabelled = await call('POST', '/v2/admin/sync/run/', prod, { ...built, confirm: 'a-prod', arrive: 'keep' });
      expect(`${relabelled.status} ${relabelled.body.code}`).toBe('422 PACKAGE_NOT_FROM_SOURCE');

      await sync(dev, prod, 'a-prod', { arrive: 'keep' });
      await ok('PATCH', '/v2/pages/*/about/', prod, { fields: { title: 'About', body: 'Changed in production' }, status: 'published' });
      await ok('PATCH', '/v2/pages/*/about/', dev, { fields: { title: 'About', body: 'Changed in development' }, status: 'published' });
      const fresh = await ok('POST', '/v2/admin/sync/package/', dev, { items: [about] });
      const manifest = await manifestOf(dev);
      manifest.entries = manifest.entries.filter((e: { key: string }) => e.key !== about);
      const hidden = await call('POST', '/v2/admin/sync/run/', prod, { ...fresh, manifest, confirm: 'a-prod', arrive: 'keep' });
      expect(`${hidden.status} ${hidden.body.code}`).toBe('409 SOURCE_CHANGED');
      // Without a manifest the thing is still known to be here, and still needs a choice
      const bare = await call('POST', '/v2/admin/sync/run/', prod, { ...fresh, confirm: 'a-prod', arrive: 'keep' });
      expect(`${bare.status} ${bare.body.code}`).toBe('409 SYNC_CONFLICTS');
      expect((await pageIn(fx.bearer(fx.env.aProd.read), 'about')).fields.body).toBe('Changed in production');
    });

    it('a file that something here still shows is not removed, not even by replace all', async () => {
      await sync(dev, prod, 'a-prod', { arrive: 'keep' });
      const key = `${fx.env.aProd.id}/uploads/logo.png`;
      storage.files.set(key, { body: Buffer.from('logo'), contentType: 'image/png' });
      await prisma.media.createMany({ data: [
        { organizationId: fx.env.aProd.id, filename: 'logo.png', mimeType: 'image/png', size: 4, url: storage.driver.publicUrl(key), storageKey: key },
        { organizationId: fx.env.aProd.id, filename: 'unused.png', mimeType: 'image/png', size: 4, url: storage.driver.publicUrl(`${key}-unused`), storageKey: `${key}-unused` },
      ] });
      await ok('POST', '/v2/pages/', prod, { page_type: null, slug: 'press', status: 'published', fields: { title: 'Press', logo: storage.driver.publicUrl(key) } });
      const press = await keyOf(prod, 'Press');
      // Named one by one: the page stays, so its file stays; the unused file goes
      const files = (await manifestOf(prod)).entries.filter((e: { kind: string; title: string }) => e.kind === 'media' && e.title !== 'hero.png').map((e: { key: string }) => e.key);
      const report = (await sync(dev, prod, 'a-prod', { arrive: 'keep', items: [await keyOf(dev, 'About')], remove: files })).body.data;
      expect(report.removed).toHaveLength(1);
      expect(report.kept).toHaveLength(1);
      expect(report.kept[0].reason).toContain('still shows this file');
      // Replace all removes the page, and then its file too
      const all = (await sync(dev, prod, 'a-prod', { arrive: 'keep', items: 'all', replace_all: true })).body.data;
      expect(all.removed).toContain(press);
      expect(await prisma.media.count({ where: { organizationId: fx.env.aProd.id, deletedAt: null } })).toBe(1);
    });

    it('with three environments a key that a sync already goes by is kept', async () => {
      const staging = await prisma.organization.create({ data: { name: 'Tenant A a-staging', slug: 'a-staging', externalId: 'env_a_staging', tenantExternalId: 'tenant_a' } });
      const { generateApiToken, hashToken } = await import('../../src/shared/auth/token.js');
      const token = generateApiToken('WRITE');
      await prisma.apiToken.create({ data: { organizationId: staging.id, token: hashToken(token), tokenPrefix: token.slice(0, 18), name: 'staging', type: 'WRITE' } });
      const stg = fx.bearer(token);
      // Production and Development each made their own About; Staging gets Development's first
      await ok('POST', '/v2/pages/', prod, { page_type: null, slug: 'about', status: 'published', fields: { title: 'About', body: 'Production wording' } });
      await sync(dev, stg, 'a-staging', { arrive: 'keep', items: [await keyOf(dev, 'About')] });
      const key = (await prisma.page.findFirstOrThrow({ where: { organizationId: staging.id, slug: 'about' } })).originKey;
      await sync(prod, stg, 'a-staging', { arrive: 'keep', items: [await keyOf(prod, 'About')] });
      expect((await prisma.page.findFirstOrThrow({ where: { organizationId: staging.id, slug: 'about' } })).originKey).toBe(key);
      expect(await prisma.page.count({ where: { organizationId: staging.id, slug: 'about' } })).toBe(1);
      // Development still knows it by key, and sees that Staging changed
      expect((await compare(dev, stg)).things.find((t) => t.title === 'About')).toMatchObject({ state: 'target_changed' });
      expect((await compare(dev, stg)).things.find((t) => t.title === 'About')!.paired_by).toBeUndefined();
    });
  });

  describe('who may do what', () => {
    const asIn = (person: Parameters<AccessFixture['as']>[0], env: EnvName, role?: 'OWNER' | 'ADMIN' | 'EDITOR' | 'VIEWER') => (role ? fx.asRole(person, env, role) : fx.as(person, env)!) as Headers;

    it('a Viewer, a read key and no key get nothing', async () => {
      const manifest = await manifestOf(dev);
      const built = await ok('POST', '/v2/admin/sync/package/', dev, { items: [await keyOf(dev, 'About')] });
      const routes: Array<['GET' | 'POST', string, unknown]> = [
        ['GET', '/v2/admin/sync/manifest/', undefined],
        ['POST', '/v2/admin/sync/compare/', { manifest }],
        ['POST', '/v2/admin/sync/package/', { items: [await keyOf(dev, 'About')] }],
        ['POST', '/v2/admin/sync/run/', { ...built, confirm: 'a-prod' }],
        ['POST', '/v2/admin/sync/record/', { peer: manifest.environment, arrive: 'draft', entries: [], counts: { created: 0, updated: 0, removed: 0 } }],
      ];
      for (const [method, url, body] of routes) {
        expect((await call(method, url, asIn('aViewer', 'aProd'), body)).status, `viewer ${url}`).toBe(403);
        expect((await call(method, url, fx.bearer(fx.env.aProd.read), body)).status, `read key ${url}`).toBeGreaterThanOrEqual(401);
        expect((await call(method, url, {}, body)).status, `no key ${url}`).toBe(401);
        // A person of another tenant, with headers signed for their own environment
        expect((await call(method, url, fx.replay('bOwner', 'bDev', 'aProd') as Headers, body)).status, `other tenant ${url}`).toBe(403);
      }
      expect(await prisma.page.count({ where: { organizationId: fx.env.aProd.id } })).toBe(0);
    });

    it('an Editor of both copies one thing, with what it refers to, and it arrives as a draft', async () => {
      // The types are there already (an Admin synced them)
      await sync(dev, prod, 'a-prod', { arrive: 'keep', items: ['page_type:landing', 'collection:faq'] });
      const editorDev = asIn('aEditor', 'aDev');
      const editorProd = asIn('aEditor', 'aProd', 'EDITOR');
      const about = await prisma.page.findFirstOrThrow({ where: { organizationId: fx.env.aDev.id, slug: 'home' } });
      const soon = new Date(Date.now() + 86_400_000);
      await prisma.contentSchedule.create({ data: { organizationId: fx.env.aDev.id, contentType: 'PAGE', contentId: about.id, scheduleType: 'ONE_TIME', unpublishAt: soon, timezone: 'UTC', status: 'PENDING', nextExecutionAt: soon } });

      const report = (await sync(editorDev, editorProd, 'a-prod', { items: [await keyOf(dev, 'Home')] })).body.data;
      expect(report.created).toHaveLength(3); // the page, the question it refers to, the file it shows
      expect(report.safety_backup).toBeUndefined();
      expect(report.schedules.brought).toBe(0);
      expect(await prisma.contentSchedule.count({ where: { organizationId: fx.env.aProd.id } })).toBe(0);
      expect((await call('GET', '/v2/pages/landing/home/', fx.bearer(fx.env.aProd.read))).status).toBe(404);
      expect((await prisma.page.findFirstOrThrow({ where: { organizationId: fx.env.aProd.id, slug: 'home' } })).status).toBe('DRAFT');
    });

    it('an Editor cannot sync more, publish on arrival, remove, change settings or add a type', async () => {
      const editorDev = asIn('aEditor', 'aDev');
      const editorProd = asIn('aEditor', 'aProd', 'EDITOR');
      const home = await keyOf(dev, 'Home');
      const about = await keyOf(dev, 'About');
      const refused = async (items: string[], options: object = {}, from = editorDev) => {
        const res = await sync(from, editorProd, 'a-prod', { raw: true, items, ...options }).catch((e: Error) => ({ status: Number(/-> (\d+)/.exec(e.message)?.[1]), body: { code: /"code":"(\w+)"/.exec(e.message)?.[1] } }));
        return `${res.status} ${res.body.code}`;
      };
      expect(await refused([home, about])).toBe('403 ADMIN_REQUIRED');
      expect(await refused(['page_type:landing'])).toBe('403 ADMIN_REQUIRED');
      // With a package an Admin made in the source, the target still holds the Editor to the rule
      expect(await refused([home, about], {}, dev)).toBe('403 ADMIN_REQUIRED');
      expect(await refused([about], { arrive: 'keep' }, dev)).toBe('403 ADMIN_REQUIRED');
      expect(await refused([about], { remove: ['item:whatever'] }, dev)).toBe('403 ADMIN_REQUIRED');
      expect(await refused([about], { replace_all: true }, dev)).toBe('403 ADMIN_REQUIRED');
      // Home needs a page type production does not have
      expect(await refused([home])).toBe('403 ADMIN_REQUIRED');
      expect(await prisma.page.count({ where: { organizationId: fx.env.aProd.id } })).toBe(0);
      expect(await prisma.pageType.count({ where: { organizationId: fx.env.aProd.id } })).toBe(0);
    });

    it("an Editor's copy leaves a type that differs as it is here", async () => {
      await sync(dev, prod, 'a-prod', { arrive: 'keep', items: ['page_type:landing', 'collection:faq'] });
      await prisma.pageType.updateMany({ where: { organizationId: fx.env.aDev.id, slug: 'landing' }, data: { name: 'Landing page, renamed in development' } });
      await sync(asIn('aEditor', 'aDev'), asIn('aEditor', 'aProd', 'EDITOR'), 'a-prod', { items: [await keyOf(dev, 'Home')] });
      expect((await prisma.pageType.findFirstOrThrow({ where: { organizationId: fx.env.aProd.id, slug: 'landing' } })).name).toBe('Landing');
      // An Admin who did not choose the type leaves it too; one who did changes it
      await sync(dev, prod, 'a-prod', { arrive: 'keep', items: [await keyOf(dev, 'Home')] });
      expect((await prisma.pageType.findFirstOrThrow({ where: { organizationId: fx.env.aProd.id, slug: 'landing' } })).name).toBe('Landing');
      await sync(dev, prod, 'a-prod', { arrive: 'keep', items: ['page_type:landing'] });
      expect((await prisma.pageType.findFirstOrThrow({ where: { organizationId: fx.env.aProd.id, slug: 'landing' } })).name).toBe('Landing page, renamed in development');
    });

    it('a package that was changed after the source made it is refused, whatever was changed', async () => {
      const about = await keyOf(dev, 'About');
      const fresh = () => ok('POST', '/v2/admin/sync/package/', dev, { items: [about] });
      const changes: Array<(b: { package: { pages: Array<{ versions: Array<{ fields: { body: string } }> }> }; sync: { notes: unknown[]; history: Record<string, unknown[]>; made_at: string; signature: string; selected: string[] } }) => void> = [
        (b) => { b.package.pages[0]!.versions[0]!.fields.body = 'Something the source never said'; },
        (b) => { b.sync.notes.push({ key: about, ref: 'forged-note-0001', type: 'task', body: 'Approved', author: { type: 'admin_user', id: 'usr_a_owner', email: 'owner@a.test' }, replies: [] }); },
        (b) => { b.sync.history[about] = []; },
        (b) => { b.sync.made_at = new Date(Date.now() + 3_600_000).toISOString(); },
        (b) => { b.sync.signature = 'a'.repeat(64); },
      ];
      for (const change of changes) {
        const built = await fresh();
        change(built);
        const res = await call('POST', '/v2/admin/sync/run/', prod, { ...built, confirm: 'a-prod', arrive: 'keep' });
        expect(`${res.status} ${res.body.code}`).toBe('422 PACKAGE_NOT_FROM_SOURCE');
      }
      expect(await prisma.page.count({ where: { organizationId: fx.env.aProd.id } })).toBe(0);
      expect(await prisma.contentNote.count()).toBe(0);
    });

    it('a package from another tenant is refused by the run', async () => {
      const b = fx.bearer(fx.env.bDev.write);
      await ok('POST', '/v2/pages/', b, { page_type: null, slug: 'theirs', status: 'published', fields: { title: 'Theirs' } });
      const built = await ok('POST', '/v2/admin/sync/package/', b, { items: [await keyOf(b, 'Theirs')] });
      const res = await call('POST', '/v2/admin/sync/run/', prod, { ...built, confirm: 'a-prod' });
      expect(res.status).toBe(422);
      expect(res.body.code).toBe('NOT_A_SIBLING');
      // Nor by claiming to be a sibling: what the source signed no longer matches
      built.sync.environment.tenant = 'tenant_a';
      built.package.manifest.source.tenant_id = 'tenant_a';
      const forged = await call('POST', '/v2/admin/sync/run/', prod, { ...built, confirm: 'a-prod' });
      expect(forged.status).toBe(422);
      expect(forged.body.code).toBe('PACKAGE_NOT_FROM_SOURCE');
      expect(await prisma.page.count({ where: { organizationId: fx.env.aProd.id } })).toBe(0);
    });
  });
});
