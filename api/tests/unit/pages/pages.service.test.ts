import { describe, it, expect, vi, beforeEach } from 'vitest';
import { PagesService } from '../../../src/modules/pages/pages.service.js';
import type { PageWithVersions, ListPagesOptions, GetPageOptions } from '../../../src/modules/pages/pages.types.js';

// Mock localization service
// Spec 083: an item moved to the trash is no longer scheduled (tested with a database)
vi.mock('../../../src/modules/scheduling/cancel.js', () => ({ cancelSchedulesOf: vi.fn(async () => undefined), WAITING: ['PENDING', 'ACTIVE', 'INACTIVE'] }));
vi.mock('../../../src/modules/localization/localization.service.js', () => ({
  localizationService: {
    getLocaleSettings: vi.fn().mockResolvedValue({
      locales: ['en'],
      default_locale: 'en',
    }),
  },
}));

// Mock prisma
vi.mock('../../../src/shared/database/client.js', () => ({
  prisma: {
    page: {
      findMany: vi.fn(),
      findFirst: vi.fn(),
      findUnique: vi.fn(),
      create: vi.fn(),
      update: vi.fn(),
      count: vi.fn().mockResolvedValue(0),
    },
    pageType: {
      findUnique: vi.fn(),
      findFirst: vi.fn(),
    },
    pageVersion: {
      findFirst: vi.fn(),
      create: vi.fn(),
    },
    $queryRaw: vi.fn(),
  },
}));

import { prisma } from '../../../src/shared/database/client.js';

