/**
 * Pages against a real database. The API speaks lowercase status
 * ('draft' | 'published'); the database enum is uppercase.
 */
import { describe, it, expect, beforeEach } from 'vitest';
import { prisma } from '../../src/shared/database/client.js';
import { PagesService } from '../../src/modules/pages/pages.service.js';
import { createOrganization, createPageType } from './fixtures.js';

const service = new PagesService();
const listOpts = { page: 1, pageSize: 10, locale: 'en', preview: false, levels: 1 } as never;

describe('PagesService (database)', () => {
  let orgId: string;

  beforeEach(async () => {
    orgId = (await createOrganization()).id;
    await createPageType(orgId);
  });

  it('creates a published page and lists it publicly', async () => {
    await service.create(orgId, {
      page_type: 'landing-page',
      slug: 'home',
      status: 'published',
      fields: { headline: 'Hello' },
    });

    const stored = await prisma.page.findFirst({ where: { slug: 'home' } });
    expect(stored?.status).toBe('PUBLISHED');
    expect(stored?.publishedAt).not.toBeNull();

    const listed = await service.list(orgId, 'landing-page', listOpts);
    expect(listed.data.map((p) => p.slug)).toEqual(['home']);
    expect(listed.data[0]!.status).toBe('published');
    // The version title is part of the delivered page
    expect((listed.data[0] as { title?: string }).title).toBeTruthy();
  });

  it('hides drafts unless previewing', async () => {
    await service.create(orgId, { page_type: 'landing-page', slug: 'wip', status: 'draft', fields: { headline: 'x' } });

    expect((await service.list(orgId, 'landing-page', listOpts)).data).toHaveLength(0);
    const preview = await service.list(orgId, 'landing-page', { ...listOpts, preview: true } as never);
    expect(preview.data.map((p) => p.status)).toEqual(['draft']);
  });

  it('publishes a draft on update', async () => {
    await service.create(orgId, { page_type: 'landing-page', slug: 'wip', status: 'draft', fields: { headline: 'x' } });
    await service.update(orgId, 'landing-page', 'wip', { status: 'published', fields: { headline: 'y' } } as never);

    const stored = await prisma.page.findFirst({ where: { slug: 'wip' } });
    expect(stored?.status).toBe('PUBLISHED');
    expect(stored?.publishedAt).not.toBeNull();
  });

  it('finds published pages by search', async () => {
    await service.create(orgId, { page_type: 'landing-page', slug: 'brew', status: 'published', fields: { headline: 'Cold brew guide' } });
    const found = await service.search(orgId, 'brew', { page: 1, pageSize: 10, locale: 'en', preview: false } as never);
    expect(found.data.map((p) => p.slug)).toContain('brew');
    expect((found.data[0] as { title?: string }).title).toBeTruthy();
  });

  describe('draft changes on a published page', () => {
    const getOpts = (preview: boolean) => ({ locale: 'en', preview, levels: 1 }) as never;
    const versions = () => prisma.pageVersion.findMany({ orderBy: { versionNumber: 'asc' } });

    beforeEach(async () => {
      await service.create(orgId, { page_type: 'landing-page', slug: 'work', status: 'published', fields: { headline: 'Live' } });
    });

    it('a draft save keeps the published version live and is what the editor sees', async () => {
      await service.update(orgId, 'landing-page', 'work', { status: 'draft', fields: { headline: 'Edited' } } as never);

      const live = await service.get(orgId, 'landing-page', 'work', getOpts(false));
      expect(live?.fields).toMatchObject({ headline: 'Live' });
      const editor = await service.get(orgId, 'landing-page', 'work', getOpts(true));
      expect(editor?.fields).toMatchObject({ headline: 'Edited' });
      expect(editor?.status).toBe('published');
    });

    it('tells the editor that a published page has unpublished changes, and stops once they are published', async () => {
      const before = await service.get(orgId, 'landing-page', 'work', getOpts(true));
      expect(before?.has_unpublished_changes).toBe(false);

      await service.update(orgId, 'landing-page', 'work', { status: 'draft', fields: { headline: 'Edited' } } as never);
      const draft = await service.get(orgId, 'landing-page', 'work', getOpts(true));
      expect(draft?.has_unpublished_changes).toBe(true);
      // Readers of published content are not told about drafts
      const live = await service.get(orgId, 'landing-page', 'work', getOpts(false));
      expect(live && 'has_unpublished_changes' in live).toBe(false);

      await service.update(orgId, 'landing-page', 'work', { status: 'published', fields: { headline: 'Edited' } } as never);
      const published = await service.get(orgId, 'landing-page', 'work', getOpts(true));
      expect(published?.has_unpublished_changes).toBe(false);
      expect((await service.get(orgId, 'landing-page', 'work', getOpts(false)))?.fields).toMatchObject({ headline: 'Edited' });
    });

    it('a save that changes nothing records no new version', async () => {
      await service.update(orgId, 'landing-page', 'work', { status: 'draft', fields: { headline: 'Edited' } } as never);
      expect(await versions()).toHaveLength(2);

      await service.update(orgId, 'landing-page', 'work', { status: 'draft', fields: { headline: 'Edited' } } as never);
      await service.update(orgId, 'landing-page', 'work', { status: 'draft', fields: { headline: 'Edited' }, seo: {} } as never);
      expect(await versions()).toHaveLength(2);

      // A real change still records one, and so does publishing the same content
      await service.update(orgId, 'landing-page', 'work', { status: 'draft', fields: { headline: 'Edited again' } } as never);
      expect(await versions()).toHaveLength(3);
      await service.update(orgId, 'landing-page', 'work', { status: 'published', fields: { headline: 'Edited again' } } as never);
      const all = await versions();
      expect(all).toHaveLength(4);
      expect(all[3]).toMatchObject({ isDraft: false, status: 'PUBLISHED' });
    });

    it('a changed SEO field alone is a change', async () => {
      await service.update(orgId, 'landing-page', 'work', { status: 'draft', seo: { title: 'New title' } } as never);
      expect(await versions()).toHaveLength(2);
      await service.update(orgId, 'landing-page', 'work', { status: 'draft', seo: { title: 'New title' } } as never);
      expect(await versions()).toHaveLength(2);
    });
  });
});
