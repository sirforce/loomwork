import { describe, it, expect, beforeEach } from 'vitest';
import { prisma } from '../../src/shared/database/client.js';
import { CollectionsService } from '../../src/modules/collections/collections.service.js';
import { createOrganization } from './fixtures.js';

const service = new CollectionsService();

describe('collection item lists (database)', () => {
  let orgId: string;

  beforeEach(async () => {
    orgId = (await createOrganization()).id;
    const faq = await prisma.collection.create({ data: { organizationId: orgId, key: 'faqs', name: 'FAQs', schema: { fields: [{ key: 'q', type: 'short_text' }] } } });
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

  describe('draft changes on a published item', () => {
    const list = async (preview: boolean) =>
      (await service.list(orgId, ['faqs'], { page: 1, pageSize: 10, locale: 'en', preview } as never)).data.faqs as Array<{ meta: Record<string, unknown>; q?: string }>;
    const one = async (preview: boolean) => (await list(preview)).find((i) => i.meta.id === 1)!;
    const versions = () => prisma.collectionItemVersion.findMany({ where: { collectionItem: { numericId: 1 } }, orderBy: { versionNumber: 'asc' } });

    it('gives the editor each item\'s status and whether it has unpublished changes', async () => {
      const before = await list(true);
      expect(before.find((i) => i.meta.id === 1)!.meta).toMatchObject({ status: 'published', has_unpublished_changes: false });
      expect(before.find((i) => i.meta.id === 6)!.meta).toMatchObject({ status: 'draft', has_unpublished_changes: false });

      await service.update(orgId, 'faqs', 1, { status: 'draft', fields: { q: 'Edited' } } as never, 'PATCH');
      expect((await one(true)).meta).toMatchObject({ status: 'published', has_unpublished_changes: true });
      expect((await one(true)).q).toBe('Edited');
      // Published readers see the live version and no editor-only fields
      const live = await one(false);
      expect(live.q).toBe('Q1');
      expect('status' in live.meta || 'has_unpublished_changes' in live.meta).toBe(false);

      await service.update(orgId, 'faqs', 1, { status: 'published', fields: { q: 'Edited' } } as never, 'PATCH');
      expect((await one(true)).meta).toMatchObject({ status: 'published', has_unpublished_changes: false });
      expect((await one(false)).q).toBe('Edited');
    });

    it('a save that changes nothing records no new version', async () => {
      await service.update(orgId, 'faqs', 1, { status: 'draft', fields: { q: 'Edited' } } as never, 'PATCH');
      expect(await versions()).toHaveLength(2);
      await service.update(orgId, 'faqs', 1, { status: 'draft', fields: { q: 'Edited' } } as never, 'PATCH');
      await service.update(orgId, 'faqs', 1, { status: 'draft', fields: { q: 'Edited' }, seo: {} } as never, 'PATCH');
      expect(await versions()).toHaveLength(2);
      await service.update(orgId, 'faqs', 1, { status: 'published', fields: { q: 'Edited' } } as never, 'PATCH');
      expect(await versions()).toHaveLength(3);
    });
  });
});
