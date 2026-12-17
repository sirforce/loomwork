import { describe, it, expect, beforeEach } from 'vitest';
import { prisma } from '../../src/shared/database/client.js';
import { getOverview } from '../../src/modules/admin/overview.service.js';
import { createOrganization, createPage } from './fixtures.js';

describe('admin overview (database)', () => {
  let orgA: string;
  let orgB: string;

  beforeEach(async () => {
    orgA = (await createOrganization('org-a')).id;
    orgB = (await createOrganization('org-b')).id;
  });

  it("counts only the organization's own, non-deleted content", async () => {
    await createPage(orgA, 'home', 'PUBLISHED');
    await createPage(orgA, 'draft');
    const gone = await createPage(orgA, 'gone', 'PUBLISHED');
    await prisma.page.update({ where: { id: gone.id }, data: { deletedAt: new Date() } });
    await createPage(orgB, 'other', 'PUBLISHED');

    await prisma.media.create({
      data: { organizationId: orgA, filename: 'a.png', mimeType: 'image/png', size: 1, url: 'u', storageKey: 'k' } as never,
    });

    const overview = await getOverview(orgA);

    expect(overview.counts).toMatchObject({
      pages: { total: 2, published: 1 },
      posts: { total: 0, published: 0 },
      collection_items: { total: 0, published: 0 },
      media: 1,
    });
  });

  it('lists the most recently updated content first', async () => {
    await createPage(orgA, 'older');
    await new Promise((r) => setTimeout(r, 5));
    await createPage(orgA, 'newer', 'PUBLISHED');

    const { recent } = await getOverview(orgA);
    expect(recent.map((r) => r.slug)).toEqual(['newer', 'older']);
    expect(recent[0]).toMatchObject({ type: 'page', status: 'published' });
  });

  it('names collection items by collection and item number', async () => {
    const faq = await prisma.collection.create({ data: { organizationId: orgA, key: 'faq', name: 'FAQ', schema: {} } });
    await prisma.collectionItem.create({ data: { organizationId: orgA, collectionId: faq.id, numericId: 7, status: 'PUBLISHED' } });

    const { recent } = await getOverview(orgA);
    expect(recent[0]).toMatchObject({ type: 'collection_item', id: '7', slug: 'faq #7' });
  });
});
