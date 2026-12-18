/**
 * Import mode `update_media`: refresh the files of media that already exist in an environment (matched by file
 * name) from a package, and point every reference at the new files, leaving all other content alone. Used to swap
 * sample photos on live demo sites without re-importing their content (form entries and edits stay).
 */
import { describe, it, expect, beforeEach, vi } from 'vitest';

const { add } = vi.hoisted(() => ({ add: vi.fn(async () => ({})) }));
vi.mock('../../src/jobs/webhooks/webhook.queue.js', () => ({ getWebhookQueue: () => ({ add }) }));

import { prisma } from '../../src/shared/database/client.js';
import { resetStorageDriver } from '../../src/shared/storage/index.js';
import { exportPackage } from '../../src/modules/transfer/export.service.js';
// These tests edit packages by hand, which only a package without a manifest allows (spec 064)
import { unsealPackage } from '../../src/modules/transfer/manifest.js';
import { importPackage } from '../../src/modules/transfer/import.service.js';
import { saveSite } from '../../src/modules/seo/site.service.js';
import type { LoomworkPackage } from '../../src/modules/transfer/package.types.js';
import { createOrganization, memoryStorage, seedRichContent, TINY_PNG } from './fixtures.js';

/** Distinct PNG bodies so update_media can tell "same file" from "changed photo". */
const LOGO_PNG = Buffer.concat([TINY_PNG, Buffer.from('LOGO')]);
const NEW_PHOTO_PNG = Buffer.concat([TINY_PNG, Buffer.from('NEWPHOTO')]);

/** Every version of every content row, for "nothing else changed" checks. */
async function versions(organizationId: string) {
  const pages = await prisma.pageVersion.findMany({ where: { page: { organizationId } }, orderBy: [{ pageId: 'asc' }, { locale: 'asc' }, { versionNumber: 'asc' }] });
  const posts = await prisma.postVersion.findMany({ where: { post: { organizationId } }, orderBy: [{ postId: 'asc' }, { versionNumber: 'asc' }] });
  const items = await prisma.collectionItemVersion.findMany({ where: { collectionItem: { organizationId } }, orderBy: [{ collectionItemId: 'asc' }, { versionNumber: 'asc' }] });
  return { pages, posts, items };
}

