/**
 * Spec 064 §7.5: granular restore. A backup can be browsed (by kind, searched, filtered by how each item compares
 * with the environment now) and any number of single items restored from it, without touching anything else.
 */
import { describe, it, expect, beforeEach } from 'vitest';
import { prisma } from '../../src/shared/database/client.js';
import { resetStorageDriver } from '../../src/shared/storage/index.js';
import { createBackup, getBackupPackage, restoreBackup } from '../../src/modules/transfer/backup.service.js';
import { packageContents, pickFromPackage } from '../../src/modules/transfer/contents.js';
import { createOrganization, memoryStorage, seedRichContent } from './fixtures.js';

describe('granular restore (database)', () => {
  let org: string;
  let backupId: string;

  beforeEach(async () => {
    const storage = memoryStorage();
    resetStorageDriver(storage.driver);
    org = (await createOrganization('source')).id;
    await seedRichContent(org, storage);
    await prisma.form.create({ data: { organizationId: org, key: 'contact', name: 'Contact us' } });
    backupId = (await createBackup(org, { includeMedia: true })).id;

    // After the backup: one page edited, one deleted, one added; a post untouched
    const home = await prisma.page.findFirstOrThrow({ where: { organizationId: org, slug: 'home' } });
    await prisma.pageVersion.updateMany({ where: { pageId: home.id, locale: 'en' }, data: { title: 'Home, edited by mistake' } });
    await prisma.page.deleteMany({ where: { organizationId: org, slug: 'about' } });
    await prisma.page.create({ data: { organizationId: org, slug: 'made-later', status: 'DRAFT', versions: { create: [{ locale: 'en', versionNumber: 1, title: 'Made later', fields: {}, isDraft: true }] } } });
    await prisma.collectionItem.deleteMany({ where: { organizationId: org, numericId: 2 } });
  });

  const contents = async (query: Parameters<typeof packageContents>[2] = {}) => packageContents(org, await getBackupPackage(org, backupId), query);

  describe('browsing a backup', () => {
    it('counts every kind, and how many items of each differ from the environment now', async () => {
      const { kinds } = await contents();
      const of = (k: string) => kinds.find((x) => x.kind === k)!;
      expect(of('pages')).toMatchObject({ total: 2, missing: 1, different: 1, same: 0 });
      expect(of('posts')).toMatchObject({ total: 1, same: 1 });
      expect(of('collection_items')).toMatchObject({ total: 2, missing: 1, same: 1 });
      expect(of('media')).toMatchObject({ total: 1, same: 1 });
      expect(of('forms')).toMatchObject({ total: 1, same: 1 });
    });

    it('lists the items of a kind with a selector, a title and how each compares', async () => {
      const { items, total } = await contents({ kind: 'pages' });
      expect(total).toBe(2);
      expect(items).toEqual([
        { selector: 'page:landing-page/about', kind: 'pages', title: 'About', detail: 'landing-page · about', status: 'draft', state: 'missing' },
        { selector: 'page:landing-page/home', kind: 'pages', title: 'Home', detail: 'landing-page · home', status: 'published', state: 'different' },
      ]);
      expect((await contents({ kind: 'collection_items' })).items.map((i) => [i.selector, i.title, i.state])).toEqual([
        ['collection_item:faq/1', 'Q1', 'same'],
        ['collection_item:faq/2', 'Q2', 'missing'],
      ]);
    });

    it('searches and filters by state, and pages through large kinds', async () => {
      expect((await contents({ kind: 'pages', q: 'abo' })).items.map((i) => i.selector)).toEqual(['page:landing-page/about']);
      expect((await contents({ kind: 'pages', state: 'different' })).items.map((i) => i.selector)).toEqual(['page:landing-page/home']);
      expect((await contents({ q: 'q2' })).items.map((i) => i.selector)).toEqual(['collection_item:faq/2']);
      const first = await contents({ kind: 'pages', limit: 1 });
      expect(first).toMatchObject({ total: 2, offset: 0, limit: 1 });
      expect((await contents({ kind: 'pages', limit: 1, offset: 1 })).items[0]!.selector).not.toBe(first.items[0]!.selector);
    });

    it('gives every selector that matches a filter, for "select all"', async () => {
      const all = await contents({ state: 'missing', selectorsOnly: true });
      expect(all.selectors!.sort()).toEqual(['collection_item:faq/2', 'page:landing-page/about']);
      expect(all.items).toEqual([]);
    });
  });

  describe('restoring picked items', () => {
    it('brings back exactly what was picked, with what it needs, and leaves everything else as it is', async () => {
      const report = await restoreBackup(org, backupId, { items: ['page:landing-page/about', 'page:landing-page/home'] });
      expect(report).toMatchObject({ mode: 'merge', created: expect.objectContaining({ pages: 1 }), updated: expect.objectContaining({ pages: 1 }) });
      expect(report.safety_backup).toBeUndefined();
      expect(Object.values(report.deleted).every((n) => n === 0)).toBe(true);

      const pages = await prisma.page.findMany({ where: { organizationId: org, deletedAt: null }, orderBy: { slug: 'asc' } });
      expect(pages.map((p) => p.slug)).toEqual(['about', 'home', 'made-later']);
      // The edited page is set back as a new version: the mistake stays in its history
      const versions = await prisma.pageVersion.findMany({ where: { page: { organizationId: org, slug: 'home' }, locale: 'en' }, orderBy: { versionNumber: 'asc' } });
      expect(versions.map((v) => v.title)).toEqual(['Home, edited by mistake', 'Home']);
      // Not picked: still missing
      expect(await prisma.collectionItem.count({ where: { organizationId: org } })).toBe(1);
      expect((await contents({ kind: 'pages' })).items.map((i) => i.state)).toEqual(['same', 'same']);
    });

    it('a deleted collection item comes back under its own number', async () => {
      await restoreBackup(org, backupId, { items: ['collection_item:faq/2'] });
      const items = await prisma.collectionItem.findMany({ where: { organizationId: org }, orderBy: { numericId: 'asc' } });
      expect(items.map((i) => i.numericId)).toEqual([1, 2]);
    });

    it('a preview changes nothing', async () => {
      const report = await restoreBackup(org, backupId, { items: ['page:landing-page/about'], dryRun: true });
      expect(report).toMatchObject({ dry_run: true, created: expect.objectContaining({ pages: 1 }) });
      expect(await prisma.page.count({ where: { organizationId: org, slug: 'about' } })).toBe(0);
    });

    it('picking is never a Replace, and an item the backup does not have is refused', async () => {
      await expect(restoreBackup(org, backupId, { items: ['page:landing-page/about'], mode: 'replace' })).rejects.toMatchObject({ status: 422 });
      await expect(restoreBackup(org, backupId, { items: ['page:landing-page/no-such-page'] })).rejects.toMatchObject({ status: 422 });
      await expect(restoreBackup(org, backupId, { items: [] })).rejects.toMatchObject({ status: 422 });
    });

    it('takes what the picked items depend on, and nothing more', async () => {
      const picked = pickFromPackage(await getBackupPackage(org, backupId), ['post:cold-brew']);
      expect(picked.posts.map((p) => p.slug)).toEqual(['cold-brew']);
      expect(picked.authors.map((a) => a.slug)).toEqual(['jane']);
      expect(picked.categories.map((c) => c.slug)).toEqual(['guides']);
      expect(picked.tags.map((t) => t.slug)).toEqual(['coffee']);
      expect(picked.media.map((m) => m.filename)).toEqual(['hero.png']);
      expect(picked.pages).toEqual([]);
      expect(picked).not.toHaveProperty('settings');
      expect(picked).not.toHaveProperty('integrations');
      expect(picked).not.toHaveProperty('encrypted');
    });
  });
});
