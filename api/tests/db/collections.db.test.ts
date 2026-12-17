import { describe, it, expect, beforeEach } from 'vitest';
import { prisma } from '../../src/shared/database/client.js';
import { CollectionsService } from '../../src/modules/collections/collections.service.js';
import { createOrganization } from './fixtures.js';

const service = new CollectionsService();

describe('collection item lists (database)', () => {
  let orgId: string;

  beforeEach(async () => {
    orgId = (await createOrganization()).id;
    const faq = await prisma.collection.create({ data: { organizationId: orgId, key: 'faqs', name: 'FAQs', schema: { fields: [] } } });
    for (let n = 1; n <= 5; n++) {
      await prisma.collectionItem.create({
        data: {
          organizationId: orgId, collectionId: faq.id, numericId: n, status: 'PUBLISHED',
          versions: { create: [{ locale: 'en', versionNumber: 1, status: 'PUBLISHED', fields: { q: `Q${n}` }, isDraft: false }] },
        },
      });
    }
    await prisma.collectionItem.create({
      data: { organizationId: orgId, collectionId: faq.id, numericId: 6, status: 'DRAFT',
        versions: { create: [{ locale: 'en', versionNumber: 1, status: 'DRAFT', fields: { q: 'draft' }, isDraft: true }] } },
    });
  });

  it('reports the total number of items, whatever the page size', async () => {
    for (const [page, pageSize] of [[1, 2], [2, 2], [3, 2], [1, 10]] as const) {
      const res = await service.list(orgId, ['faqs'], { page, pageSize, locale: 'en', preview: false } as never);
      expect(res.meta.count).toBe(5);
    }
    const last = await service.list(orgId, ['faqs'], { page: 3, pageSize: 2, locale: 'en', preview: false } as never);
    expect(last.data.faqs).toHaveLength(1);
    expect(last.meta.next_page).toBeNull();
  });
});