describe('import mode update_media (database)', () => {
  let storage: ReturnType<typeof memoryStorage>;
  let target: string;
  let pkg: LoomworkPackage;
  let oldUrl: string;

  beforeEach(async () => {
    add.mockClear();
    storage = memoryStorage();
    resetStorageDriver(storage.driver);
    const source = (await createOrganization('source')).id;
    target = (await createOrganization('target')).id;
    await seedRichContent(source, storage);
    // A second media item that doesn't change
    const logoKey = `${source}/uploads/logo.png`;
    storage.files.set(logoKey, { body: Buffer.from(LOGO_PNG), contentType: 'image/png' });
    await prisma.media.create({
      data: {
        organizationId: source,
        filename: 'logo.png',
        mimeType: 'image/png',
        size: LOGO_PNG.length,
        url: storage.driver.publicUrl(logoKey),
        storageKey: logoKey,
      },
    });

    pkg = unsealPackage(await exportPackage(source, { includeMedia: 'inline' }));
    // The environment as provisioned from the package, plus things that happened since
    await importPackage(target, pkg);
    oldUrl = (await prisma.media.findFirstOrThrow({ where: { organizationId: target, filename: 'hero.png' } })).url;
    await saveSite(target, { name: 'Target', default_og_image: oldUrl } as never);
    await prisma.webhook.create({ data: { organizationId: target, name: 'Revalidate', url: 'https://site.example/api/revalidate', events: ['PAGE_ALL', 'POST_ALL', 'COLLECTION_ITEM_ALL'], isActive: true } });
    add.mockClear();
  });

  /** The package with hero.png replaced by a new photo and its credit. */
  function updated(): LoomworkPackage {
    const next = structuredClone(pkg);
    const hero = next.media.find((m) => m.filename === 'hero.png')!;
    hero.data = NEW_PHOTO_PNG.toString('base64');
    hero.size = NEW_PHOTO_PNG.length;
    hero.width = 900;
    hero.height = 1200;
    hero.credit = 'Photo: Ada Example (CC0 1.0), via Wikimedia Commons';
    hero.creator = 'Ada Example';
    hero.acquire_license_page = 'https://commons.wikimedia.org/wiki/File:Example.jpg';
    hero.metadata = { alt: 'A new photo' };
    // Content edits in the package must NOT be applied by this mode
    next.pages[0]!.versions[0]!.title = 'Changed in the package';
    return next;
  }

  it('uploads the changed file, updates the media item and rewrites every reference in place', async () => {
    const before = await versions(target);
    const report = await importPackage(target, updated(), { mode: 'update_media' });

    expect(report.mode).toBe('update_media');
    expect(report.updated.media).toBe(1);
    expect(report.skipped.media).toBe(1); // logo.png is unchanged
    expect(report.created.media).toBe(0);

    const hero = await prisma.media.findFirstOrThrow({ where: { organizationId: target, filename: 'hero.png' } });
    expect(hero.url).not.toBe(oldUrl);
    expect(storage.files.get(hero.storageKey)?.body.equals(NEW_PHOTO_PNG)).toBe(true);
    expect(hero).toMatchObject({
      size: NEW_PHOTO_PNG.length,
      width: 900,
      height: 1200,
      creator: 'Ada Example',
      credit: 'Photo: Ada Example (CC0 1.0), via Wikimedia Commons',
      acquireLicensePage: 'https://commons.wikimedia.org/wiki/File:Example.jpg',
    });
    expect(hero.metadata).toEqual({ alt: 'A new photo' });
    // The old file stays: order history, backups and caches may still point at it
    expect([...storage.files.values()].some((f) => f.body.equals(TINY_PNG))).toBe(true);
    expect(await prisma.media.count({ where: { organizationId: target } })).toBe(2);

    // Every reference now points at the new file: page fields (both locales), post body and featured image,
    // author photo, site settings
    const after = await versions(target);
    const all = JSON.stringify(after);
    expect(all).not.toContain(oldUrl);
    expect(all).toContain(hero.url);
    expect((await prisma.author.findFirstOrThrow({ where: { organizationId: target } })).profileImage).toBe(hero.url);
    const org = await prisma.organization.findUniqueOrThrow({ where: { id: target } });
    expect(JSON.stringify(org.settings)).toContain(hero.url);
    expect(JSON.stringify(org.settings)).not.toContain(oldUrl);
    expect(report.updated.pages).toBe(1);
    expect(report.updated.posts).toBe(1);
    expect(report.updated.authors).toBe(1);

    // Nothing else changed: same versions (no new ones), same titles, other fields untouched
    const norm = (v: unknown) => JSON.parse(JSON.stringify(v).split(hero.url).join(oldUrl).replace(/"updatedAt":"[^"]+",?/g, ''));
    expect(norm(after)).toEqual(norm(before));
    expect(after.pages.map((v) => v.title)).not.toContain('Changed in the package');
  });

  it('tells the sites to revalidate the content it touched', async () => {
    await importPackage(target, updated(), { mode: 'update_media' });
    const events = add.mock.calls.map((c) => (c[1] as { event: string }).event).sort();
    expect(events).toEqual(['page.published', 'post.published']);
  });

  it('is idempotent: a second run changes nothing', async () => {
    await importPackage(target, updated(), { mode: 'update_media' });
    const urls = (await prisma.media.findMany({ where: { organizationId: target }, orderBy: { filename: 'asc' } })).map((m) => m.url);
    const report = await importPackage(target, updated(), { mode: 'update_media' });
    expect(report.updated.media).toBe(0);
    expect(report.skipped.media).toBe(2);
    expect((await prisma.media.findMany({ where: { organizationId: target }, orderBy: { filename: 'asc' } })).map((m) => m.url)).toEqual(urls);
  });

  it('updates only the credit when the file is the same', async () => {
    const next = structuredClone(pkg);
    const logo = next.media.find((m) => m.filename === 'logo.png')!;
    logo.credit = 'Loomwork (loomwork.link)';
    const logoBefore = await prisma.media.findFirstOrThrow({ where: { organizationId: target, filename: 'logo.png' } });
    const report = await importPackage(target, next, { mode: 'update_media' });
    expect(report.updated.media).toBe(1);
    const logoAfter = await prisma.media.findFirstOrThrow({ where: { organizationId: target, filename: 'logo.png' } });
    expect(logoAfter.url).toBe(logoBefore.url);
    expect(logoAfter.credit).toBe('Loomwork (loomwork.link)');
    expect(report.updated.pages + report.updated.posts).toBe(0);
  });

  it('never creates media or other content, and says which media it skipped', async () => {
    const next = updated();
    next.media.push({ ...next.media[0]!, ref: 'new.png', filename: 'new.png', url: 'https://elsewhere.example/new.png' });
    const report = await importPackage(target, next, { mode: 'update_media' });
    expect(report.created).toEqual(Object.fromEntries(Object.keys(report.created).map((k) => [k, 0])));
    expect(report.warnings.join('\n')).toMatch(/new\.png.*not in this environment/);
    expect(await prisma.media.count({ where: { organizationId: target } })).toBe(2);
  });

  it('applies text replacements (alt text that described the old photo) in place, everywhere', async () => {
    const before = await versions(target);
    const report = await importPackage(target, updated(), {
      mode: 'update_media',
      replaceText: [{ from: 'Steep it.', to: 'Steep it overnight.' }, { from: 'Cold brew', to: 'Cold brew at home' }],
    });
    const after = await versions(target);
    expect(after.posts[0]!.body).toContain('<p>Steep it overnight.</p>');
    expect(after.posts[0]!.title).toBe('Cold brew at home');
    expect(after.posts.length).toBe(before.posts.length);
    expect(report.updated.pages).toBe(1);
    expect(report.updated.posts).toBe(1);
  });

  it('applies text replacements even when no file changed, and refuses short ones', async () => {
    const report = await importPackage(target, pkg, { mode: 'update_media', replaceText: [{ from: 'About us', to: 'About the roastery' }] });
    expect(report.updated.media).toBe(0);
    expect(report.updated.pages).toBe(1);
    await expect(importPackage(target, pkg, { mode: 'update_media', replaceText: [{ from: 'Hi', to: 'Hello' }] })).rejects.toMatchObject({ status: 422 });
  });

  it('dry run reports the same and writes nothing', async () => {
    const before = await versions(target);
    const files = storage.files.size;
    const report = await importPackage(target, updated(), { mode: 'update_media', dryRun: true });
    expect(report).toMatchObject({ dry_run: true });
    expect(report.updated.media).toBe(1);
    expect(report.updated.pages).toBe(1);
    expect(storage.files.size).toBe(files);
    expect((await prisma.media.findFirstOrThrow({ where: { organizationId: target, filename: 'hero.png' } })).url).toBe(oldUrl);
    expect(await versions(target)).toEqual(before);
    expect(add).not.toHaveBeenCalled();
  });
});
