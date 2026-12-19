/**
 * Spec 070 against a real database: which items get a share card, redraws, removal, the read path, the routes
 * with the shared authorization matrix, triggers, and the queue batching a storm of requests.
 */
import { describe, it, expect, beforeAll, afterAll, beforeEach, afterEach, onTestFinished, vi } from 'vitest';
import type { FastifyInstance } from 'fastify';
import sharp from 'sharp';
import { buildApp } from '../../src/app.js';
import { prisma } from '../../src/shared/database/client.js';
import { resetStorageDriver } from '../../src/shared/storage/index.js';
import { resetEnvCache } from '../../src/config/env.js';
import { AuditWriter, prismaAuditSink, setAuditWriter, getAuditWriter } from '../../src/shared/audit/writer.js';
import { createAccessFixture, memoryStorage, PEOPLE, type AccessFixture, type PersonName } from './fixtures.js';
import { fetchLogo, OrganizationMismatchError, reconcileShareCards } from '../../src/modules/share-cards/reconcile.js';
import { requestShareCards, runShareCardsJob, shareCardsIdle, shareCardsMode } from '../../src/modules/share-cards/request.js';
import { addShareCardsJob, closeShareCardsQueue, getShareCardsQueue, shareCardsJob } from '../../src/jobs/share-cards/share-cards.queue.js';
import { processShareCards } from '../../src/jobs/share-cards/share-cards.worker.js';
import { drawCard } from '../../src/modules/share-cards/draw.js';
import { exportPackage } from '../../src/modules/transfer/export.service.js';
import { routeDoc } from '../../src/shared/http/route-docs.js';
import { problems } from './conforms.js';

const site = {
  name: 'Ember & Oak',
  base_url: 'https://emberandoak.example',
  default_og_image: 'https://cdn.example/default.jpg',
  theme: { fonts: { heading: 'fraunces' }, colors: { primary: '#b4532a' } },
};

