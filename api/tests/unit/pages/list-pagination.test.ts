import { describe, it, expect, vi, beforeEach } from 'vitest';

vi.mock('../../../src/modules/localization/localization.service.js', () => ({
  localizationService: {
    getLocaleSettings: vi.fn().mockResolvedValue({ locales: ['en'], default_locale: 'en' }),
  },
}));

vi.mock('../../../src/shared/database/client.js', () => ({
  prisma: {
    page: { findMany: vi.fn(), count: vi.fn() },
    pageType: { findFirst: vi.fn() },
  },
}));

import { prisma } from '../../../src/shared/database/client.js';
import { PagesService } from '../../../src/modules/pages/pages.service.js';

function page(slug: string, fields: Record<string, unknown>, publishedAt: string) {
  return {
    id: slug,
    slug,
    pageTypeId: 'type-1',
    organizationId: 'org-1',
    status: 'PUBLISHED',
    publishedAt: new Date(publishedAt),
    createdAt: new Date(publishedAt),
    updatedAt: new Date(publishedAt),
    deletedAt: null,
    pageType: { slug: 'landing-page' },
    versions: [{ id: `v-${slug}`, locale: 'en', title: slug, fields, isDraft: false, createdAt: new Date(publishedAt) }],
  };
}

describe('PagesService.list field filters and count', () => {
  let service: PagesService;

  beforeEach(() => {
    vi.clearAllMocks();
    service = new PagesService();
    vi.mocked(prisma.pageType.findFirst).mockResolvedValue({ id: 'type-1', slug: 'landing-page' } as never);
  });

  it('applies field filters before pagination and returns an exact count', async () => {
    // Three pages; only two match category=tech. Page size 1 must still see both across pages.
    const rows = [
      page('a', { category: 'tech', name: 'A' }, '2024-01-03'),
      page('b', { category: 'food', name: 'B' }, '2024-01-02'),
      page('c', { category: 'tech', name: 'C' }, '2024-01-01'),
    ];
    vi.mocked(prisma.page.findMany).mockResolvedValue(rows as never);
    vi.mocked(prisma.page.count).mockResolvedValue(2);

    const page1 = await service.list('org-1', 'landing-page', {
      page: 1,
      pageSize: 1,
      locale: 'en',
      preview: false,
      fieldFilters: { category: 'tech' },
    });

    expect(page1.meta.count).toBe(2);
    expect(page1.data).toHaveLength(1);
    expect(page1.data[0]!.slug).toBe('a');
    expect(page1.meta.next_page).toBe(2);

    const page2 = await service.list('org-1', 'landing-page', {
      page: 2,
      pageSize: 1,
      locale: 'en',
      preview: false,
      fieldFilters: { category: 'tech' },
    });
    expect(page2.meta.count).toBe(2);
    expect(page2.data.map((p) => p.slug)).toEqual(['c']);
    expect(page2.meta.next_page).toBeNull();
  });

  it('sorts by fields.* across the full filtered set, not only the current page', async () => {
    const rows = [
      page('a', { rank: '2' }, '2024-01-03'),
      page('b', { rank: '1' }, '2024-01-02'),
      page('c', { rank: '3' }, '2024-01-01'),
    ];
    vi.mocked(prisma.page.findMany).mockResolvedValue(rows as never);
    vi.mocked(prisma.page.count).mockResolvedValue(3);

    const result = await service.list('org-1', 'landing-page', {
      page: 1,
      pageSize: 2,
      locale: 'en',
      preview: false,
      order: 'fields.rank',
    });

    expect(result.meta.count).toBe(3);
    expect(result.data.map((p) => p.slug)).toEqual(['b', 'a']);
    expect(result.meta.next_page).toBe(2);
  });
});
