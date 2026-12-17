/**
 * Reference expansion follows the schema into sections, components and
 * repeaters, and expands page and collection references. `levels` counts
 * reference hops, not object nesting.
 */
import { describe, it, expect, beforeEach } from 'vitest';
import { prisma } from '../../src/shared/database/client.js';
import { PagesService } from '../../src/modules/pages/pages.service.js';
import { CollectionsService } from '../../src/modules/collections/collections.service.js';
import { createOrganization } from './fixtures.js';

const pages = new PagesService();
const collections = new CollectionsService();

describe('reference expansion (database)', () => {
  let orgId: string;

  beforeEach(async () => {
    orgId = (await createOrganization()).id;
    const faqs = await prisma.collection.create({
      data: {
        organizationId: orgId, key: 'faqs', name: 'FAQs',
        schema: { fields: [
          { key: 'question', name: 'Question', type: 'short_text' },
          { key: 'guide', name: 'Guide', type: 'reference', reference_type: 'page', page_type: 'guide' },
        ] },
      },
    });
    const guideType = await prisma.pageType.create({
      data: { organizationId: orgId, slug: 'guide', name: 'Guide', schema: { fields: [{ key: 'headline', name: 'Headline', type: 'short_text' }] } },
    });
    await prisma.page.create({
      data: { organizationId: orgId, slug: 'pour-over', status: 'PUBLISHED', pageTypeId: guideType.id,
        versions: { create: [{ locale: 'en', versionNumber: 1, status: 'PUBLISHED', title: 'Pour over', fields: { headline: 'Pour over' }, isDraft: false }] } },
    });
    for (const n of [1, 2]) {
      await prisma.collectionItem.create({
        data: { organizationId: orgId, collectionId: faqs.id, numericId: n, status: 'PUBLISHED',
          versions: { create: [{ locale: 'en', versionNumber: 1, status: 'PUBLISHED', isDraft: false,
            fields: { question: `Q${n}`, guide: '/v2/pages/guide/pour-over/' } }] } },
      });
    }
    const landing = await prisma.pageType.create({
      data: {
        organizationId: orgId, slug: 'landing-page', name: 'Landing',
        schema: {
          fields: [
            { key: 'sections', name: 'Sections', type: 'component_picker', components: ['faq_list'] },
            { key: 'featured', name: 'Featured', type: 'reference', reference_type: 'page', page_type: 'guide' },
          ],
          components: {
            faq_list: { name: 'FAQ list', fields: [
              { key: 'faqs', name: 'FAQs', type: 'reference', reference_type: 'collection', collection_key: 'faqs', multiple: true },
              { key: 'more', name: 'More', type: 'reference', reference_type: 'page', page_type: 'guide' },
            ] },
          },
        },
      },
    });
    await prisma.page.create({
      data: { organizationId: orgId, slug: 'help', status: 'PUBLISHED', pageTypeId: landing.id,
        versions: { create: [{ locale: 'en', versionNumber: 1, status: 'PUBLISHED', title: 'Help', isDraft: false, fields: {
          sections: [{ type: 'faq_list', fields: { faqs: [1, 2], more: '/v2/pages/guide/pour-over/' } }],
          featured: '/v2/pages/guide/pour-over/',
        } }] } },
    });
  });

  const get = (levels: number) =>
    pages.get(orgId, 'landing-page', 'help', { locale: 'en', preview: false, levels } as never);

  it('leaves references alone at levels=1', async () => {
    const page = await get(1);
    expect(page!.fields).toMatchObject({
      sections: [{ type: 'faq_list', fields: { faqs: [1, 2], more: '/v2/pages/guide/pour-over/' } }],
      featured: '/v2/pages/guide/pour-over/',
    });
  });

  it('expands page and collection references inside sections at levels=2', async () => {
    const page = await get(2);
    const section = (page!.fields.sections as Array<{ fields: Record<string, unknown> }>)[0]!.fields;
    expect(section.faqs).toEqual([
      expect.objectContaining({ meta: expect.objectContaining({ id: 1 }), question: 'Q1' }),
      expect.objectContaining({ meta: expect.objectContaining({ id: 2 }), question: 'Q2' }),
    ]);
    expect(section.more).toMatchObject({ slug: 'pour-over', page_type: 'guide', title: 'Pour over', fields: { headline: 'Pour over' } });
    expect(page!.fields.featured).toMatchObject({ slug: 'pour-over', fields: { headline: 'Pour over' } });
    // One hop only: the FAQ items' own page references stay as paths
    expect((section.faqs as Array<Record<string, unknown>>)[0]!.guide).toBe('/v2/pages/guide/pour-over/');
  });

  it('follows a second hop at levels=3', async () => {
    const page = await get(3);
    const section = (page!.fields.sections as Array<{ fields: Record<string, unknown> }>)[0]!.fields;
    expect((section.faqs as Array<Record<string, unknown>>)[0]!.guide).toMatchObject({ slug: 'pour-over' });
  });

  it('expands references in collection item lists too', async () => {
    const res = await collections.list(orgId, ['faqs'], { page: 1, pageSize: 10, locale: 'en', preview: false, levels: 2 } as never);
    expect(res.data.faqs![0]!.guide).toMatchObject({ slug: 'pour-over', fields: { headline: 'Pour over' } });
  });
});