describe('share cards (database)', () => {
  let app: FastifyInstance;
  let fx: AccessFixture;
  let org: string;
  let store: ReturnType<typeof memoryStorage>;
  let typeId: string;
  let puts: string[];

  const setSite = (organizationId: string, value: Record<string, unknown>, locales = ['en']) =>
    prisma.organization.update({ where: { id: organizationId }, data: { settings: { locales, default_locale: 'en', site: value } } });

  /** A published page with one version per locale. */
  async function page(slug: string, title: string, over: { seo?: Record<string, unknown>; status?: 'DRAFT' | 'PUBLISHED'; locales?: Record<string, string>; organizationId?: string; fields?: Record<string, unknown> } = {}) {
    const organizationId = over.organizationId ?? org;
    const pageTypeId =
      organizationId === org
        ? typeId
        : (await prisma.pageType.create({ data: { organizationId, name: 'Guide', slug: `guide-${slug}`, schema: { fields: [], seo: { url_pattern: '/guides/{slug}' } } } })).id;
    const status = over.status ?? 'PUBLISHED';
    const versions = Object.entries(over.locales ?? { en: title }).map(([locale, t]) => ({
      locale, versionNumber: 1, status, isDraft: status === 'DRAFT', title: t, fields: { title: t, ...(over.fields ?? {}) }, seo: over.seo ?? {},
    }));
    return prisma.page.create({ data: { organizationId, slug, status, publishedAt: status === 'PUBLISHED' ? new Date('2026-01-01') : null, pageTypeId, versions: { create: versions } } });
  }
  const author = async () => (await prisma.author.create({ data: { organizationId: org, slug: `a${Math.random().toString(36).slice(2, 8)}`, firstName: 'Ada', lastName: 'Example', email: `ada${Math.random().toString(36).slice(2, 8)}@example.test` } })).id;
  const retitle = (pageId: string, title: string) => prisma.pageVersion.updateMany({ where: { pageId }, data: { title, fields: { title } } });
  const cards = (organizationId = org) => prisma.shareCard.findMany({ where: { organizationId }, orderBy: [{ resourceId: 'asc' }, { locale: 'asc' }] });
  const run = (options: Parameters<typeof reconcileShareCards>[1] = {}, organizationId = org) => reconcileShareCards(organizationId, { storage: store.driver, ...options });

  beforeAll(async () => {
    app = await buildApp({ logger: false });
    await app.ready();
  });
  afterAll(async () => app.close());

  beforeEach(async () => {
    fx = await createAccessFixture();
    org = fx.env.aDev.id;
    store = memoryStorage('https://media.test');
    puts = [];
    const put = store.driver.put;
    store.driver.put = async (key: string, body: Buffer, contentType: string) => {
      puts.push(key);
      await put(key, body, contentType);
    };
    resetStorageDriver(store.driver);
    await setSite(org, site);
    typeId = (await prisma.pageType.create({ data: { organizationId: org, name: 'Guide', slug: 'guide', schema: { fields: [], seo: { url_pattern: '/guides/{slug}' } } } })).id;
  });
  afterEach(async () => {
    await shareCardsIdle();
    resetStorageDriver(undefined);
    delete process.env.SHARE_CARDS;
  });

  describe('which items get a card', () => {
    it('draws a 1200x630 PNG for a published page with no image of its own', async () => {
      const p = await page('cold-brew', 'Cold brew at home', { seo: { description: 'Steep it for twelve hours.' } });
      expect(await run()).toEqual({ drawn: 1, skipped: 0, unchanged: 0, removed: 0, more: false });
      const [card] = await cards();
      expect(card).toMatchObject({ kind: 'page', resourceId: p.id, locale: 'en', status: 'ready', reason: null });
      expect(card!.inputHash).toMatch(/^[0-9a-f]{64}$/);
      expect(card!.storageKey).toBe(`${org}/share-cards/${card!.inputHash.slice(0, 32)}.png`);
      expect(card!.url).toBe(`https://media.test/${card!.storageKey}`);
      const file = store.files.get(card!.storageKey!)!;
      expect(file.contentType).toBe('image/png');
      expect(await sharp(file.body).metadata()).toMatchObject({ format: 'png', width: 1200, height: 630 });
    });

    it('draws for posts and for collection items that have a page', async () => {
      const post = await prisma.post.create({
        data: { organizationId: org, authorId: await author(), slug: 'roasting', status: 'PUBLISHED', publishedAt: new Date('2026-02-01'),
          versions: { create: [{ locale: 'en', versionNumber: 1, status: 'PUBLISHED', isDraft: false, title: 'Roasting notes', body: '<p>Light roast.</p>', summary: 'Light roast.' }] } },
      });
      const menu = await prisma.collection.create({ data: { organizationId: org, key: 'menu', name: 'Menu', schema: { fields: [], seo: { url_pattern: '/menu/{fields.slug}' } } } });
      const plain = await prisma.collection.create({ data: { organizationId: org, key: 'faq', name: 'FAQ', schema: { fields: [] } } });
      const item = (collectionId: string, numericId: number, fields: Record<string, unknown>) =>
        prisma.collectionItem.create({ data: { organizationId: org, collectionId, numericId, status: 'PUBLISHED', publishedAt: new Date('2026-02-01'), versions: { create: [{ locale: 'en', versionNumber: 1, status: 'PUBLISHED', isDraft: false, fields }] } } });
      const withPage = await item(menu.id, 1, { name: 'Flat white', slug: 'flat-white' });
      await item(plain.id, 2, { question: 'Do you deliver?' });
      await run();
      const rows = await cards();
      expect(rows.map((r) => `${r.kind}:${r.resourceId}:${r.status}`).sort()).toEqual([`collection_item:${withPage.id}:ready`, `post:${post.id}:ready`].sort());
    });

    it.each([
      ['a draft', () => page('draft', 'Draft', { status: 'DRAFT' })],
      ['a noindex item', () => page('hidden', 'Hidden', { seo: { noindex: true } })],
      ['an item with its own share image', () => page('own', 'Own', { seo: { og_image: 'https://cdn.example/own.jpg' } })],
      ['a deleted item', async () => prisma.page.update({ where: { id: (await page('gone', 'Gone')).id }, data: { deletedAt: new Date() } })],
    ])('draws nothing for %s', async (_name, make) => {
      await make();
      expect(await run()).toMatchObject({ drawn: 0, skipped: 0 });
      expect(await cards()).toEqual([]);
      expect(store.files.size).toBe(0);
    });

    it('draws nothing for an item whose type names an image field that is filled, or a post with a featured image', async () => {
      const product = await prisma.pageType.create({ data: { organizationId: org, name: 'Product', slug: 'product', schema: { fields: [], seo: { url_pattern: '/p/{slug}', image_field: 'fields.photo' } } } });
      await prisma.page.create({ data: { organizationId: org, slug: 'grinder', status: 'PUBLISHED', publishedAt: new Date(), pageTypeId: product.id,
        versions: { create: [{ locale: 'en', versionNumber: 1, status: 'PUBLISHED', isDraft: false, title: 'Grinder', fields: { title: 'Grinder', photo: 'https://cdn.example/grinder.jpg' } }] } } });
      await prisma.post.create({ data: { organizationId: org, authorId: await author(), slug: 'pictured', status: 'PUBLISHED', publishedAt: new Date(),
        versions: { create: [{ locale: 'en', versionNumber: 1, status: 'PUBLISHED', isDraft: false, title: 'Pictured', body: '', featuredImage: 'https://cdn.example/f.jpg' }] } } });
      await run();
      expect(await cards()).toEqual([]);
    });

    it('draws nothing while the whole site is noindex', async () => {
      await page('a', 'A');
      await setSite(org, { ...site, noindex: true });
      await run();
      expect(await cards()).toEqual([]);
    });

    it('keeps a skipped row, and no file, for a script the fonts do not cover', async () => {
      const p = await page('tokyo', '東京ガイド');
      expect(await run()).toMatchObject({ drawn: 0, skipped: 1 });
      expect(await cards()).toMatchObject([{ resourceId: p.id, status: 'skipped', reason: 'unsupported_characters', url: null, storageKey: null }]);
      expect(store.files.size).toBe(0);
      expect(await run()).toMatchObject({ skipped: 0, unchanged: 1 });
      await retitle(p.id, 'Tokyo guide');
      expect(await run()).toMatchObject({ drawn: 1 });
      expect(await cards()).toMatchObject([{ status: 'ready', reason: null }]);
      // And back: the drawn file goes
      await retitle(p.id, '東京');
      await run();
      expect(await cards()).toMatchObject([{ status: 'skipped', url: null }]);
      expect(store.files.size).toBe(0);
    });

    it('draws one card per locale, right-to-left included', async () => {
      await setSite(org, site, ['en', 'fr', 'ar']);
      const p = await page('welcome', 'Welcome', { locales: { en: 'Welcome', fr: 'Bienvenue à tous', ar: 'مرحبا بكم في موقعنا' } });
      expect(await run()).toMatchObject({ drawn: 3 });
      const rows = await cards();
      expect(rows.map((r) => r.locale)).toEqual(['ar', 'en', 'fr']);
      expect(new Set(rows.map((r) => r.url)).size).toBe(3);
      expect(rows.every((r) => r.resourceId === p.id && r.status === 'ready')).toBe(true);
    });

    it('draws a share title with its variables filled (spec 072)', async () => {
      const seen: string[] = [];
      // As the API stores it after a save: with the note that the share title holds variables
      await page('a', 'Plain title', { seo: { og_title: 'Try {item.title} at {site.name} {item.missing}', variables: ['og_title'] } });
      // And a share title from before there were variables, which is drawn as it was written
      await page('b', 'Other', { seo: { og_title: 'How to use {title}' } });
      await run({ draw: async (inputs, logo) => { seen.push(inputs.title); return drawCard(inputs, logo); } });
      expect(seen.sort()).toEqual(['How to use {title}', 'Try Plain title at Ember & Oak']);
    });

    it('uses the share title over the title, and leaves the site title template out', async () => {
      const seen: string[] = [];
      await page('a', 'Plain title', { seo: { og_title: 'Share title', title: 'SEO title | Ember & Oak' } });
      await run({ draw: async (inputs, logo) => { seen.push(inputs.title); return drawCard(inputs, logo); } });
      expect(seen).toEqual(['Share title']);
    });
  });

  describe('redraws', () => {
    it('is idempotent: a second run draws and stores nothing', async () => {
      await page('a', 'A');
      await page('b', 'B');
      expect(await run()).toMatchObject({ drawn: 2 });
      const before = await cards();
      puts = [];
      expect(await run()).toEqual({ drawn: 0, skipped: 0, unchanged: 2, removed: 0, more: false });
      expect(puts).toEqual([]);
      expect(await cards()).toEqual(before);
    });

    it('redraws when the title changes, and removes the old file afterwards', async () => {
      const p = await page('a', 'First title');
      await run();
      const [first] = await cards();
      await retitle(p.id, 'Second title');
      expect(await run()).toMatchObject({ drawn: 1, unchanged: 0 });
      const [second] = await cards();
      expect(second!.id).toBe(first!.id);
      expect(second!.url).not.toBe(first!.url);
      expect([...store.files.keys()]).toEqual([second!.storageKey]);
    });

    it.each([
      ['the site name', { name: 'Oak & Ember' }],
      ['the base URL', { base_url: 'https://oak.example' }],
      ['the logo', { organization: { logo: 'https://cdn.example/logo.png' } }],
      ['a theme colour', { theme: { ...site.theme, colors: { primary: '#000000' } } }],
      ['a theme font', { theme: { ...site.theme, fonts: { heading: 'anton' } } }],
    ])('redraws every card when %s changes', async (_name, change) => {
      await page('a', 'A');
      await page('b', 'B');
      await run({ fetchLogo: async () => null });
      const before = (await cards()).map((c) => c.url);
      await setSite(org, { ...site, ...change });
      expect(await run({ fetchLogo: async () => null })).toMatchObject({ drawn: 2, unchanged: 0 });
      const after = (await cards()).map((c) => c.url);
      expect(after.some((u) => before.includes(u))).toBe(false);
      expect(store.files.size).toBe(2);
    });

    it('does not redraw for settings the card does not show', async () => {
      await page('a', 'A');
      await run();
      await setSite(org, { ...site, twitter_site: '@ember', default_og_image: 'https://cdn.example/other.jpg', theme: { ...site.theme, radius: 'round' } });
      expect(await run()).toMatchObject({ drawn: 0, unchanged: 1 });
    });

    it.each([
      ['is unpublished', (id: string) => prisma.page.update({ where: { id }, data: { status: 'DRAFT' } })],
      ['is deleted', (id: string) => prisma.page.update({ where: { id }, data: { deletedAt: new Date() } })],
      ['is removed for good', (id: string) => prisma.page.delete({ where: { id } })],
      ['becomes noindex', (id: string) => prisma.pageVersion.updateMany({ where: { pageId: id }, data: { seo: { noindex: true } } })],
      ['gets an image of its own', (id: string) => prisma.pageVersion.updateMany({ where: { pageId: id }, data: { seo: { og_image: 'https://cdn.example/x.jpg' } } })],
    ])('removes the card and its file when the item %s', async (_name, change) => {
      const p = await page('a', 'A');
      const keep = await page('b', 'B');
      await run();
      expect(store.files.size).toBe(2);
      await change(p.id);
      expect(await run()).toMatchObject({ removed: 1, unchanged: 1 });
      expect(await cards()).toMatchObject([{ resourceId: keep.id }]);
      expect(store.files.size).toBe(1);
    });

    it('force redraws a card whose inputs did not change, under a new name, and removes the old file', async () => {
      await page('a', 'A');
      await run();
      const [before] = await cards();
      puts = [];
      expect(await run({ force: true })).toMatchObject({ drawn: 1, unchanged: 0 });
      const [after] = await cards();
      // Same inputs, same hash; a new file name, so no cache serves the picture it replaces
      expect(after!.inputHash).toBe(before!.inputHash);
      expect(after!.storageKey).toMatch(new RegExp(`^${org}/share-cards/${before!.inputHash.slice(0, 32)}-[a-z0-9]+\\.png$`));
      expect(after!.url).not.toBe(before!.url);
      expect(puts).toEqual([after!.storageKey]);
      expect([...store.files.keys()]).toEqual([after!.storageKey]);
      // A plain run afterwards leaves it alone
      expect(await run()).toMatchObject({ drawn: 0, unchanged: 1 });
    });

    it('a forced run redraws every card, however many: its limit does not apply', async () => {
      for (const s of ['a', 'b', 'c', 'd', 'e']) await page(s, `Page ${s}`);
      await run();
      const before = (await cards()).map((c) => c.url);
      const result = await run({ force: true, maxDrawn: 2 });
      expect(result).toMatchObject({ drawn: 5, more: false });
      const after = (await cards()).map((c) => c.url);
      expect(after.some((u) => before.includes(u))).toBe(false);
      expect(store.files.size).toBe(5);
    });

    it('one card that cannot be drawn does not stop the others, and is not tried again until it changes', async () => {
      const error = vi.spyOn(console, 'error').mockImplementation(() => {});
      onTestFinished(() => error.mockRestore());
      const bad = await page('a', 'Cannot be drawn');
      await page('b', 'Fine');
      await page('c', 'Also fine');
      let attempts = 0;
      const draw: typeof drawCard = async (inputs, logo) => {
        if (inputs.title === 'Cannot be drawn') {
          attempts++;
          throw new Error('text: no text to render');
        }
        return drawCard(inputs, logo);
      };
      expect(await run({ draw })).toEqual({ drawn: 2, skipped: 1, unchanged: 0, removed: 0, more: false });
      expect((await cards()).find((c) => c.resourceId === bad.id)).toMatchObject({ status: 'skipped', reason: 'draw_failed', url: null });
      expect(await run({ draw })).toMatchObject({ drawn: 0, skipped: 0, unchanged: 3 });
      expect(attempts).toBe(1);
      // A forced redraw tries again; so does a change
      await run({ draw, force: true });
      expect(attempts).toBe(2);
      await retitle(bad.id, 'Can be drawn now');
      expect(await run({ draw })).toMatchObject({ drawn: 1 });
      expect((await cards()).find((c) => c.resourceId === bad.id)).toMatchObject({ status: 'ready', reason: null });
    });

    it('a title with nothing to see does not fail the run: the site name is drawn, or the row says there is no text', async () => {
      const titles: string[] = [];
      const draw: typeof drawCard = async (inputs, logo) => {
        titles.push(inputs.title);
        return drawCard(inputs, logo);
      };
      const p = await page('a', '\u200b', { seo: { og_title: '\u200b' } });
      await page('b', 'Fine');
      expect(await run({ draw })).toMatchObject({ drawn: 2, skipped: 0 });
      expect(titles.sort()).toEqual(['', 'Fine']);
      // Without a site name there is nothing to write on that card
      await setSite(org, { base_url: site.base_url });
      expect(await run()).toMatchObject({ drawn: 1, skipped: 1 });
      expect((await cards()).find((c) => c.resourceId === p.id)).toMatchObject({ status: 'skipped', reason: 'no_text', url: null });
      expect(store.files.size).toBe(1);
    });

    it('never deletes a file that a row still points at', async () => {
      const p = await page('a', 'First');
      await run();
      const [first] = await cards();
      // Another row on the same file (as a second worker's run could leave for a moment)
      await prisma.shareCard.create({ data: { organizationId: org, kind: 'page', resourceId: p.id, locale: 'xx', status: 'ready', inputHash: first!.inputHash, url: first!.url, storageKey: first!.storageKey } });
      await retitle(p.id, 'Second');
      const result = await run();
      // The 'xx' row is not wanted and goes; by then nothing points at the first file, and it goes too
      expect(result).toMatchObject({ drawn: 1, removed: 1 });
      const rows = await cards();
      expect(rows).toHaveLength(1);
      expect([...store.files.keys()]).toEqual([rows[0]!.storageKey]);
      // And while a row does point at it, it stays: the same again, but the other row belongs to a wanted locale
      await setSite(org, site, ['en', 'fr']);
      const q = await page('b', 'Shared', { locales: { en: 'Shared', fr: 'Partagé' } });
      await run();
      const en = (await cards()).find((c) => c.resourceId === q.id && c.locale === 'en')!;
      await prisma.shareCard.updateMany({ where: { resourceId: q.id, locale: 'fr' }, data: { storageKey: en.storageKey, inputHash: 'stale' } });
      await prisma.pageVersion.updateMany({ where: { pageId: q.id, locale: 'en' }, data: { title: 'Changed', fields: { title: 'Changed' } } });
      // en is redrawn first and wants to delete its old file, which the fr row still names at that moment
      const deleted: string[] = [];
      const del = store.driver.delete;
      store.driver.delete = async (key: string) => {
        deleted.push(key);
        await del(key);
      };
      await run();
      const after = await cards();
      expect(after.filter((c) => c.resourceId === q.id).every((c) => store.files.has(c.storageKey!))).toBe(true);
    });

    it('stops at its limit, says there is more, and the next run finishes', async () => {
      for (const s of ['a', 'b', 'c', 'd', 'e']) await page(s, `Page ${s}`);
      expect(await run({ maxDrawn: 2 })).toMatchObject({ drawn: 2, more: true });
      expect(await run({ maxDrawn: 2 })).toMatchObject({ drawn: 2, unchanged: 2, more: true });
      expect(await run({ maxDrawn: 2 })).toMatchObject({ drawn: 1, unchanged: 4, more: false });
      expect(await cards()).toHaveLength(5);
    });

    it('makes the storage ready before the first card: on a fresh install nothing was uploaded yet', async () => {
      const order: string[] = [];
      const put = store.driver.put;
      store.driver.ensureReady = async () => {
        order.push('ready');
      };
      store.driver.put = async (key: string, body: Buffer, contentType: string) => {
        order.push('put');
        await put(key, body, contentType);
      };
      await page('a', 'A');
      await page('b', 'B');
      await run();
      expect(order).toEqual(['ready', 'put', 'put']);
      // A storage that cannot be made ready fails the run, and no row is written
      const other = memoryStorage('https://media.test');
      other.driver.ensureReady = async () => {
        throw new Error('no container');
      };
      await page('c', 'C');
      await expect(reconcileShareCards(org, { storage: other.driver })).rejects.toThrow('no container');
      expect(await cards()).toHaveLength(2);
    });

    it('draws nothing, and does not fail, where no media storage is configured', async () => {
      const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
      onTestFinished(() => warn.mockRestore());
      await page('a', 'A');
      await page('tokyo', '東京');
      expect(await reconcileShareCards(org, { storage: null })).toEqual({ drawn: 0, skipped: 1, unchanged: 0, removed: 0, more: false });
      expect(await cards()).toMatchObject([{ status: 'skipped' }]);
      // Rows left from when there was storage are still removed when their item goes
      const p = await page('b', 'B');
      await run();
      await prisma.page.delete({ where: { id: p.id } });
      expect(await reconcileShareCards(org, { storage: null })).toMatchObject({ removed: 1 });
    });

    it('writes no row when the file cannot be stored', async () => {
      await page('a', 'A');
      store.driver.put = async () => {
        throw new Error('storage is down');
      };
      await expect(run()).rejects.toThrow('storage is down');
      expect(await cards()).toEqual([]);
    });

    it('keeps the card when the old file cannot be deleted', async () => {
      const p = await page('a', 'A');
      await run();
      await retitle(p.id, 'B');
      const error = vi.spyOn(console, 'error').mockImplementation(() => {});
      onTestFinished(() => error.mockRestore());
      store.driver.delete = async () => {
        throw new Error('no delete today');
      };
      expect(await run()).toMatchObject({ drawn: 1 });
      expect(await cards()).toMatchObject([{ status: 'ready' }]);
      expect(error).toHaveBeenCalled();
    });

    it('two runs at once leave one row per item and locale', async () => {
      for (const s of ['a', 'b', 'c']) await page(s, `Page ${s}`);
      const results = await Promise.all([run(), run()]);
      expect(results.every((r) => r.more === false)).toBe(true);
      const rows = await cards();
      expect(rows).toHaveLength(3);
      expect(store.files.size).toBe(3);
      expect(rows.every((r) => store.files.has(r.storageKey!))).toBe(true);
    });

    it('acts on one item only when given one', async () => {
      const a = await page('a', 'A');
      await page('b', 'B');
      expect(await run({ item: { kind: 'page', id: a.id } })).toMatchObject({ drawn: 1 });
      expect(await cards()).toMatchObject([{ resourceId: a.id }]);
      // An item that no longer exists just loses its cards
      await prisma.page.delete({ where: { id: a.id } });
      expect(await run({ item: { kind: 'page', id: a.id } })).toMatchObject({ removed: 1 });
      expect(await cards()).toEqual([]);
    });

    it('records one audit event with counts when something changed, none when nothing did', async () => {
      setAuditWriter(new AuditWriter({ sink: prismaAuditSink, flushIntervalMs: 60_000 }));
      onTestFinished(() => setAuditWriter(null));
      await page('a', 'A secret-looking title');
      await run();
      await run();
      await getAuditWriter().flush();
      const events = await prisma.auditEvent.findMany({ where: { organizationId: org, action: 'seo.share_cards.reconciled' } });
      expect(events).toHaveLength(1);
      expect(events[0]).toMatchObject({ actorType: 'system', outcome: 'success' });
      expect(events[0]!.metadata).toMatchObject({ drawn: 1, removed: 0, skipped: 0 });
      expect(JSON.stringify(events[0])).not.toContain('secret-looking');
    });
  });

  describe('the logo', () => {
    it('reads a logo in the media library from storage, and draws without one that cannot be had', async () => {
      const logo = await sharp({ create: { width: 200, height: 80, channels: 4, background: '#00aa00' } }).png().toBuffer();
      await store.driver.put(`${org}/logo.png`, logo, 'image/png');
      await prisma.media.create({ data: { organizationId: org, filename: 'logo.png', mimeType: 'image/png', size: logo.length, url: 'https://media.test/logo.png', storageKey: `${org}/logo.png` } });
      expect((await fetchLogo(org, 'https://media.test/logo.png', store.driver))!.equals(logo)).toBe(true);
      // Another organization's media row is not this one's logo: it goes through the guarded fetch, which fails here
      const fetchSpy = vi.spyOn(globalThis, 'fetch').mockRejectedValue(new Error('offline'));
      onTestFinished(() => fetchSpy.mockRestore());
      expect(await fetchLogo(fx.env.bDev.id, 'https://media.test/logo.png', store.driver)).toBeNull();
      expect(await fetchLogo(org, 'not a url', store.driver)).toBeNull();
      expect(await fetchLogo(org, 'file:///etc/passwd', store.driver)).toBeNull();

      await setSite(org, { ...site, organization: { logo: 'https://media.test/logo.png' } });
      await page('a', 'A');
      const layouts: boolean[] = [];
      await run({ draw: async (inputs, bytes) => { const card = await drawCard(inputs, bytes); layouts.push(card.layout.logo); return card; } });
      expect(layouts).toEqual([true]);
    });

    it('refuses a media file over the size limit and fetches the logo once per run', async () => {
      await prisma.media.create({ data: { organizationId: org, filename: 'big.png', mimeType: 'image/png', size: 3 * 1024 * 1024, url: 'https://media.test/big.png', storageKey: `${org}/big.png` } });
      expect(await fetchLogo(org, 'https://media.test/big.png', store.driver)).toBeNull();
      await setSite(org, { ...site, organization: { logo: 'https://cdn.example/logo.png' } });
      for (const s of ['a', 'b', 'c']) await page(s, `Page ${s}`);
      let fetched = 0;
      await run({ fetchLogo: async () => { fetched++; return null; } });
      expect(fetched).toBe(1);
      expect(await cards()).toHaveLength(3);
    });
  });

  describe('another organization', () => {
    it('refuses a job whose item belongs to another organization, and draws nothing', async () => {
      const theirs = await page('theirs', 'Theirs', { organizationId: fx.env.bDev.id });
      await setSite(fx.env.bDev.id, site);
      await expect(run({ item: { kind: 'page', id: theirs.id } })).rejects.toBeInstanceOf(OrganizationMismatchError);
      expect(await cards()).toEqual([]);
      expect(await cards(fx.env.bDev.id)).toEqual([]);
      expect(store.files.size).toBe(0);
    });

    it('the worker fails such a job for good and records the refusal', async () => {
      setAuditWriter(new AuditWriter({ sink: prismaAuditSink, flushIntervalMs: 60_000 }));
      onTestFinished(() => setAuditWriter(null));
      const theirs = await page('theirs', 'Theirs', { organizationId: fx.env.bDev.id });
      await expect(processShareCards({ data: { organizationId: org, item: { kind: 'page', id: theirs.id } } })).rejects.toMatchObject({ name: 'UnrecoverableError' });
      await getAuditWriter().flush();
      const events = await prisma.auditEvent.findMany({ where: { organizationId: org, action: 'seo.share_cards.refused' } });
      expect(events).toMatchObject([{ outcome: 'denied', resourceId: theirs.id }]);
    });

    it('a whole-organization run never touches another organization', async () => {
      await page('mine', 'Mine');
      await setSite(fx.env.bDev.id, site);
      await page('theirs', 'Theirs', { organizationId: fx.env.bDev.id });
      await run({}, fx.env.bDev.id);
      const theirs = await cards(fx.env.bDev.id);
      await run();
      expect(await cards(fx.env.bDev.id)).toEqual(theirs);
      expect((await cards()).every((c) => c.storageKey!.startsWith(`${org}/`))).toBe(true);
      expect(theirs.every((c) => c.storageKey!.startsWith(`${fx.env.bDev.id}/`))).toBe(true);
    });

    it('a job for an organization that is gone does nothing; deleting an organization deletes its rows', async () => {
      await page('a', 'A');
      await run();
      await prisma.organization.delete({ where: { id: org } });
      expect(await prisma.shareCard.count({ where: { organizationId: org } })).toBe(0);
      expect(await runShareCardsJob({ organizationId: org })).toEqual({ drawn: 0, skipped: 0, unchanged: 0, removed: 0, more: false });
    });
  });

  describe('reads', () => {
    const read = (path: string, key = fx.env.aDev.read, query = '') => app.inject({ method: 'GET', url: `${path}?auth_token=${key}${query}` });
    const og = async (path: string, query = '') => (await read(path, fx.env.aDev.read, query)).json().data;

    it('serves the card only once it is drawn, before the default image and after the item\'s own', async () => {
      const p = await page('cold-brew', 'Cold brew');
      await page('own', 'Own', { seo: { og_image: 'https://cdn.example/own.jpg' } });
      expect((await og('/v2/pages/guide/cold-brew/')).seo.open_graph.image).toBe(site.default_og_image);
      await run();
      const [card] = await cards();
      const seo = (await og('/v2/pages/guide/cold-brew/')).seo;
      expect(seo.open_graph).toMatchObject({ image: card!.url, image_alt: 'Cold brew' });
      expect(seo.twitter).toMatchObject({ image: card!.url, card: 'summary_large_image' });
      expect(seo.meta_tags).toContainEqual({ property: 'og:image', content: card!.url });
      expect((await og('/v2/pages/guide/own/')).seo.open_graph.image).toBe('https://cdn.example/own.jpg');
      // In a list too
      const list = (await read('/v2/pages/guide/')).json().data as Array<{ slug: string; seo: { open_graph: { image: string } } }>;
      expect(list.find((x) => x.slug === 'cold-brew')!.seo.open_graph.image).toBe(card!.url);
      expect(p.id).toBe(card!.resourceId);
    });

    it('a read draws nothing and stores nothing', async () => {
      await page('cold-brew', 'Cold brew');
      await read('/v2/pages/guide/cold-brew/');
      await read('/v2/pages/guide/');
      expect(await cards()).toEqual([]);
      expect(puts).toEqual([]);
    });

    it('never serves a card for an item that has become noindex, even before the row is removed', async () => {
      const p = await page('cold-brew', 'Cold brew');
      await run();
      await prisma.pageVersion.updateMany({ where: { pageId: p.id }, data: { seo: { noindex: true } } });
      expect(await cards()).toHaveLength(1);
      expect((await og('/v2/pages/guide/cold-brew/')).seo.open_graph.image).toBe(site.default_og_image);
    });

    it('serves the card of the locale asked for', async () => {
      await setSite(org, site, ['en', 'fr']);
      await page('welcome', 'Welcome', { locales: { en: 'Welcome', fr: 'Bienvenue' } });
      await run();
      const rows = await cards();
      const en = (await og('/v2/pages/guide/welcome/')).seo.open_graph.image;
      const fr = (await og('/v2/pages/guide/welcome/', '&locale=fr')).seo.open_graph.image;
      expect(en).toBe(rows.find((r) => r.locale === 'en')!.url);
      expect(fr).toBe(rows.find((r) => r.locale === 'fr')!.url);
    });

    it('serves post and collection item cards, and none in a preview', async () => {
      await prisma.post.create({ data: { organizationId: org, authorId: await author(), slug: 'roasting', status: 'PUBLISHED', publishedAt: new Date('2026-02-01'),
        versions: { create: [{ locale: 'en', versionNumber: 1, status: 'PUBLISHED', isDraft: false, title: 'Roasting notes', body: '<p>Light.</p>' }] } } });
      const menu = await prisma.collection.create({ data: { organizationId: org, key: 'menu', name: 'Menu', schema: { fields: [], seo: { url_pattern: '/menu/{fields.slug}' } } } });
      await prisma.collectionItem.create({ data: { organizationId: org, collectionId: menu.id, numericId: 1, status: 'PUBLISHED', publishedAt: new Date(), versions: { create: [{ locale: 'en', versionNumber: 1, status: 'PUBLISHED', isDraft: false, fields: { name: 'Flat white', slug: 'flat-white' } }] } } });
      await run();
      const rows = await cards();
      expect((await og('/v2/posts/roasting/')).seo.open_graph.image).toBe(rows.find((r) => r.kind === 'post')!.url);
      const posts = (await read('/v2/posts/')).json().data as Array<{ seo: { open_graph: { image: string } } }>;
      expect(posts[0]!.seo.open_graph.image).toBe(rows.find((r) => r.kind === 'post')!.url);
      const items = (await read('/v2/content/menu/')).json();
      expect(JSON.stringify(items)).toContain(rows.find((r) => r.kind === 'collection_item')!.url!);
      const preview = await app.inject({ method: 'GET', url: '/v2/posts/roasting/?preview=1', headers: fx.bearer(fx.env.aDev.write) });
      expect(preview.json().data.seo.open_graph.image).toBe(site.default_og_image);
    });

    it('another organization never sees this one\'s card', async () => {
      await page('cold-brew', 'Cold brew');
      await run();
      await setSite(fx.env.bDev.id, site);
      await page('cold-brew', 'Cold brew', { organizationId: fx.env.bDev.id });
      const theirs = await app.inject({ method: 'GET', url: `/v2/pages/guide-cold-brew/cold-brew/?auth_token=${fx.env.bDev.read}` });
      expect(theirs.statusCode).toBe(200);
      expect(theirs.json().data.seo.open_graph.image).toBe(site.default_og_image);
    });
  });

  describe('routes', () => {
    const LIST = '/v2/admin/seo/share-cards/';
    const REDRAW = '/v2/admin/seo/share-cards/redraw/';
    const inline = () => {
      process.env.SHARE_CARDS = 'inline';
    };
    const call = (method: 'GET' | 'POST', url: string, headers: Record<string, string> | null, payload?: unknown) =>
      app.inject({ method, url, ...(headers && { headers }), ...(payload !== undefined && { payload: payload as object }) });

    describe('who may do what', () => {
      // [list, one item, regenerate an item, redraw all]
      const EXPECTED: Record<PersonName, [number, number, number, number]> = {
        superAdmin: [200, 200, 202, 202],
        aOwner: [200, 200, 202, 202],
        aAdmin: [200, 200, 202, 202],
        aEditor: [200, 200, 202, 403],
        aViewer: [200, 200, 403, 403],
        demoVisitor: [200, 200, 403, 403],
        // No role in this environment: the Admin UI's proxy never calls the API for them, so they arrive with nothing
        bOwner: [401, 401, 401, 401],
        nobody: [401, 401, 401, 401],
      };
      it.each(Object.keys(PEOPLE) as PersonName[])('%s', async (person) => {
        inline();
        const p = await page('a', 'A');
        const headers = fx.as(person, 'aDev');
        const got = [
          (await call('GET', LIST, headers)).statusCode,
          (await call('GET', `${LIST}page/${p.id}/`, headers)).statusCode,
          (await call('POST', REDRAW, headers, { type: 'page', id: p.id })).statusCode,
          (await call('POST', REDRAW, headers, { all: true })).statusCode,
        ];
        expect([person, ...got]).toEqual([person, ...EXPECTED[person]]);
        await shareCardsIdle();
        // Someone refused everywhere caused no drawing
        if (EXPECTED[person][2] !== 202) expect(await cards()).toEqual([]);
        else expect(await cards()).toMatchObject([{ resourceId: p.id, status: 'ready' }]);
      });

      it.each([
        ['no key', () => null, [401, 401, 401]],
        ['a malformed key', () => ({ Authorization: 'Bearer nonsense' }), [401, 401, 401]],
        ['a read key', () => fx.bearer(fx.env.aDev.read), [403, 403, 403]],
        ['a revoked key', () => fx.bearer(fx.keys.revoked), [401, 401, 401]],
        ['an expired key', () => fx.bearer(fx.keys.expired), [401, 401, 401]],
        ['a write key', () => fx.bearer(fx.env.aDev.write), [200, 202, 202]],
        ['a rotated-in secondary key', () => fx.bearer(fx.keys.rotated), [200, 202, 202]],
        ['an identity signed for another environment', () => fx.replay('aOwner', 'aProd', 'aDev'), [403, 403, 403]],
        ['an Editor here who is a Viewer in the environment asked', () => fx.as('aEditor', 'aProd'), [200, 403, 403]],
      ] as Array<[string, () => Record<string, string> | null, [number, number, number]]>)('%s', async (_name, headers, expected) => {
        inline();
        const environment = _name.startsWith('an Editor here') ? fx.env.aProd.id : org;
        if (environment !== org) await setSite(environment, site);
        const p = await page('a', 'A', { organizationId: environment });
        const got = [
          (await call('GET', LIST, headers())).statusCode,
          (await call('POST', REDRAW, headers(), { type: 'page', id: p.id })).statusCode,
          (await call('POST', REDRAW, headers(), { all: true })).statusCode,
        ];
        expect(got).toEqual(expected);
      });

      it('a write key in the query string is refused', async () => {
        const res = await app.inject({ method: 'GET', url: `${LIST}?auth_token=${fx.env.aDev.write}` });
        expect(res.statusCode).toBe(401);
      });
    });

    describe('another organization\'s items', () => {
      it('are not found, not listed and not redrawn', async () => {
        inline();
        await setSite(fx.env.bDev.id, site);
        const theirs = await page('theirs', 'Theirs', { organizationId: fx.env.bDev.id });
        await page('mine', 'Mine');
        await run({}, fx.env.bDev.id);
        await run();
        const a = fx.bearer(fx.env.aDev.write);
        expect((await call('GET', `${LIST}page/${theirs.id}/`, a)).statusCode).toBe(404);
        expect((await call('POST', REDRAW, a, { type: 'page', id: theirs.id })).statusCode).toBe(404);
        const list = (await call('GET', LIST, a)).json();
        expect(list.data).toHaveLength(1);
        expect(JSON.stringify(list)).not.toContain(theirs.id);
        expect(list.meta.counts).toEqual({ ready: 1, skipped: 0 });
        // Redraw all with A's key leaves B's card as it was
        const before = await cards(fx.env.bDev.id);
        puts = [];
        expect((await call('POST', REDRAW, a, { all: true })).statusCode).toBe(202);
        await shareCardsIdle();
        expect(await cards(fx.env.bDev.id)).toEqual(before);
        expect(puts.every((k) => k.startsWith(`${org}/`))).toBe(true);
        // A page id asked for as a post is not found either
        expect((await call('GET', `${LIST}post/${(await cards())[0]!.resourceId}/`, a)).statusCode).toBe(404);
      });
    });

    describe('input', () => {
      it.each([
        ['nothing', undefined],
        ['an empty object', {}],
        ['all: false', { all: false }],
        ['all with an item', { all: true, type: 'page', id: 'x' }],
        ['a type without an id', { type: 'page' }],
        ['an id without a type', { id: 'abc' }],
        ['an unknown type', { type: 'media', id: 'abc' }],
        ['an id with a slash', { type: 'page', id: '../x' }],
        ['an id that is too long', { type: 'page', id: 'a'.repeat(65) }],
        ['an id that is not a string', { type: 'page', id: 5 }],
        ['an unknown key', { type: 'page', id: 'abc', force: false }],
        ['an array', [{ all: true }]],
      ])('redraw refuses %s', async (_name, body) => {
        inline();
        const res = await call('POST', REDRAW, fx.bearer(fx.env.aDev.write), body);
        expect(res.statusCode).toBe(422);
        expect(res.json().code).toBe('VALIDATION_ERROR');
      });

      it.each(['status=drawn', 'type=media', 'page=0', 'page=abc', 'page_size=0', 'page_size=201'])('the list refuses %s', async (query) => {
        const res = await app.inject({ method: 'GET', url: `${LIST}?${query}`, headers: fx.bearer(fx.env.aDev.write) });
        expect(res.statusCode).toBe(422);
      });

      it.each(['media/abc', 'page/a%2Fb', `page/${'a'.repeat(65)}`])('an item path of %s is not found', async (path) => {
        const res = await app.inject({ method: 'GET', url: `${LIST}${path}/`, headers: fx.bearer(fx.env.aDev.write) });
        expect(res.statusCode).toBe(404);
      });
    });

    it('answers in the documented shapes', async () => {
      inline();
      const p = await page('a', 'A');
      await page('tokyo', '東京');
      await run();
      const key = fx.bearer(fx.env.aDev.write);
      const check = (method: string, url: string, status: number, body: unknown) => {
        const schema = routeDoc(method, url)?.response?.[status];
        expect(schema, `${method} ${url} is documented`).toBeTruthy();
        expect(problems(schema as never, body)).toEqual([]);
      };
      check('GET', '/v2/admin/seo/share-cards/', 200, (await call('GET', LIST, key)).json());
      check('GET', '/v2/admin/seo/share-cards/:type/:id/', 200, (await call('GET', `${LIST}page/${p.id}/`, key)).json());
      const one = (await call('POST', REDRAW, key, { type: 'page', id: p.id })).json();
      const all = (await call('POST', REDRAW, key, { all: true })).json();
      // `scope` is one of two shapes, which the small checker does not model: check the rest, and scope by hand
      for (const body of [one, all]) {
        const { scope, ...rest } = body.data;
        expect(Object.keys(rest).sort()).toEqual(['mode', 'queued']);
        expect(scope === 'all' || (scope.type === 'page' && scope.id === p.id)).toBe(true);
      }
      expect(routeDoc('POST', '/v2/admin/seo/share-cards/redraw/')?.body).toBeTruthy();
    });

    it('lists cards with filters, counts and pages', async () => {
      await page('a', 'A');
      await page('b', 'B');
      await page('tokyo', '東京');
      await run();
      const key = fx.bearer(fx.env.aDev.write);
      const all = (await call('GET', LIST, key)).json();
      expect(all.meta).toMatchObject({ count: 3, counts: { ready: 2, skipped: 1 }, previous_page: null, next_page: null, mode: 'off' });
      expect(Object.keys(all.data[0]).sort()).toEqual(['id', 'locale', 'reason', 'status', 'type', 'updated_at', 'url']);
      const skipped = (await call('GET', `${LIST}?status=skipped`, key)).json();
      expect(skipped.data).toMatchObject([{ status: 'skipped', reason: 'unsupported_characters', url: null }]);
      expect((await call('GET', `${LIST}?type=post`, key)).json().data).toEqual([]);
      const paged = (await call('GET', `${LIST}?page_size=2&page=2`, key)).json();
      expect(paged.data).toHaveLength(1);
      expect(paged.meta).toMatchObject({ count: 3, previous_page: 1, next_page: null });
    });

    it('says, per locale, whether an item has a card or why not', async () => {
      const key = fx.bearer(fx.env.aDev.write);
      const item = async (id: string) => (await call('GET', `${LIST}page/${id}/`, key)).json().data;
      const ready = await page('a', 'A');
      const draft = await page('draft', 'Draft', { status: 'DRAFT' });
      const hidden = await page('hidden', 'Hidden', { seo: { noindex: true } });
      const own = await page('own', 'Own', { seo: { og_image: 'https://cdn.example/own.jpg' } });
      const cjk = await page('tokyo', '東京');
      expect((await item(ready.id)).locales).toMatchObject([{ locale: 'en', status: 'pending', url: null }]);
      await run();
      const [card] = await cards();
      expect(await item(ready.id)).toMatchObject({ type: 'page', id: ready.id, published: true, locales: [{ locale: 'en', status: 'ready', url: card!.url, reason: null }] });
      expect(await item(draft.id)).toMatchObject({ published: false, locales: [] });
      expect((await item(hidden.id)).locales).toMatchObject([{ status: 'none', reason: 'noindex' }]);
      expect((await item(own.id)).locales).toMatchObject([{ status: 'none', reason: 'has_image' }]);
      expect((await item(cjk.id)).locales).toMatchObject([{ status: 'skipped', reason: 'unsupported_characters' }]);
      // Changed since it was drawn: the old card is still served, and the item says a new one is coming
      await retitle(ready.id, 'A new title');
      expect((await item(ready.id)).locales).toMatchObject([{ status: 'pending', url: card!.url }]);
    });

    it('redraw answers 202 and the card is drawn afterwards, not in the request', async () => {
      inline();
      const p = await page('a', 'A');
      const res = await call('POST', REDRAW, fx.bearer(fx.env.aDev.write), { type: 'page', id: p.id });
      expect(res.statusCode).toBe(202);
      expect(res.json()).toEqual({ data: { queued: true, mode: 'inline', scope: { type: 'page', id: p.id } } });
      expect(puts).toEqual([]);
      await shareCardsIdle();
      expect(await cards()).toMatchObject([{ resourceId: p.id, status: 'ready' }]);
      const all = await call('POST', REDRAW, fx.bearer(fx.env.aDev.write), { all: true });
      expect(all.json().data).toEqual({ queued: true, mode: 'inline', scope: 'all' });
      puts = [];
      await shareCardsIdle();
      // Forced: drawn again though nothing changed
      expect(puts).toHaveLength(1);
    });

    it('is refused with 409 while cards are switched off, and 503 when the queue does not answer', async () => {
      const p = await page('a', 'A');
      process.env.SHARE_CARDS = 'off';
      const off = await call('POST', REDRAW, fx.bearer(fx.env.aDev.write), { type: 'page', id: p.id });
      expect(off.statusCode).toBe(409);
      expect(off.json().code).toBe('SHARE_CARDS_OFF');
      process.env.SHARE_CARDS = 'queue';
      const previous = process.env.REDIS_URL;
      process.env.REDIS_URL = 'redis://127.0.0.1:1';
      resetEnvCache();
      onTestFinished(async () => {
        await closeShareCardsQueue();
        if (previous === undefined) delete process.env.REDIS_URL;
        else process.env.REDIS_URL = previous;
        resetEnvCache();
      });
      const down = await call('POST', REDRAW, fx.bearer(fx.env.aDev.write), { all: true });
      expect(down.statusCode).toBe(503);
      expect(down.json().code).toBe('QUEUE_UNAVAILABLE');
    }, 15_000);

    it('records who asked for a redraw, without the title', async () => {
      inline();
      setAuditWriter(new AuditWriter({ sink: prismaAuditSink, flushIntervalMs: 60_000 }));
      onTestFinished(() => setAuditWriter(null));
      const p = await page('a', 'A very private title');
      await call('POST', REDRAW, fx.as('aEditor', 'aDev'), { type: 'page', id: p.id });
      await call('POST', REDRAW, fx.as('aViewer', 'aDev'), { type: 'page', id: p.id });
      await shareCardsIdle();
      await getAuditWriter().flush();
      const events = await prisma.auditEvent.findMany({ where: { organizationId: org, path: '/v2/admin/seo/share-cards/redraw/' }, orderBy: { timestamp: 'asc' } });
      expect(events.map((e) => [e.action, e.actorLabel, e.outcome, e.status])).toEqual([
        ['seo.share_cards.redraw_requested', PEOPLE.aEditor.email, 'success', 202],
        ['access.denied', PEOPLE.aViewer.email, 'denied', 403],
      ]);
      expect(JSON.stringify(events)).not.toContain('private title');
    });
  });

  describe('triggers', () => {
    it('is off in tests unless asked for, and picks the queue when Redis is configured', () => {
      expect(shareCardsMode({ NODE_ENV: 'test' })).toBe('off');
      expect(shareCardsMode({ NODE_ENV: 'test', SHARE_CARDS: 'inline' })).toBe('inline');
      expect(shareCardsMode({ NODE_ENV: 'production', REDIS_URL: 'redis://x' })).toBe('queue');
      expect(shareCardsMode({ NODE_ENV: 'production' })).toBe('inline');
      expect(shareCardsMode({ NODE_ENV: 'production', REDIS_URL: 'redis://x', SHARE_CARDS: 'off' })).toBe('off');
      expect(shareCardsMode({ SHARE_CARDS: 'nonsense', REDIS_URL: 'redis://x' })).toBe('queue');
    });

    it('never throws and draws nothing when off', async () => {
      await page('a', 'A');
      expect(await requestShareCards(org)).toBe('off');
      await shareCardsIdle();
      expect(await cards()).toEqual([]);
    });

    it('saving site settings redraws the cards', async () => {
      process.env.SHARE_CARDS = 'inline';
      await page('a', 'A');
      await run();
      const [before] = await cards();
      const res = await app.inject({ method: 'PUT', url: '/v2/admin/seo/site/', headers: fx.bearer(fx.env.aDev.write), payload: { ...site, name: 'A new name' } });
      expect(res.statusCode).toBe(200);
      await shareCardsIdle();
      const [after] = await cards();
      expect(after!.url).not.toBe(before!.url);
    });

    it('publishing, editing and unpublishing through the API draws, redraws and removes', async () => {
      process.env.SHARE_CARDS = 'inline';
      const key = fx.bearer(fx.env.aDev.write);
      const created = await app.inject({ method: 'POST', url: '/v2/pages/', headers: key, payload: { title: 'Pour over', slug: 'pour-over', page_type: 'guide', status: 'published', fields: {} } });
      expect(created.statusCode).toBe(202);
      await shareCardsIdle();
      const [first] = await cards();
      expect(first).toMatchObject({ kind: 'page', status: 'ready' });
      const edited = await app.inject({ method: 'PATCH', url: '/v2/pages/guide/pour-over/', headers: key, payload: { title: 'Pour over, slowly', status: 'published', fields: { title: 'Pour over, slowly' } } });
      expect(edited.statusCode).toBe(202);
      await shareCardsIdle();
      const [second] = await cards();
      expect(second!.url).not.toBe(first!.url);
      const unpublished = await app.inject({ method: 'PATCH', url: '/v2/pages/guide/pour-over/', headers: key, payload: { status: 'draft' } });
      expect(unpublished.statusCode).toBe(202);
      await shareCardsIdle();
      expect(await cards()).toEqual([]);
      expect(store.files.size).toBe(0);
      // Published again, then deleted
      expect((await app.inject({ method: 'PATCH', url: '/v2/pages/guide/pour-over/', headers: key, payload: { status: 'published' } })).statusCode).toBe(202);
      await shareCardsIdle();
      expect(await cards()).toHaveLength(1);
      const removed = await app.inject({ method: 'DELETE', url: '/v2/pages/guide/pour-over/', headers: key });
      expect(removed.statusCode).toBe(204);
      await shareCardsIdle();
      expect(await cards()).toEqual([]);
      expect(store.files.size).toBe(0);
    });

    it('a change to a type\'s SEO settings brings the cards up to date', async () => {
      process.env.SHARE_CARDS = 'inline';
      await page('a', 'A', { fields: { photo: 'https://cdn.example/a.jpg' } });
      await run();
      expect(await cards()).toHaveLength(1);
      const res = await app.inject({ method: 'PATCH', url: `/v2/admin/page-types/${typeId}`, headers: fx.bearer(fx.env.aDev.write), payload: { schema: { fields: [], seo: { url_pattern: '/guides/{slug}', image_field: 'fields.photo' } } } });
      expect(res.statusCode).toBe(200);
      await shareCardsIdle();
      // The type now names an image field the item fills: it has its own image, so no card
      expect(await cards()).toEqual([]);
    });

    it('requests made while a run is going make one more run, not one each', async () => {
      process.env.SHARE_CARDS = 'inline';
      setAuditWriter(new AuditWriter({ sink: prismaAuditSink, flushIntervalMs: 60_000 }));
      onTestFinished(() => setAuditWriter(null));
      const p = await page('a', 'A');
      const spy = vi.spyOn(console, 'error').mockImplementation(() => {});
      onTestFinished(() => spy.mockRestore());
      for (let i = 0; i < 25; i++) expect(await requestShareCards(org)).toBe('inline');
      await shareCardsIdle();
      expect(puts).toHaveLength(1);
      expect(spy).not.toHaveBeenCalled();
      // A forced request for one item, asked before the run starts and while others wait, is neither lost nor
      // widened to the whole organization
      await page('b', 'B');
      puts = [];
      void requestShareCards(org);
      void requestShareCards(org, { item: { kind: 'page', id: p.id }, force: true });
      for (let i = 0; i < 10; i++) void requestShareCards(org);
      await shareCardsIdle();
      // b drawn once by the plain run, a redrawn once by the forced one: two files stored, not four
      expect(puts).toHaveLength(2);
      await getAuditWriter().flush();
      const runs = await prisma.auditEvent.findMany({ where: { organizationId: org, action: 'seo.share_cards.reconciled' } });
      expect(runs.filter((r) => (r.metadata as { forced?: boolean }).forced)).toHaveLength(1);
      expect(runs.find((r) => (r.metadata as { forced?: boolean }).forced)!.resourceId).toBe(p.id);
    });

    it('restoring a version as published brings the card up to date', async () => {
      process.env.SHARE_CARDS = 'inline';
      const p = await page('a', 'First title');
      await run();
      const [before] = await cards();
      await prisma.pageVersion.create({ data: { pageId: p.id, locale: 'en', versionNumber: 2, status: 'PUBLISHED', isDraft: false, title: 'Second title', fields: { title: 'Second title' }, seo: {} } });
      await run();
      const [second] = await cards();
      expect(second!.url).not.toBe(before!.url);
      const res = await app.inject({ method: 'POST', url: `/v2/content/page/${p.id}/versions/1/restore/`, headers: fx.bearer(fx.env.aDev.write), payload: { restore_as: 'published' } });
      expect(res.statusCode, res.body).toBe(202);
      await shareCardsIdle();
      const [restored] = await cards();
      // The first title again: the same inputs, so the same file name as the first card
      expect(restored!.url).toBe(before!.url);
    });

    it('the SEO audit does not call an item with a card "no sharing image"', async () => {
      await setSite(org, { name: site.name, base_url: site.base_url });
      await page('a', 'A');
      const key = fx.bearer(fx.env.aDev.write);
      const missing = async () => ((await app.inject({ method: 'GET', url: '/v2/admin/seo/audit/', headers: key })).json().data.findings as Array<{ code: string }>).filter((f) => f.code === 'missing_og_image').length;
      expect(await missing()).toBe(1);
      await run();
      expect(await missing()).toBe(0);
    });

    it('cards are not in an export, and an import asks for them to be drawn', async () => {
      await page('a', 'A');
      await run();
      const [card] = await cards();
      const pkg = await exportPackage(org, { includeMedia: 'inline', complete: true });
      const text = JSON.stringify(pkg);
      expect(text).not.toContain('share-cards');
      expect(text).not.toContain(card!.inputHash);
      expect(text).not.toContain(card!.url!);
      process.env.SHARE_CARDS = 'inline';
      const target = fx.env.aProd.id;
      const res = await app.inject({ method: 'POST', url: '/v2/admin/import/', headers: fx.bearer(fx.env.aProd.write), payload: { package: pkg, mode: 'merge' } });
      expect([200, 201, 202]).toContain(res.statusCode);
      await shareCardsIdle();
      const imported = await cards(target);
      expect(imported).toMatchObject([{ kind: 'page', status: 'ready' }]);
      expect(imported[0]!.storageKey!.startsWith(`${target}/share-cards/`)).toBe(true);
    });
  });

  describe('the queue', () => {
    const redis = process.env.TEST_REDIS_URL || 'redis://localhost:6380/15';
    let previous: string | undefined;
    beforeEach(async () => {
      previous = process.env.REDIS_URL;
      process.env.REDIS_URL = redis;
      resetEnvCache();
      await closeShareCardsQueue();
      await getShareCardsQueue().obliterate({ force: true });
    });
    afterEach(async () => {
      await getShareCardsQueue().obliterate({ force: true });
      await closeShareCardsQueue();
      if (previous === undefined) delete process.env.REDIS_URL;
      else process.env.REDIS_URL = previous;
      resetEnvCache();
    });

    it('names a job by organization, scope and ten-second window, delayed to the window\'s end', () => {
      const at = 1_800_000_003_000;
      expect(shareCardsJob({ organizationId: 'o1' }, at)).toEqual({ id: 'o1.all.sync.180000000', delay: 7000 });
      expect(shareCardsJob({ organizationId: 'o1' }, at + 6999).id).toBe('o1.all.sync.180000000');
      expect(shareCardsJob({ organizationId: 'o1' }, at + 7000).id).toBe('o1.all.sync.180000001');
      expect(shareCardsJob({ organizationId: 'o1', force: true }, at).id).toBe('o1.all.force.180000000');
      expect(shareCardsJob({ organizationId: 'o1', item: { kind: 'page', id: 'p1' } }, at).id).toBe('o1.page.p1.sync.180000000');
      expect(shareCardsJob({ organizationId: 'o2' }, at).id).not.toContain(':');
    });

    it('a storm of requests in one window is one job per organization', async () => {
      const at = Math.floor(Date.now() / 10_000) * 10_000 + 1000;
      const results = await Promise.all([
        ...Array.from({ length: 40 }, () => addShareCardsJob({ organizationId: org }, 3000, at)),
        ...Array.from({ length: 10 }, () => addShareCardsJob({ organizationId: fx.env.bDev.id }, 3000, at)),
      ]);
      expect(results.every(Boolean)).toBe(true);
      const jobs = await getShareCardsQueue().getJobs(['delayed', 'waiting']);
      expect(jobs.map((j) => j.data.organizationId).sort()).toEqual([org, fx.env.bDev.id].sort());
      // The next window gets its own job
      await addShareCardsJob({ organizationId: org }, 3000, at + 10_000);
      expect(await getShareCardsQueue().getJobCounts('delayed', 'waiting')).toMatchObject({ delayed: 3 });
    });

    it('requests through the API land on the queue, and the job draws', async () => {
      process.env.SHARE_CARDS = 'queue';
      const p = await page('a', 'A');
      const res = await app.inject({ method: 'POST', url: '/v2/admin/seo/share-cards/redraw/', headers: fx.bearer(fx.env.aDev.write), payload: { type: 'page', id: p.id } });
      expect(res.statusCode).toBe(202);
      expect(res.json().data.mode).toBe('queue');
      for (let i = 0; i < 20; i++) await requestShareCards(org);
      const jobs = await getShareCardsQueue().getJobs(['delayed', 'waiting']);
      // One forced job for the item, and one or two for the organization (two when the calls straddle a window)
      expect(jobs.filter((j) => j.data.item).map((j) => j.data)).toEqual([{ organizationId: org, item: { kind: 'page', id: p.id }, force: true }]);
      expect(jobs.filter((j) => !j.data.item).length).toBeGreaterThanOrEqual(1);
      expect(jobs.filter((j) => !j.data.item).length).toBeLessThanOrEqual(2);
      expect(puts).toEqual([]);
      for (const job of jobs) await processShareCards(job);
      expect(await cards()).toMatchObject([{ resourceId: p.id, status: 'ready' }]);
    });
  });
});
