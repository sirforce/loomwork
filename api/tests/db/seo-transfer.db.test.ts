/**
 * Spec 039 additions to the spec 050 package: versions[].seo, site and redirects.
 */
import { describe, it, expect, beforeEach } from 'vitest';
import { prisma } from '../../src/shared/database/client.js';
import { resetStorageDriver } from '../../src/shared/storage/index.js';
import { exportPackage } from '../../src/modules/transfer/export.service.js';
// These tests edit packages by hand, which only a package without a manifest allows (spec 064)
import { unsealPackage } from '../../src/modules/transfer/manifest.js';
import { importPackage } from '../../src/modules/transfer/import.service.js';
import { createOrganization, memoryStorage, seedRichContent } from './fixtures.js';

describe('SEO in packages (database)', () => {
  let source: string;
  let target: string;
  let heroUrl: string;

  beforeEach(async () => {
    const storage = memoryStorage();
    resetStorageDriver(storage.driver);
    source = (await createOrganization('source')).id;
    target = (await createOrganization('target')).id;
    ({ heroUrl } = await seedRichContent(source, storage));

    await prisma.pageVersion.updateMany({ where: { page: { organizationId: source, slug: 'home' }, locale: 'en' }, data: { seo: { title: 'Home | Ember', og_image: heroUrl, faq: [{ question: 'Q', answer: 'A' }] } } });
    await prisma.postVersion.updateMany({ where: { post: { organizationId: source } }, data: { seo: { answer: 'Steep cold.' } } });
    await prisma.collectionItemVersion.updateMany({ where: { collectionItem: { organizationId: source, numericId: 1 } }, data: { seo: { noindex: true } } });
    await prisma.organization.update({
      where: { id: source },
      data: { settings: { site: { name: 'Ember', base_url: 'https://source.example', default_og_image: heroUrl } } },
    });
    await prisma.redirect.createMany({ data: [
      { organizationId: source, from: '/old', to: '/home', status: 301 },
      { organizationId: source, from: '/gone', to: '', status: 410 },
    ] });
  });

  it('exports seo, site settings and redirects', async () => {
    const pkg = unsealPackage(await exportPackage(source, {}));
    expect(pkg.pages.find((p) => p.slug === 'home')!.versions.find((v) => v.locale === 'en')!.seo).toMatchObject({ title: 'Home | Ember' });
    expect(pkg.posts[0]!.versions[0]!.seo).toEqual({ answer: 'Steep cold.' });
    expect(pkg.collection_items.find((i) => i.ref === 1)!.versions[0]!.seo).toEqual({ noindex: true });
    expect(pkg.site).toMatchObject({ name: 'Ember', base_url: 'https://source.example' });
    expect(pkg.redirects).toEqual([
      { from: '/gone', to: '', status: 410 },
      { from: '/old', to: '/home', status: 301 },
    ]);
  });

  it('round-trips seo, rewriting media URLs inside it', async () => {
    const pkg = unsealPackage(await exportPackage(source, { includeMedia: 'inline' }));
    const report = await importPackage(target, pkg);
    expect(report.created.redirects).toBe(2);

    const media = await prisma.media.findFirstOrThrow({ where: { organizationId: target } });
    const home = await prisma.pageVersion.findFirstOrThrow({ where: { page: { organizationId: target, slug: 'home' }, locale: 'en' } });
    expect(home.seo).toEqual({ title: 'Home | Ember', og_image: media.url, faq: [{ question: 'Q', answer: 'A' }] });
    expect((await prisma.postVersion.findFirstOrThrow({ where: { post: { organizationId: target } } })).seo).toEqual({ answer: 'Steep cold.' });
    const items = await prisma.collectionItemVersion.findMany({ where: { collectionItem: { organizationId: target } }, orderBy: { collectionItem: { numericId: 'asc' } } });
    expect(items.map((v) => v.seo)).toEqual([{ noindex: true }, null]);

    const site = ((await prisma.organization.findUniqueOrThrow({ where: { id: target } })).settings as { site: Record<string, unknown> }).site;
    expect(site).toEqual({ name: 'Ember', base_url: 'https://source.example', default_og_image: media.url });
    const redirects = await prisma.redirect.findMany({ where: { organizationId: target }, orderBy: { from: 'asc' } });
    expect(redirects.map((r) => [r.from, r.to, r.status])).toEqual([['/gone', '', 410], ['/old', '/home', 301]]);
  });

  it('merges site settings without overwriting the target base_url, keeping other settings', async () => {
    await prisma.organization.update({
      where: { id: target },
      data: { settings: { locales: ['en', 'fr'], site: { base_url: 'https://staging.example', noindex: true, twitter_site: '@t' } } },
    });
    await importPackage(target, unsealPackage(await exportPackage(source, {})));
    const settings = (await prisma.organization.findUniqueOrThrow({ where: { id: target } })).settings as Record<string, unknown>;
    expect(settings.locales).toEqual(['en', 'fr']);
    expect(settings.site).toMatchObject({ name: 'Ember', base_url: 'https://staging.example', noindex: true, twitter_site: '@t' });
  });

  it('updates existing redirects on merge and leaves them on skip_existing', async () => {
    await prisma.redirect.create({ data: { organizationId: target, from: '/old', to: '/elsewhere', status: 302 } });
    const pkg = unsealPackage(await exportPackage(source, {}));

    const skipped = await importPackage(target, pkg, { mode: 'skip_existing' });
    expect(skipped.skipped.redirects).toBe(1);
    expect((await prisma.redirect.findFirstOrThrow({ where: { organizationId: target, from: '/old' } })).to).toBe('/elsewhere');

    const merged = await importPackage(target, pkg, { mode: 'merge' });
    expect(merged.updated.redirects).toBe(2); // /old, and /gone created by the first import
    expect((await prisma.redirect.findFirstOrThrow({ where: { organizationId: target, from: '/old' } })).to).toBe('/home');
  });

  it('selection exports leave site and redirects out unless asked for', async () => {
    const pkg = unsealPackage(await exportPackage(source, { items: ['post:cold-brew'] }));
    expect(pkg.site).toBeUndefined();
    expect(pkg.redirects).toEqual([]);
    const withRedirects = unsealPackage(await exportPackage(source, { items: ['redirects'] }));
    expect(withRedirects.redirects).toHaveLength(2);
  });

  it('still imports packages made before spec 039', async () => {
    const pkg = unsealPackage(await exportPackage(source, {})) as unknown as Record<string, unknown>;
    delete pkg.site;
    delete pkg.redirects;
    for (const p of pkg.pages as Array<{ versions: Array<Record<string, unknown>> }>) for (const v of p.versions) delete v.seo;
    const report = await importPackage(target, pkg as never);
    expect(report.created.pages).toBe(2);
    expect(await prisma.redirect.count({ where: { organizationId: target } })).toBe(0);
  });
});
