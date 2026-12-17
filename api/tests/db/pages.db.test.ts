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
});