describe('PagesService', () => {
  let service: PagesService;

  beforeEach(() => {
    vi.clearAllMocks();
    service = new PagesService();
  });

  describe('list', () => {
    it('returns paginated pages for a page type', async () => {
      const mockPages = [
        {
          id: 'page-1',
          slug: 'case-study-1',
          pageTypeId: 'type-1',
          organizationId: 'org-1',
          status: 'published',
          publishedAt: new Date('2024-01-15'),
          createdAt: new Date('2024-01-01'),
          updatedAt: new Date('2024-01-20'),
          deletedAt: null,
          pageType: { slug: 'case-studies' },
          versions: [
            {
              id: 'version-1',
              locale: 'en',
              fields: { title: 'Case Study 1', client: 'Acme Corp' },
              isDraft: false,
              createdAt: new Date('2024-01-15'),
            },
          ],
        },
        {
          id: 'page-2',
          slug: 'case-study-2',
          pageTypeId: 'type-1',
          organizationId: 'org-1',
          status: 'published',
          publishedAt: new Date('2024-01-16'),
          createdAt: new Date('2024-01-02'),
          updatedAt: new Date('2024-01-21'),
          deletedAt: null,
          pageType: { slug: 'case-studies' },
          versions: [
            {
              id: 'version-2',
              locale: 'en',
              fields: { title: 'Case Study 2', client: 'Beta Inc' },
              isDraft: false,
              createdAt: new Date('2024-01-16'),
            },
          ],
        },
      ];

      vi.mocked(prisma.pageType.findFirst).mockResolvedValue({
        id: 'type-1',
        slug: 'case-studies',
        name: 'Case Studies',
        organizationId: 'org-1',
      } as never);

      vi.mocked(prisma.page.findMany).mockResolvedValue(mockPages as never);

      const result = await service.list('org-1', 'case-studies', {
        page: 1,
        pageSize: 10,
        locale: 'en',
        preview: false,
      });

      expect(result.data).toHaveLength(2);
      expect(result.data[0].slug).toBe('case-study-1');
      expect(result.data[0].fields.title).toBe('Case Study 1');
    });

    it('returns single pages when page type is *', async () => {
      const mockPages = [
        {
          id: 'page-home',
          slug: 'homepage',
          pageTypeId: null,
          organizationId: 'org-1',
          status: 'published',
          publishedAt: new Date('2024-01-01'),
          createdAt: new Date('2024-01-01'),
          updatedAt: new Date('2024-01-10'),
          deletedAt: null,
          pageType: null,
          versions: [
            {
              id: 'version-home',
              locale: 'en',
              fields: { title: 'Homepage', hero: { headline: 'Welcome' } },
              isDraft: false,
              createdAt: new Date('2024-01-01'),
            },
          ],
        },
      ];

      vi.mocked(prisma.page.findMany).mockResolvedValue(mockPages as never);

      const result = await service.list('org-1', '*', {
        page: 1,
        pageSize: 10,
        locale: 'en',
        preview: false,
      });

      expect(result.data).toHaveLength(1);
      expect(result.data[0].slug).toBe('homepage');
      expect(result.data[0].page_type).toBeNull();
    });

    it('includes drafts when preview is true', async () => {
      vi.mocked(prisma.pageType.findFirst).mockResolvedValue({
        id: 'type-1',
        slug: 'case-studies',
      } as never);

      vi.mocked(prisma.page.findMany).mockResolvedValue([]);

      await service.list('org-1', 'case-studies', {
        page: 1,
        pageSize: 10,
        locale: 'en',
        preview: true,
      });

      // Verify that findMany was called (we'll check the implementation includes drafts)
      expect(prisma.page.findMany).toHaveBeenCalled();
    });

    it('applies field filters', async () => {
      vi.mocked(prisma.pageType.findFirst).mockResolvedValue({
        id: 'type-1',
        slug: 'case-studies',
      } as never);

      vi.mocked(prisma.page.findMany).mockResolvedValue([]);

      await service.list('org-1', 'case-studies', {
        page: 1,
        pageSize: 10,
        locale: 'en',
        preview: false,
        fieldFilters: { category: 'tech' },
      });

      expect(prisma.page.findMany).toHaveBeenCalled();
    });

    it('applies sorting', async () => {
      vi.mocked(prisma.pageType.findFirst).mockResolvedValue({
        id: 'type-1',
        slug: 'case-studies',
      } as never);

      vi.mocked(prisma.page.findMany).mockResolvedValue([]);

      await service.list('org-1', 'case-studies', {
        page: 1,
        pageSize: 10,
        locale: 'en',
        preview: false,
        order: '-published',
      });

      expect(prisma.page.findMany).toHaveBeenCalled();
    });
  });

  describe('get', () => {
    it('returns a single page by slug', async () => {
      const mockPage = {
        id: 'page-1',
        slug: 'acme-case-study',
        pageTypeId: 'type-1',
        organizationId: 'org-1',
        status: 'published',
        publishedAt: new Date('2024-01-15'),
        createdAt: new Date('2024-01-01'),
        updatedAt: new Date('2024-01-20'),
        deletedAt: null,
        pageType: { slug: 'case-studies' },
        versions: [
          {
            id: 'version-1',
            locale: 'en',
            fields: { title: 'Acme Case Study', client: 'Acme Corp' },
            isDraft: false,
            createdAt: new Date('2024-01-15'),
          },
        ],
      };

      vi.mocked(prisma.pageType.findFirst).mockResolvedValue({
        id: 'type-1',
        slug: 'case-studies',
      } as never);

      vi.mocked(prisma.page.findFirst).mockResolvedValue(mockPage as never);

      const result = await service.get('org-1', 'case-studies', 'acme-case-study', {
        locale: 'en',
        preview: false,
        levels: 2,
      });

      expect(result).not.toBeNull();
      expect(result!.slug).toBe('acme-case-study');
      expect(result!.fields.title).toBe('Acme Case Study');
    });

    it('returns null for non-existent page', async () => {
      vi.mocked(prisma.pageType.findFirst).mockResolvedValue({
        id: 'type-1',
        slug: 'case-studies',
      } as never);

      vi.mocked(prisma.page.findFirst).mockResolvedValue(null);

      const result = await service.get('org-1', 'case-studies', 'non-existent', {
        locale: 'en',
        preview: false,
        levels: 2,
      });

      expect(result).toBeNull();
    });

    it('returns single page with * page type', async () => {
      const mockPage = {
        id: 'page-home',
        slug: 'homepage',
        pageTypeId: null,
        organizationId: 'org-1',
        status: 'published',
        publishedAt: new Date('2024-01-01'),
        createdAt: new Date('2024-01-01'),
        updatedAt: new Date('2024-01-10'),
        deletedAt: null,
        pageType: null,
        versions: [
          {
            id: 'version-home',
            locale: 'en',
            fields: { title: 'Homepage' },
            isDraft: false,
            createdAt: new Date('2024-01-01'),
          },
        ],
      };

      vi.mocked(prisma.page.findFirst).mockResolvedValue(mockPage as never);

      const result = await service.get('org-1', '*', 'homepage', {
        locale: 'en',
        preview: false,
        levels: 2,
      });

      expect(result).not.toBeNull();
      expect(result!.slug).toBe('homepage');
      expect(result!.page_type).toBeNull();
    });

    it('returns draft version in preview mode', async () => {
      const mockPage = {
        id: 'page-1',
        slug: 'draft-page',
        pageTypeId: 'type-1',
        organizationId: 'org-1',
        status: 'draft',
        publishedAt: null,
        createdAt: new Date('2024-01-01'),
        updatedAt: new Date('2024-01-20'),
        deletedAt: null,
        pageType: { slug: 'case-studies' },
        versions: [
          {
            id: 'version-draft',
            locale: 'en',
            fields: { title: 'Draft Page' },
            isDraft: true,
            createdAt: new Date('2024-01-20'),
          },
        ],
      };

      vi.mocked(prisma.pageType.findFirst).mockResolvedValue({
        id: 'type-1',
        slug: 'case-studies',
      } as never);

      vi.mocked(prisma.page.findFirst).mockResolvedValue(mockPage as never);

      const result = await service.get('org-1', 'case-studies', 'draft-page', {
        locale: 'en',
        preview: true,
        levels: 2,
      });

      expect(result).not.toBeNull();
      expect(result!.status).toBe('draft');
    });
  });

  describe('create', () => {
    it('creates a new page', async () => {
      vi.mocked(prisma.pageType.findFirst).mockResolvedValue({
        id: 'type-1',
        slug: 'case-studies',
        name: 'Case Studies',
        schema: { fields: [{ key: 'client', type: 'short_text' }] },
        organizationId: 'org-1',
      } as never);

      vi.mocked(prisma.page.findFirst).mockResolvedValue(null); // No existing page

      vi.mocked(prisma.page.create).mockResolvedValue({
        id: 'page-new',
        slug: 'new-case-study',
        pageTypeId: 'type-1',
        organizationId: 'org-1',
        status: 'draft',
      } as never);

      await service.create('org-1', {
        page_type: 'case-studies',
        slug: 'new-case-study',
        status: 'draft',
        fields: {
          title: 'New Case Study',
          client: 'New Client',
        },
      });

      expect(prisma.page.create).toHaveBeenCalled();
    });

    it('creates a single page when page_type is null', async () => {
      vi.mocked(prisma.page.findFirst).mockResolvedValue(null);

      vi.mocked(prisma.page.create).mockResolvedValue({
        id: 'page-single',
        slug: 'about',
        pageTypeId: null,
        organizationId: 'org-1',
        status: 'draft',
      } as never);

      await service.create('org-1', {
        page_type: null,
        slug: 'about',
        status: 'draft',
        fields: {
          title: 'About Us',
        },
      });

      expect(prisma.page.create).toHaveBeenCalled();
    });

    it('throws error for duplicate slug', async () => {
      vi.mocked(prisma.pageType.findFirst).mockResolvedValue({
        id: 'type-1',
        slug: 'case-studies',
      } as never);

      vi.mocked(prisma.page.findFirst).mockResolvedValue({
        id: 'existing-page',
        slug: 'existing-slug',
      } as never);

      await expect(
        service.create('org-1', {
          page_type: 'case-studies',
          slug: 'existing-slug',
          status: 'draft',
          fields: {},
        })
      ).rejects.toThrow();
    });
  });

  describe('update', () => {
    it('updates page fields', async () => {
      const mockPage = {
        id: 'page-1',
        slug: 'acme-case-study',
        pageTypeId: 'type-1',
        organizationId: 'org-1',
        status: 'draft',
        deletedAt: null,
        pageType: { slug: 'case-studies', schema: { fields: [] } },
        versions: [
          {
            id: 'version-1',
            locale: 'en',
            fields: { title: 'Original Title', client: 'Acme Corp' },
            isDraft: true,
            createdAt: new Date('2024-01-15'),
          },
        ],
      };

      vi.mocked(prisma.pageType.findFirst).mockResolvedValue({
        id: 'type-1',
        slug: 'case-studies',
      } as never);

      vi.mocked(prisma.page.findFirst).mockResolvedValue(mockPage as never);
      vi.mocked(prisma.page.update).mockResolvedValue(mockPage as never);
      vi.mocked(prisma.pageVersion.create).mockResolvedValue({} as never);

      await service.update('org-1', 'case-studies', 'acme-case-study', {
        fields: { title: 'Updated Title' },
      });

      expect(prisma.page.update).toHaveBeenCalled();
    });

    it('preserves omitted fields', async () => {
      const mockPage = {
        id: 'page-1',
        slug: 'acme-case-study',
        pageTypeId: 'type-1',
        organizationId: 'org-1',
        status: 'draft',
        deletedAt: null,
        pageType: { slug: 'case-studies', schema: { fields: [] } },
        versions: [
          {
            id: 'version-1',
            locale: 'en',
            fields: { title: 'Original Title', client: 'Acme Corp', industry: 'Tech' },
            isDraft: true,
            createdAt: new Date('2024-01-15'),
          },
        ],
      };

      vi.mocked(prisma.pageType.findFirst).mockResolvedValue({
        id: 'type-1',
        slug: 'case-studies',
      } as never);

      vi.mocked(prisma.page.findFirst).mockResolvedValue(mockPage as never);
      vi.mocked(prisma.page.update).mockResolvedValue(mockPage as never);
      vi.mocked(prisma.pageVersion.findFirst).mockResolvedValue({
        id: 'version-1',
        locale: 'en',
        fields: { title: 'Original Title', client: 'Acme Corp', industry: 'Tech' },
        isDraft: true,
        createdAt: new Date('2024-01-15'),
      } as never);

      let capturedFields: Record<string, unknown> = {};
      vi.mocked(prisma.pageVersion.create).mockImplementation(async (args) => {
        capturedFields = args.data.fields as Record<string, unknown>;
        return {} as never;
      });

      await service.update('org-1', 'case-studies', 'acme-case-study', {
        fields: { title: 'Updated Title' },
      });

      // The merged fields should contain all original fields plus the update
      expect(capturedFields.title).toBe('Updated Title');
      expect(capturedFields.client).toBe('Acme Corp');
      expect(capturedFields.industry).toBe('Tech');
    });

    it('throws error for non-existent page', async () => {
      vi.mocked(prisma.pageType.findFirst).mockResolvedValue({
        id: 'type-1',
        slug: 'case-studies',
      } as never);

      vi.mocked(prisma.page.findFirst).mockResolvedValue(null);

      await expect(
        service.update('org-1', 'case-studies', 'non-existent', {
          fields: { title: 'Updated' },
        })
      ).rejects.toThrow();
    });
  });

  describe('delete', () => {
    it('soft deletes a page', async () => {
      const mockPage = {
        id: 'page-1',
        slug: 'to-delete',
        pageTypeId: 'type-1',
        organizationId: 'org-1',
        status: 'published',
        deletedAt: null,
      };

      vi.mocked(prisma.pageType.findFirst).mockResolvedValue({
        id: 'type-1',
        slug: 'case-studies',
      } as never);

      vi.mocked(prisma.page.findFirst).mockResolvedValue(mockPage as never);
      vi.mocked(prisma.page.update).mockResolvedValue({
        ...mockPage,
        deletedAt: new Date(),
      } as never);

      await service.delete('org-1', 'case-studies', 'to-delete');

      expect(prisma.page.update).toHaveBeenCalledWith(
        expect.objectContaining({
          where: { id: 'page-1' },
          data: expect.objectContaining({
            deletedAt: expect.any(Date),
          }),
        })
      );
    });

    it('throws error for non-existent page', async () => {
      vi.mocked(prisma.pageType.findFirst).mockResolvedValue({
        id: 'type-1',
        slug: 'case-studies',
      } as never);

      vi.mocked(prisma.page.findFirst).mockResolvedValue(null);

      await expect(
        service.delete('org-1', 'case-studies', 'non-existent')
      ).rejects.toThrow();
    });
  });

  describe('search', () => {
    it('searches pages by query', async () => {
      vi.mocked(prisma.$queryRaw).mockResolvedValue([
        {
          id: 'page-1',
          slug: 'matching-page',
          page_type_slug: 'case-studies',
          status: 'published',
          published_at: new Date('2024-01-15'),
          updated_at: new Date('2024-01-20'),
          fields: { title: 'Matching Page', content: 'Search term here' },
        },
      ] as never);

      const result = await service.search('org-1', 'search term', {
        page: 1,
        pageSize: 10,
        locale: 'en',
      });

      expect(result.data).toHaveLength(1);
      expect(result.data[0].slug).toBe('matching-page');
    });

    it('filters by page type', async () => {
      vi.mocked(prisma.$queryRaw).mockResolvedValue([] as never);

      await service.search('org-1', 'query', {
        page: 1,
        pageSize: 10,
        locale: 'en',
        pageType: 'case-studies',
      });

      expect(prisma.$queryRaw).toHaveBeenCalled();
    });
  });
});
