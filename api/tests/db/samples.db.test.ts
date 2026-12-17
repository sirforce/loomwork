/**
 * The sample content packs (samples/, built with `pnpm samples:build`) import
 * cleanly: no warnings, every item created, media re-uploaded and every
 * placeholder URL rewritten. Skipped when no packs have been built.
 */
import { describe, it, expect, beforeEach } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { prisma } from '../../src/shared/database/client.js';
import { resetStorageDriver } from '../../src/shared/storage/index.js';
import { importPackage } from '../../src/modules/transfer/import.service.js';
import type { LoomworkPackage } from '../../src/modules/transfer/package.types.js';
import { createOrganization, memoryStorage } from './fixtures.js';

const DIST = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../../samples/dist');
const PLACEHOLDER = 'https://samples.loomwork.local/';
const packs = fs.existsSync(DIST) ? fs.readdirSync(DIST).filter((f) => f.endsWith('.loomwork.json')).sort() : [];

describe.skipIf(packs.length === 0)('sample content packs (database)', () => {
  let storage: ReturnType<typeof memoryStorage>;

  beforeEach(() => {
    storage = memoryStorage();
    resetStorageDriver(storage.driver);
  });

  for (const file of packs) {
    it(`imports ${file} with no warnings`, { timeout: 180_000 }, async () => {
      const pkg = JSON.parse(fs.readFileSync(path.join(DIST, file), 'utf8')) as LoomworkPackage;
      const org = await createOrganization(file.replace('.loomwork.json', ''));

      const dry = await importPackage(org.id, pkg, { dryRun: true });
      expect(dry.warnings).toEqual([]);
      expect(await prisma.page.count({ where: { organizationId: org.id } })).toBe(0);

      const report = await importPackage(org.id, pkg);
      expect(report.warnings).toEqual([]);
      expect(report.created).toEqual({
        page_types: pkg.page_types.length,
        collections: pkg.collections.length,
        authors: pkg.authors.length,
        categories: pkg.categories.length,
        tags: pkg.tags.length,
        pages: pkg.pages.length,
        posts: pkg.posts.length,
        collection_items: pkg.collection_items.length,
        media: pkg.media.length,
        redirects: (pkg as { redirects?: unknown[] }).redirects?.length ?? 0,
        forms: (pkg as { forms?: unknown[] }).forms?.length ?? 0,
      });

      // Every file was uploaded, and no content still points at a placeholder URL
      expect(storage.files.size).toBe(pkg.media.length);
      const [pages, posts, items, authors] = await Promise.all([
        prisma.pageVersion.findMany({ where: { page: { organizationId: org.id } }, select: { fields: true } }),
        prisma.postVersion.findMany({ where: { post: { organizationId: org.id } }, select: { body: true, featuredImage: true } }),
        prisma.collectionItemVersion.findMany({ where: { collectionItem: { organizationId: org.id } }, select: { fields: true } }),
        prisma.author.findMany({ where: { organizationId: org.id }, select: { profileImage: true } }),
      ]);
      expect(JSON.stringify([pages, posts, items, authors])).not.toContain(PLACEHOLDER);

      // Posts keep their taxonomy; localized versions arrive
      const linked = await prisma.postCategory.count({ where: { post: { organizationId: org.id } } });
      expect(linked).toBe(pkg.posts.reduce((n, p) => n + p.categories.length, 0));
      const locales = new Set(pkg.pages.flatMap((p) => p.versions.map((v) => v.locale)));
      for (const locale of locales) {
        expect(await prisma.pageVersion.count({ where: { page: { organizationId: org.id }, locale } })).toBeGreaterThan(0);
      }

      // Top-level collection references point at imported items
      const numericIds = new Set(
        (await prisma.collectionItem.findMany({ where: { organizationId: org.id }, select: { numericId: true } })).map((i) => i.numericId)
      );
      for (const c of pkg.collections) {
        const refKeys = ((c.schema as { fields?: Array<{ key: string; type: string; reference_type?: string }> }).fields ?? [])
          .filter((f) => f.type === 'reference' && f.reference_type === 'collection')
          .map((f) => f.key);
        for (const item of pkg.collection_items.filter((i) => i.collection === c.key)) {
          for (const key of refKeys) {
            const v = item.versions[0]?.fields[key];
            for (const id of Array.isArray(v) ? v : v === undefined || v === null ? [] : [v]) expect(numericIds.has(id as number)).toBe(true);
          }
        }
      }

      // Importing again merges: everything is updated, nothing new is created
      const again = await importPackage(org.id, pkg, { mode: 'merge' });
      expect(again.warnings).toEqual([]);
      expect(again.created.pages + again.created.posts).toBe(0);
      expect(again.updated.pages).toBe(pkg.pages.length);
    });
  }
});
