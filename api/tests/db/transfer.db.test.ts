/**
 * Spec 050: one package format for full, selective and per-item export, importable anywhere.
 */
import { describe, it, expect, beforeEach } from 'vitest';
import { prisma } from '../../src/shared/database/client.js';
import { resetStorageDriver } from '../../src/shared/storage/index.js';
import { exportPackage } from '../../src/modules/transfer/export.service.js';
import { importPackage } from '../../src/modules/transfer/import.service.js';
import { unsealPackage, verifyPackage } from '../../src/modules/transfer/manifest.js';
import { createBackup, getBackupPackage, restoreBackup } from '../../src/modules/transfer/backup.service.js';
import { createOrganization, memoryStorage, seedRichContent, TINY_PNG } from './fixtures.js';

/** Everything an environment holds, in comparable natural-key form. */
async function snapshot(organizationId: string) {
  const pages = await prisma.page.findMany({
    where: { organizationId, deletedAt: null },
    include: { pageType: true, versions: { orderBy: { locale: 'asc' } } },
    orderBy: { slug: 'asc' },
  });
  const posts = await prisma.post.findMany({
    where: { organizationId, deletedAt: null },
    include: { author: true, categories: { include: { category: true } }, tags: { include: { tag: true } }, versions: true },
    orderBy: { slug: 'asc' },
  });
  const items = await prisma.collectionItem.findMany({
    where: { organizationId, deletedAt: null },
    include: { collection: true, versions: true },
    orderBy: { numericId: 'asc' },
  });
  return {
    pages: pages.map((p) => ({
      slug: p.slug, type: p.pageType?.slug ?? null, status: p.status,
      versions: p.versions.map((v) => ({ locale: v.locale, title: v.title, fields: v.fields, isDraft: v.isDraft })),
    })),
    posts: posts.map((p) => ({
      slug: p.slug, status: p.status, author: p.author.slug,
      categories: p.categories.map((c) => c.category.slug), tags: p.tags.map((t) => t.tag.slug),
      versions: p.versions.map((v) => ({ locale: v.locale, title: v.title, body: v.body, featuredImage: v.featuredImage })),
    })),
    items: items.map((i) => ({ collection: i.collection.key, status: i.status, fields: i.versions.map((v) => v.fields) })),
    media: await prisma.media.count({ where: { organizationId, deletedAt: null } }),
  };
}

