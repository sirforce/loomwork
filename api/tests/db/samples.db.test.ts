/**
 * The sample content packs (samples/, built with `pnpm samples:build`) import
 * cleanly: no warnings, every item created, media re-uploaded and every
 * placeholder URL rewritten, and a second import adds nothing. Skipped when no packs have been built.
 */
import { describe, it, expect, beforeAll, afterAll, beforeEach } from 'vitest';
import type { FastifyInstance } from 'fastify';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { prisma } from '../../src/shared/database/client.js';
import { resetStorageDriver } from '../../src/shared/storage/index.js';
import { importPackage } from '../../src/modules/transfer/import.service.js';
import { listComponents } from '../../src/modules/content-model/components.js';
import type { LoomworkPackage } from '../../src/modules/transfer/package.types.js';
import { buildApp } from '../../src/app.js';
import { createAccessFixture, createOrganization, memoryStorage, type AccessFixture } from './fixtures.js';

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

      // No two page types of a set define one component differently (spec 079): the library has one definition each
      const library = await listComponents(org.id);
      expect(library.length).toBeGreaterThan(0);
      expect(library.filter((c) => c.differs_in.length).map((c) => `${c.key} differs in ${c.differs_in.join(', ')}`)).toEqual([]);

      // Importing again merges: everything is updated, nothing new is created. Media (placeholder addresses) and
      // items of a collection without a `slug` field are found again by the origin keys the build gives them
      const again = await importPackage(org.id, pkg, { mode: 'merge' });
      expect(again.warnings).toEqual([]);
      expect(Object.entries(again.created).filter(([, n]) => n > 0)).toEqual([]);
      expect(again.updated.pages).toBe(pkg.pages.length);
      expect(again.updated.collection_items).toBe(pkg.collection_items.length);
      expect(storage.files.size).toBe(pkg.media.length);
      expect(await prisma.media.count({ where: { organizationId: org.id, deletedAt: null } })).toBe(pkg.media.length);
      expect(await prisma.collectionItem.count({ where: { organizationId: org.id, deletedAt: null } })).toBe(pkg.collection_items.length);
      // And the content still points at files that are there
      const urls = new Set((await prisma.media.findMany({ where: { organizationId: org.id }, select: { url: true } })).map((m) => m.url));
      const stored = JSON.stringify(await prisma.pageVersion.findMany({ where: { page: { organizationId: org.id } }, select: { fields: true } }));
      const used = [...new Set(stored.match(/http:\/\/blob\.test\/media\/[^"\\ )?#]+/g) ?? [])];
      expect(used.length).toBeGreaterThan(0);
      expect(used.filter((u) => !urls.has(u))).toEqual([]);
    });
  }
});

/**
 * The way `pnpm samples:load` and the Admin UI's gallery load a set: one POST to /v2/admin/import/ over a socket
 * with the environment's write key (the largest package is about 28 MiB, under the 64 MiB limit). What arrives can
 * be read with a read key and saved again as it is: nothing in a set is refused by its own types (spec 079).
 */
describe.skipIf(packs.length === 0)('sample content packs over HTTP (database)', () => {
  let app: FastifyInstance;
  let origin: string;
  let fx: AccessFixture;

  beforeAll(async () => {
    app = await buildApp({ logger: false });
    origin = await app.listen({ port: 0, host: '127.0.0.1' });
  });
  afterAll(async () => app.close());
  beforeEach(async () => {
    resetStorageDriver(memoryStorage().driver);
    fx = await createAccessFixture();
    // The fixture's own types would collide with the samples'
    const where = { organizationId: fx.env.aDev.id };
    await prisma.page.deleteMany({ where });
    await prisma.collectionItem.deleteMany({ where });
    await prisma.pageType.deleteMany({ where });
    await prisma.collection.deleteMany({ where });
    await prisma.component.deleteMany({ where });
  });

  const send = async (method: string, url: string, body: unknown) => {
    const res = await fetch(origin + url, { method, headers: { ...fx.bearer(fx.env.aDev.write), 'content-type': 'application/json' }, body: JSON.stringify(body) });
    const text = await res.text();
    return { status: res.status, text, data: res.ok ? (JSON.parse(text) as { data?: { warnings: string[]; created: Record<string, number> } }).data : undefined };
  };

  for (const file of packs) {
    it(`${file}: loads with a write key, reads with a read key, and saves again unchanged`, { timeout: 180_000 }, async () => {
      const org = fx.env.aDev.id;
      const pkg = JSON.parse(fs.readFileSync(path.join(DIST, file), 'utf8')) as LoomworkPackage;

      const dry = await send('POST', '/v2/admin/import/', { package: pkg, mode: 'merge', dry_run: true });
      expect(dry.status, dry.text.slice(0, 600)).toBe(200);
      expect(dry.data!.warnings).toEqual([]);
      const imported = await send('POST', '/v2/admin/import/', { package: pkg, mode: 'merge' });
      expect(imported.status, imported.text.slice(0, 600)).toBe(200);
      expect(imported.data!.warnings).toEqual([]);
      expect(imported.data!.created).toMatchObject({ pages: pkg.pages.length, collection_items: pkg.collection_items.length, media: pkg.media.length });

      // Delivery, as a site asks: every published page of a type, every collection
      const read = `auth_token=${fx.env.aDev.read}`;
      const failed: string[] = [];
      const pages = await prisma.page.findMany({
        where: { organizationId: org, status: 'PUBLISHED', pageTypeId: { not: null } },
        select: { slug: true, pageType: { select: { slug: true } }, versions: { orderBy: { versionNumber: 'desc' } } },
      });
      expect(pages.length).toBeGreaterThan(0);
      for (const p of pages) {
        const res = await app.inject({ method: 'GET', url: `/v2/pages/${p.pageType!.slug}/${p.slug}/?levels=2&${read}` });
        if (res.statusCode !== 200) failed.push(`${p.pageType!.slug}/${p.slug}: ${res.statusCode}`);
      }
      for (const c of pkg.collections) {
        const res = await app.inject({ method: 'GET', url: `/v2/content/${c.key}/?levels=2&page_size=100&${read}` });
        if (res.statusCode !== 200) failed.push(`collection ${c.key}: ${res.statusCode}`);
      }
      expect(failed).toEqual([]);

      // An editor who opens a sample page or item and saves it is not refused
      const refused: string[] = [];
      for (const p of pages) {
        for (const locale of new Set(p.versions.map((v) => v.locale))) {
          const v = p.versions.find((x) => x.locale === locale)!;
          const res = await send('PATCH', `/v2/pages/${p.pageType!.slug}/${p.slug}/`, { status: 'published', locale, fields: { title: v.title, ...(v.fields as object) } });
          if (res.status !== 202) refused.push(`page ${p.slug} ${locale}: ${res.status} ${res.text.slice(0, 300)}`);
        }
      }
      const items = await prisma.collectionItem.findMany({
        where: { organizationId: org, status: 'PUBLISHED' },
        select: { numericId: true, collection: { select: { key: true } }, versions: { orderBy: { versionNumber: 'desc' } } },
      });
      for (const i of items) {
        for (const locale of new Set(i.versions.map((v) => v.locale))) {
          const v = i.versions.find((x) => x.locale === locale)!;
          const res = await send('PATCH', `/v2/content/${i.collection.key}/${i.numericId}/`, { status: 'published', locale, fields: v.fields });
          if (res.status !== 202) refused.push(`item ${i.collection.key}/${i.numericId} ${locale}: ${res.status} ${res.text.slice(0, 300)}`);
        }
      }
      expect(refused).toEqual([]);
    });
  }
});
