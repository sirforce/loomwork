/**
 * Spec 078, step 1: a lasting identity across environments. A thing copied to another environment is the same
 * thing there, so a second copy updates it instead of adding it again, also after a rename.
 */
import { describe, it, expect, beforeAll, afterAll, beforeEach } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { buildApp } from '../../src/app.js';
import { prisma } from '../../src/shared/database/client.js';
import { exportPackage } from '../../src/modules/transfer/export.service.js';
import { importPackage } from '../../src/modules/transfer/import.service.js';
import { createAccessFixture, type AccessFixture } from './fixtures.js';

describe('origin keys (database)', () => {
  let app: FastifyInstance;
  let fx: AccessFixture;
  let dev: string;
  let prod: string;
  let key: Record<string, string>;
  const call = (method: 'POST' | 'PATCH' | 'DELETE', url: string, payload?: unknown, headers = key) => app.inject({ method, url, headers, ...(payload !== undefined && { payload: payload as object }) });
  const pack = async (org = dev) => JSON.parse(JSON.stringify(await exportPackage(org, { includeMedia: 'reference' })));
  /** A package changed by hand is a version 1 package: no checksums to break */
  const edited = <T extends { version: number; manifest?: unknown }>(pkg: T): T => {
    pkg.version = 1;
    delete pkg.manifest;
    return pkg;
  };
  const counts = async (org: string) => ({
    pages: await prisma.page.count({ where: { organizationId: org, deletedAt: null } }),
    posts: await prisma.post.count({ where: { organizationId: org, deletedAt: null } }),
    items: await prisma.collectionItem.count({ where: { organizationId: org, deletedAt: null } }),
    media: await prisma.media.count({ where: { organizationId: org, deletedAt: null } }),
  });

  beforeAll(async () => {
    app = await buildApp({ logger: false });
    await app.ready();
  });
  afterAll(async () => app.close());
  beforeEach(async () => {
    fx = await createAccessFixture();
    dev = fx.env.aDev.id;
    prod = fx.env.aProd.id;
    key = fx.bearer(fx.env.aDev.write);
    await call('POST', '/v2/pages/', { page_type: null, slug: 'about', status: 'published', fields: { title: 'About', body: 'First' } });
    await prisma.author.create({ data: { organizationId: dev, slug: 'ada', firstName: 'A', lastName: 'L', email: 'a@example.com' } });
    await call('POST', '/v2/posts/', { slug: 'hello', title: 'Hello', body: 'First', status: 'published', author: 'ada' });
    // Items with no `slug` field: nothing to know them by but themselves
    await call('POST', '/v2/admin/collections/', { key: 'faq', name: 'FAQ', schema: { fields: [{ key: 'question', name: 'Question', type: 'short_text' }, { key: 'answer', name: 'Answer', type: 'long_text' }] } });
    await call('POST', '/v2/content/', { key: 'faq', status: 'published', fields: { question: 'Do you ship?', answer: 'Yes' } });
    await call('POST', '/v2/content/', { key: 'faq', status: 'published', fields: { question: 'Do you gift wrap?', answer: 'Yes' } });
    await prisma.media.create({ data: { organizationId: dev, filename: 'hero.png', mimeType: 'image/png', size: 10, url: 'https://media.test/dev/hero.png', storageKey: 'dev/hero.png' } });
  });

  it('every page, post, collection item and file has a key of its own, and packages carry it', async () => {
    const rows = [...(await prisma.page.findMany({ where: { organizationId: dev } })), ...(await prisma.post.findMany({ where: { organizationId: dev } })), ...(await prisma.collectionItem.findMany({ where: { organizationId: dev } })), ...(await prisma.media.findMany({ where: { organizationId: dev } }))];
    const keys = rows.map((r) => r.originKey);
    expect(keys.every((k) => /^[0-9a-f-]{36}$/.test(k))).toBe(true);
    expect(new Set(keys).size).toBe(keys.length);
    const pkg = await pack();
    expect(pkg.pages[0].origin_key).toBe((await prisma.page.findFirstOrThrow({ where: { organizationId: dev, slug: 'about' } })).originKey);
    expect(pkg.posts[0].origin_key).toBeTruthy();
    expect(pkg.collection_items.map((i: { origin_key: string }) => i.origin_key).every(Boolean)).toBe(true);
    expect(pkg.media[0].origin_key).toBeTruthy();
  });

  it('a second copy updates what the first one made: nothing is added twice, not even items with no slug', async () => {
    const first = await importPackage(prod, await pack(), { mode: 'merge' });
    expect(first.created).toMatchObject({ pages: 1, posts: 1, collection_items: 2, media: 1 });
    const after = await counts(prod);
    // The copies are the same things: same keys, their own ids and numbers
    const devFaq = await prisma.collectionItem.findMany({ where: { organizationId: dev }, orderBy: { numericId: 'asc' } });
    const prodFaq = await prisma.collectionItem.findMany({ where: { organizationId: prod }, orderBy: { numericId: 'asc' } });
    expect(prodFaq.map((i) => i.originKey)).toEqual(devFaq.map((i) => i.originKey));
    expect(prodFaq.some((i) => devFaq.some((d) => d.id === i.id))).toBe(false);

    await call('PATCH', '/v2/content/faq/1/', { fields: { answer: 'Yes, worldwide' }, status: 'published' });
    const second = await importPackage(prod, await pack(), { mode: 'merge' });
    expect(second.created).toMatchObject({ pages: 0, posts: 0, collection_items: 0, media: 0 });
    expect(await counts(prod)).toEqual(after);
    const answers = (await app.inject({ method: 'GET', url: '/v2/content/faq/', headers: fx.bearer(fx.env.aProd.read) })).json().data.faq.map((i: { answer: string }) => i.answer).sort();
    expect(answers).toEqual(['Yes', 'Yes, worldwide']);
    // And a third, with nothing changed, writes no versions
    const versions = await prisma.collectionItemVersion.count({ where: { collectionItem: { organizationId: prod } } });
    await importPackage(prod, await pack(), { mode: 'merge' });
    expect(await prisma.collectionItemVersion.count({ where: { collectionItem: { organizationId: prod } } })).toBe(versions);
  });

  it('a draft that was published since is not carried as a draft', async () => {
    await call('PATCH', '/v2/pages/*/about/', { fields: { title: 'About', body: 'A draft' }, status: 'draft' });
    await call('PATCH', '/v2/pages/*/about/', { fields: { title: 'About', body: 'Published over it' }, status: 'published' });
    const page = (await pack()).pages[0];
    expect(page.versions.map((v: { is_draft: boolean; fields: { body: string } }) => `${v.is_draft}:${v.fields.body}`)).toEqual(['false:Published over it']);
    // A draft made after what is live still is
    await call('PATCH', '/v2/pages/*/about/', { fields: { title: 'About', body: 'Waiting' }, status: 'draft' });
    expect((await pack()).pages[0].versions.map((v: { is_draft: boolean }) => v.is_draft)).toEqual([false, true]);
  });

  it('a rename in the source renames the copy; it does not make a second one', async () => {
    await importPackage(prod, await pack(), { mode: 'merge' });
    await call('PATCH', '/v2/pages/*/about/', { slug: 'about-us' });
    await call('PATCH', '/v2/posts/hello/', { slug: 'hello-again' });
    const report = await importPackage(prod, await pack(), { mode: 'merge' });
    expect(report.created).toMatchObject({ pages: 0, posts: 0 });
    expect((await prisma.page.findMany({ where: { organizationId: prod, deletedAt: null } })).map((p) => p.slug)).toEqual(['about-us']);
    expect((await prisma.post.findMany({ where: { organizationId: prod, deletedAt: null } })).map((p) => p.slug)).toEqual(['hello-again']);
    // A name that is taken here is not taken over: the copy keeps its own
    await app.inject({ method: 'POST', url: '/v2/pages/', headers: fx.bearer(fx.env.aProd.write), payload: { page_type: null, slug: 'company', status: 'draft', fields: { title: 'Other' } } });
    await call('PATCH', '/v2/pages/*/about-us/', { slug: 'company' });
    await importPackage(prod, await pack(), { mode: 'merge' });
    expect((await prisma.page.findMany({ where: { organizationId: prod, deletedAt: null }, orderBy: { slug: 'asc' } })).map((p) => p.slug)).toEqual(['about-us', 'company']);
  });

  it('a file copied once is known the second time, whatever its address there', async () => {
    await importPackage(prod, await pack(), { mode: 'merge' });
    // The copy got an address of its own (as a copied file would)
    await prisma.media.updateMany({ where: { organizationId: prod }, data: { url: 'https://media.test/prod/hero.png' } });
    await call('PATCH', '/v2/pages/*/about/', { fields: { hero: 'https://media.test/dev/hero.png' }, status: 'published' });
    const report = await importPackage(prod, await pack(), { mode: 'merge' });
    expect(report.created.media).toBe(0);
    expect(await prisma.media.count({ where: { organizationId: prod } })).toBe(1);
    // Content that named the source's address names the copy here
    const page = (await app.inject({ method: 'GET', url: '/v2/pages/*/about/', headers: fx.bearer(fx.env.aProd.read) })).json().data;
    expect(page.fields.hero).toBe('https://media.test/prod/hero.png');
  });

  it('things that already exist in both are paired by name only when asked, and then for good', async () => {
    // Production was filled earlier by a package without keys, as environments before this were
    const old = edited(await pack());
    for (const kind of ['pages', 'posts', 'collection_items', 'media']) for (const entry of old[kind]) delete entry.origin_key;
    old.collection_items.forEach((i: { versions: Array<{ fields: Record<string, unknown> }> }, n: number) => i.versions.forEach((v) => (v.fields.slug = `faq-${n}`)));
    for (const [n, item] of (await prisma.collectionItem.findMany({ where: { organizationId: dev }, orderBy: { numericId: 'asc' }, include: { versions: true } })).entries()) {
      for (const v of item.versions) await prisma.collectionItemVersion.update({ where: { id: v.id }, data: { fields: { ...(v.fields as object), slug: `faq-${n}` } } });
    }
    await importPackage(prod, old, { mode: 'merge' });
    const keysOf = async (org: string) => (await prisma.page.findMany({ where: { organizationId: org } })).map((p) => p.originKey);
    expect(await keysOf(prod)).not.toEqual(await keysOf(dev));

    // An ordinary import matches by name and leaves the keys alone
    await importPackage(prod, await pack(), { mode: 'merge' });
    expect(await keysOf(prod)).not.toEqual(await keysOf(dev));
    expect(await counts(prod)).toEqual(await counts(dev));
    // Asked to pair, it takes the source's keys
    await importPackage(prod, await pack(), { mode: 'merge', adoptOrigin: true });
    expect(await keysOf(prod)).toEqual(await keysOf(dev));
    const itemKeys = async (org: string) => (await prisma.collectionItem.findMany({ where: { organizationId: org }, orderBy: { numericId: 'asc' } })).map((i) => i.originKey);
    expect(await itemKeys(prod)).toEqual(await itemKeys(dev));
    expect((await prisma.media.findFirstOrThrow({ where: { organizationId: prod } })).originKey).toBe((await prisma.media.findFirstOrThrow({ where: { organizationId: dev } })).originKey);
    expect(await counts(prod)).toEqual(await counts(dev));
  });

  it('a key that is not one is ignored; a key already in use here is not taken twice', async () => {
    const pkg = edited(await pack());
    pkg.pages[0].origin_key = '../../etc/passwd';
    pkg.posts[0].origin_key = 42;
    await importPackage(prod, pkg, { mode: 'merge' });
    expect((await prisma.page.findFirstOrThrow({ where: { organizationId: prod } })).originKey).toMatch(/^[0-9a-f-]{36}$/);
    // Two entries claiming one key: the second is a thing of its own
    const twice = edited(await pack());
    twice.pages.push({ ...twice.pages[0], slug: 'copycat' });
    await importPackage(fx.env.bDev.id, twice, { mode: 'merge' });
    const made = await prisma.page.findMany({ where: { organizationId: fx.env.bDev.id }, orderBy: { slug: 'asc' } });
    expect(made.map((p) => p.slug)).toEqual(['about', 'copycat']);
    expect(new Set(made.map((p) => p.originKey)).size).toBe(2);
  });

  it('a package from before origin keys imports as it always did', async () => {
    const old = await pack();
    for (const kind of ['pages', 'posts', 'collection_items', 'media']) for (const entry of old[kind]) delete entry.origin_key;
    old.version = 1;
    delete old.manifest;
    const report = await importPackage(prod, old, { mode: 'merge' });
    expect(report.created).toMatchObject({ pages: 1, posts: 1, collection_items: 2, media: 1 });
    const again = await importPackage(prod, old, { mode: 'merge' });
    expect(again.created).toMatchObject({ pages: 0, posts: 0, media: 0 });
  });
});