describe('content transfer (database)', () => {
  let source: string;
  let target: string;
  let storage: ReturnType<typeof memoryStorage>;
  let heroUrl: string;

  beforeEach(async () => {
    storage = memoryStorage();
    resetStorageDriver(storage.driver);
    source = (await createOrganization('source')).id;
    target = (await createOrganization('target')).id;
    ({ heroUrl } = await seedRichContent(source, storage));
  });

  it('round-trips a full export into an empty environment', async () => {
    const pkg = await exportPackage(source, { includeMedia: 'inline' });
    expect(pkg).toMatchObject({ format: 'loomwork-package', version: 2, scope: { kind: 'full' } });
    expect(verifyPackage(pkg)).toMatchObject({ ok: true, verifiable: true });

    const report = await importPackage(target, pkg);
    expect(report.created).toMatchObject({ pages: 2, posts: 1, collection_items: 2, media: 1, page_types: 1, collections: 1, authors: 1, categories: 1, tags: 2 });

    const [a, b] = [await snapshot(source), await snapshot(target)];
    // Media URLs differ (re-uploaded into the target's storage); compare with them normalised
    const norm = (v: unknown) => JSON.parse(JSON.stringify(v).replaceAll(/http:\/\/blob\.test\/media\/[^"\\<]+/g, 'MEDIA'));
    expect(norm(b)).toEqual(norm(a));
  });

  it('prepares storage before uploading media (fresh installs have no container yet)', async () => {
    let ready = false;
    const put = storage.driver.put;
    storage.driver.ensureReady = async () => {
      ready = true;
    };
    storage.driver.put = async (...args: Parameters<typeof put>) => {
      if (!ready) throw new Error('The specified container does not exist.');
      return put(...args);
    };
    await importPackage(target, await exportPackage(source, { includeMedia: 'inline' }));
    expect(await prisma.media.count({ where: { organizationId: target } })).toBe(1);
  });

  it('re-uploads media and rewrites every URL to the copy', async () => {
    await importPackage(target, await exportPackage(source, { includeMedia: 'inline' }));

    const media = await prisma.media.findFirstOrThrow({ where: { organizationId: target } });
    expect(media.url).not.toBe(heroUrl);
    expect(storage.files.get(media.storageKey)?.body.equals(TINY_PNG)).toBe(true);

    const json = JSON.stringify(await snapshot(target));
    expect(json).not.toContain(heroUrl);
    expect(json).toContain(media.url);
    const author = await prisma.author.findFirstOrThrow({ where: { organizationId: target } });
    expect(author.profileImage).toBe(media.url);
  });

  it('exports a single item with what it depends on', async () => {
    const pkg = await exportPackage(source, { items: ['post:cold-brew'], includeMedia: 'inline' });

    expect(pkg.scope).toEqual({ kind: 'item', items: ['post:cold-brew'] });
    expect(pkg.posts.map((p) => p.slug)).toEqual(['cold-brew']);
    expect(pkg.authors.map((a) => a.slug)).toEqual(['jane']);
    expect(pkg.categories.map((c) => c.slug)).toEqual(['guides']);
    expect(pkg.tags.map((t) => t.slug)).toEqual(['coffee']);
    expect(pkg.media).toHaveLength(1);
    expect(pkg.pages).toEqual([]);

    const report = await importPackage(target, pkg);
    expect(report.created.posts).toBe(1);
  });

  it('exports a selection of whole types and items', async () => {
    const pkg = await exportPackage(source, { items: ['page:landing-page/home', 'collections', 'collection_items'] });
    expect(pkg.scope.kind).toBe('selection');
    expect(pkg.pages.map((p) => p.slug)).toEqual(['home']);
    expect(pkg.page_types.map((t) => t.slug)).toEqual(['landing-page']);
    expect(pkg.collection_items).toHaveLength(2);
    expect(pkg.posts).toEqual([]);
  });

  it('keeps collection item references working after renumbering', async () => {
    await prisma.organization.update({ where: { id: target }, data: { collectionItemCounter: 40 } });
    await importPackage(target, await exportPackage(source, {}));

    const items = await prisma.collectionItem.findMany({ where: { organizationId: target }, include: { versions: true }, orderBy: { numericId: 'asc' } });
    expect(items.map((i) => i.numericId)).toEqual([41, 42]);
    expect((items[1]!.versions[0]!.fields as { related: number }).related).toBe(41);
  });

  it('remaps collection references nested in components, component pickers and repeaters', async () => {
    const faq = await prisma.collection.findFirstOrThrow({ where: { organizationId: source, key: 'faq' } });
    await prisma.pageType.create({
      data: {
        organizationId: source,
        slug: 'help',
        name: 'Help',
        schema: {
          fields: [
            { key: 'sections', name: 'Sections', type: 'component_picker', components: ['faq_list'] },
            { key: 'hero', name: 'Hero', type: 'component', component: 'faq_list' },
            {
              key: 'groups', name: 'Groups', type: 'repeater',
              fields: [{ key: 'pick', name: 'Pick', type: 'reference', reference_type: 'collection', collection_key: 'faq' }],
            },
          ],
          components: {
            faq_list: {
              name: 'FAQ list',
              fields: [{ key: 'faqs', name: 'FAQs', type: 'reference', reference_type: 'collection', collection_key: 'faq', multiple: true }],
            },
          },
        },
      },
    });
    const helpType = await prisma.pageType.findFirstOrThrow({ where: { organizationId: source, slug: 'help' } });
    await prisma.page.create({
      data: {
        organizationId: source, slug: 'help', status: 'PUBLISHED', pageTypeId: helpType.id,
        versions: { create: [{ locale: 'en', versionNumber: 1, status: 'PUBLISHED', title: 'Help', isDraft: false, fields: {
          sections: [{ type: 'faq_list', fields: { faqs: [1, 2] } }],
          hero: { faqs: [2] },
          groups: [{ pick: 1 }, { pick: 2 }],
        } }] },
      },
    });
    expect(faq).toBeTruthy();

    await prisma.organization.update({ where: { id: target }, data: { collectionItemCounter: 40 } });
    await importPackage(target, await exportPackage(source, {}));

    const page = await prisma.page.findFirstOrThrow({ where: { organizationId: target, slug: 'help' }, include: { versions: true } });
    expect(page.versions[0]!.fields).toEqual({
      sections: [{ type: 'faq_list', fields: { faqs: [41, 42] } }],
      hero: { faqs: [42] },
      groups: [{ pick: 41 }, { pick: 42 }],
    });
  });

  it('dry run reports without writing', async () => {
    const report = await importPackage(target, await exportPackage(source, {}), { dryRun: true });
    expect(report.created.pages).toBe(2);
    expect(await prisma.page.count({ where: { organizationId: target } })).toBe(0);
  });

  it('merge updates existing content; skip_existing leaves it', async () => {
    const pkg = await exportPackage(source, { items: ['page:landing-page/home'] });
    await importPackage(target, pkg);
    await prisma.pageVersion.updateMany({ where: { page: { organizationId: target } }, data: { title: 'Changed' } });

    const skipped = await importPackage(target, pkg, { mode: 'skip_existing' });
    expect(skipped.skipped.pages).toBe(1);
    expect((await prisma.pageVersion.findFirstOrThrow({ where: { page: { organizationId: target }, locale: 'en' }, orderBy: { versionNumber: 'desc' } })).title).toBe('Changed');

    const merged = await importPackage(target, pkg, { mode: 'merge' });
    expect(merged.updated.pages).toBe(1);
    expect((await prisma.pageVersion.findFirstOrThrow({ where: { page: { organizationId: target }, locale: 'en' }, orderBy: { versionNumber: 'desc' } })).title).toBe('Home');
  });

  it('merge from another environment matches collection items by their slug instead of adding copies', async () => {
    const docs = await prisma.collection.create({
      data: { organizationId: source, name: 'Docs', key: 'docs', schema: { fields: [{ key: 'slug', name: 'Slug', type: 'short_text' }, { key: 'name', name: 'Name', type: 'short_text' }, { key: 'next', name: 'Next', type: 'reference', reference_type: 'collection', collection_key: 'docs' }] } },
    });
    await prisma.organization.update({ where: { id: source }, data: { collectionItemCounter: 10 } });
    for (const [n, slug, next] of [[11, 'intro', 12], [12, 'setup', null]] as const) {
      await prisma.collectionItem.create({
        data: { organizationId: source, collectionId: docs.id, numericId: n, status: 'PUBLISHED',
          versions: { create: [{ locale: 'en', versionNumber: 1, status: 'PUBLISHED', fields: { slug, name: slug.toUpperCase(), next }, isDraft: false }] } },
      });
    }
    const first = await exportPackage(source, {});
    await importPackage(target, first);
    const before = await prisma.collectionItem.findMany({ where: { organizationId: target, collection: { key: 'docs' } }, select: { numericId: true }, orderBy: { numericId: 'asc' } });

    // A newer package: one item changed, one added (its numbers differ from the target's)
    await prisma.collectionItemVersion.updateMany({ where: { collectionItem: { organizationId: source, numericId: 12 } }, data: { fields: { slug: 'setup', name: 'Setup, revised', next: null } } });
    await prisma.organization.update({ where: { id: source }, data: { collectionItemCounter: 12 } });
    await prisma.collectionItem.create({
      data: { organizationId: source, collectionId: docs.id, numericId: 13, status: 'PUBLISHED',
        versions: { create: [{ locale: 'en', versionNumber: 1, status: 'PUBLISHED', fields: { slug: 'deploy', name: 'DEPLOY', next: 11 }, isDraft: false }] } },
    });
    const report = await importPackage(target, await exportPackage(source, {}), { mode: 'merge' });

    const items = await prisma.collectionItem.findMany({
      where: { organizationId: target, collection: { key: 'docs' } },
      include: { versions: { orderBy: { versionNumber: 'desc' }, take: 1 } },
      orderBy: { numericId: 'asc' },
    });
    expect(items).toHaveLength(3);
    expect(items.slice(0, 2).map((i) => i.numericId)).toEqual(before.map((b) => b.numericId));
    const fields = items.map((i) => i.versions[0]!.fields as { slug: string; name: string; next: number | null });
    expect(fields.map((f) => f.name)).toEqual(['INTRO', 'Setup, revised', 'DEPLOY']);
    expect(fields[0]!.next).toBe(before[1]!.numericId); // references follow the matched items
    expect(fields[2]!.next).toBe(before[0]!.numericId);
    expect(report.updated.collection_items).toBeGreaterThanOrEqual(2);

    await importPackage(target, await exportPackage(source, {}), { mode: 'skip_existing' });
    expect(await prisma.collectionItem.count({ where: { organizationId: target, collection: { key: 'docs' } } })).toBe(3);
  });

  it('replace restores the environment to the package', async () => {
    const backup = await exportPackage(source, {});
    await prisma.page.create({ data: { organizationId: source, slug: 'added-later', status: 'DRAFT' } });
    await prisma.pageVersion.updateMany({ where: { page: { organizationId: source, slug: 'home' } }, data: { title: 'Broken' } });

    const report = await importPackage(source, backup, { mode: 'replace' });
    expect(report.deleted.pages).toBe(3);

    const pages = await snapshot(source);
    expect(pages.pages.map((p) => p.slug)).toEqual(['about', 'home']);
    expect(pages.pages.find((p) => p.slug === 'home')!.versions[0]!.title).toBe('Home');
  });

  it("never exports or touches another organization's content", async () => {
    const other = (await createOrganization('other')).id;
    await prisma.page.create({ data: { organizationId: other, slug: 'secret', status: 'PUBLISHED' } });

    const pkg = await exportPackage(source, {});
    expect(pkg.pages.map((p) => p.slug)).not.toContain('secret');

    await importPackage(target, pkg, { mode: 'replace' });
    expect(await prisma.page.count({ where: { organizationId: other } })).toBe(1);
  });

  it('drops unknown site settings keys with a warning instead of failing the import', async () => {
    const pkg = unsealPackage(await exportPackage(source, {}));
    (pkg as unknown as { site: Record<string, unknown> }).site = { name: 'Ember & Oak', locales: ['en', 'fr'], color_scheme: 'warm' };

    const report = await importPackage(target, pkg);

    expect(report.warnings.join(' ')).toMatch(/Ignored unknown site setting "color_scheme"/);
    expect(report.created.pages).toBe(2);
  });

  it('still rejects invalid site settings values', async () => {
    const pkg = await exportPackage(source, {});
    (pkg as unknown as { site: Record<string, unknown> }).site = { base_url: 'not a url' };
    await expect(importPackage(target, pkg)).rejects.toMatchObject({ status: 422 });
  });

  it('rejects something that is not a Loomwork package', async () => {
    const error = await importPackage(target, { format: 'nope' } as never).catch((e) => e);
    expect(error).toMatchObject({ status: 422 });
    expect(JSON.stringify(error.details)).toMatch(/Not a Loomwork package/);
  });

  it('imports an item that has a published version and unpublished changes in the same language', async () => {
    const home = await prisma.page.findFirstOrThrow({ where: { organizationId: source, slug: 'home' } });
    await prisma.pageVersion.create({ data: { pageId: home.id, locale: 'en', versionNumber: 2, status: 'DRAFT', title: 'Home, being edited', fields: { headline: 'Soon' }, isDraft: true } });
    const post = await prisma.post.findFirstOrThrow({ where: { organizationId: source } });
    await prisma.postVersion.create({ data: { postId: post.id, locale: 'en', versionNumber: 2, status: 'DRAFT', title: 'Cold brew, edited', body: '<p>New</p>', isDraft: true } });
    const item = await prisma.collectionItem.findFirstOrThrow({ where: { organizationId: source, numericId: 1 } });
    await prisma.collectionItemVersion.create({ data: { collectionItemId: item.id, locale: 'en', versionNumber: 2, status: 'DRAFT', fields: { question: 'Q1, edited' }, isDraft: true } });

    await importPackage(target, await exportPackage(source, { includeMedia: 'inline' }));
    const versions = await prisma.pageVersion.findMany({ where: { page: { organizationId: target, slug: 'home' }, locale: 'en' }, orderBy: { versionNumber: 'asc' } });
    expect(versions.map((v) => [v.versionNumber, v.isDraft, v.title])).toEqual([[1, false, 'Home'], [2, true, 'Home, being edited']]);
    expect(await prisma.postVersion.count({ where: { post: { organizationId: target } } })).toBe(2);

    // And a restore of the same environment, where every item is created again
    await importPackage(source, await exportPackage(source, { includeMedia: 'inline' }), { mode: 'replace' });
    expect(await prisma.pageVersion.count({ where: { page: { organizationId: source, slug: 'home' }, locale: 'en' } })).toBe(2);
  });

  describe('checksums (spec 064)', () => {
    /** What a file goes through between export and import. */
    const fromFile = <T>(v: T): T => JSON.parse(JSON.stringify(v)) as T;
    // Media URLs differ after an import (re-uploaded into the target's storage)
    const norm = (v: unknown) => JSON.parse(JSON.stringify(v).replaceAll(/http:\/\/blob\.test\/media\/[^"\\<]+/g, 'MEDIA'));

    it('an export verifies, also after a round trip through a file, and the import report says it was checked', async () => {
      const pkg = fromFile(await exportPackage(source, { includeMedia: 'inline' }));
      expect(verifyPackage(pkg)).toMatchObject({ ok: true, verifiable: true, damaged: [], media: { damaged: [] } });
      expect(pkg.manifest!.source.slug).toBe('source');
      const report = await importPackage(target, pkg);
      expect(report.verification).toMatchObject({ ok: true });
      expect(norm(await snapshot(target))).toEqual(norm(await snapshot(source)));
    });

    it('refuses a damaged package and changes nothing', async () => {
      const pkg = fromFile(await exportPackage(source, { includeMedia: 'inline' }));
      pkg.pages[0]!.versions[0]!.title = 'Changed in the file';
      const before = await snapshot(target);
      await expect(importPackage(target, pkg)).rejects.toMatchObject({ status: 422, code: 'PACKAGE_DAMAGED' });
      await expect(importPackage(target, pkg, { dryRun: true })).rejects.toMatchObject({ code: 'PACKAGE_DAMAGED' });
      expect(await snapshot(target)).toEqual(before);
    });

    it('with the override, the damaged section is left out whole and the rest is imported', async () => {
      const pkg = fromFile(await exportPackage(source, { includeMedia: 'inline' }));
      pkg.posts[0]!.versions[0]!.title = 'Changed in the file';
      const report = await importPackage(target, pkg, { allowDamaged: true });
      expect(report.verification).toMatchObject({ ok: false, damaged: ['posts'] });
      expect(report.warnings.join(' ')).toMatch(/Skipped "posts"/);
      const after = await snapshot(target);
      expect(after.posts).toEqual([]);
      expect(norm(after.pages)).toEqual(norm((await snapshot(source)).pages));
    });

    it('a damaged media file is left out, with the override; without it nothing is imported', async () => {
      const pkg = fromFile(await exportPackage(source, { includeMedia: 'inline' }));
      const file = pkg.media.find((m) => m.data)!;
      file.data = Buffer.from('not the file that was exported').toString('base64');
      await expect(importPackage(target, pkg)).rejects.toMatchObject({ code: 'PACKAGE_DAMAGED' });
      const report = await importPackage(target, pkg, { allowDamaged: true });
      expect(report.warnings.join(' ')).toContain(`Skipped media file "${file.filename}"`);
      expect((await snapshot(target)).media).toBe((await snapshot(source)).media - 1);
    });

    it('a package without a manifest (version 1, or edited by hand) is imported unchecked, as before', async () => {
      const pkg = unsealPackage(fromFile(await exportPackage(source, { includeMedia: 'inline' })));
      pkg.pages[0]!.versions[0]!.title = 'Edited by hand';
      const report = await importPackage(target, pkg);
      expect(report.verification).toBeUndefined();
      expect((await snapshot(target)).pages[0]!.versions[0]!.title).toBe('Edited by hand');
    });

    it('a stored backup verifies and restores; a version 2 package with its manifest removed is refused', async () => {
      const backup = await createBackup(source, { includeMedia: true });
      const stored = await getBackupPackage(source, backup.id);
      expect(verifyPackage(stored)).toMatchObject({ ok: true, verifiable: true });
      const report = await restoreBackup(source, backup.id, { dryRun: true });
      expect(report.verification).toMatchObject({ ok: true });

      const stripped = { ...fromFile(stored) };
      delete stripped.manifest;
      await expect(importPackage(target, stripped)).rejects.toMatchObject({ code: 'PACKAGE_DAMAGED' });
      await expect(importPackage(target, stripped, { allowDamaged: true })).rejects.toMatchObject({ status: 422 });
    });
  });
});

