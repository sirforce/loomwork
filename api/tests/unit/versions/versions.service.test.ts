import { describe, it, expect, vi, beforeEach } from 'vitest';
import { VersionsService } from '../../../src/modules/versions/versions.service.js';

// The hooks a restore that publishes asks and tells (spec 067)
const { gate, after } = vi.hoisted(() => ({ gate: vi.fn(async () => undefined), after: vi.fn() }));
vi.mock('../../../src/modules/content/hooks.js', () => ({ gateContentChange: gate, afterContent: after }));

// Mock prisma
vi.mock('../../../src/shared/database/client.js', () => ({
  prisma: {
    // A transaction runs on the same mock: what it writes is what the tests look at
    $transaction: vi.fn(),
    pageVersion: {
      findMany: vi.fn(),
      findUnique: vi.fn(),
      findFirst: vi.fn(),
      count: vi.fn(),
      create: vi.fn(),
      update: vi.fn(),
      updateMany: vi.fn(),
    },
    postVersion: {
      findMany: vi.fn(),
      findUnique: vi.fn(),
      findFirst: vi.fn(),
      count: vi.fn(),
      create: vi.fn(),
      update: vi.fn(),
      updateMany: vi.fn(),
    },
    collectionItemVersion: {
      findMany: vi.fn(),
      findUnique: vi.fn(),
      findFirst: vi.fn(),
      count: vi.fn(),
      create: vi.fn(),
      update: vi.fn(),
      updateMany: vi.fn(),
    },
    page: {
      findFirst: vi.fn(),
      updateMany: vi.fn(),
    },
    post: {
      findFirst: vi.fn(),
      updateMany: vi.fn(),
    },
    collectionItem: {
      findFirst: vi.fn(),
      updateMany: vi.fn(),
    },
  },
}));

import { prisma } from '../../../src/shared/database/client.js';

describe('VersionsService', () => {
  let service: VersionsService;

  beforeEach(() => {
    vi.clearAllMocks();
    service = new VersionsService();
    // The content belongs to the caller's organization unless a test says otherwise
    vi.mocked(prisma.$transaction).mockImplementation((async (run: (tx: typeof prisma) => Promise<unknown>) => run(prisma)) as never);
    vi.mocked(prisma.page.findFirst).mockResolvedValue({ id: 'page-1', status: 'PUBLISHED', pageType: null, versions: [] } as never);
    vi.mocked(prisma.post.findFirst).mockResolvedValue({ id: 'post-1' } as never);
    vi.mocked(prisma.collectionItem.findFirst).mockResolvedValue({ id: 'item-1' } as never);
  });

  describe('organization scoping', () => {
    it('answers not found, and reads no version, when the content is not in the organization', async () => {
      vi.mocked(prisma.page.findFirst).mockResolvedValue(null);

      await expect(service.listVersions('org-2', 'page', 'page-1')).rejects.toThrow('not found');
      await expect(service.getVersion('org-2', 'page', 'page-1', 1)).rejects.toThrow('not found');
      await expect(service.compareVersions('org-2', 'page', 'page-1', 1, 2)).rejects.toThrow('not found');
      await expect(
        service.restoreVersion('org-2', 'page', 'page-1', 1, 'en', { restore_as: 'published' })
      ).rejects.toThrow('not found');

      expect(prisma.page.findFirst).toHaveBeenCalledWith(
        expect.objectContaining({ where: { id: 'page-1', organizationId: 'org-2', deletedAt: null } })
      );
      expect(prisma.pageVersion.findMany).not.toHaveBeenCalled();
      expect(prisma.pageVersion.findUnique).not.toHaveBeenCalled();
      expect(prisma.pageVersion.create).not.toHaveBeenCalled();
      expect(prisma.page.updateMany).not.toHaveBeenCalled();
    });
  });

  describe('listVersions', () => {
    it('lists page versions with pagination', async () => {
      vi.mocked(prisma.pageVersion.findMany).mockResolvedValue([
        {
          id: 'v1',
          pageId: 'page-1',
          locale: 'en',
          versionNumber: 2,
          status: 'PUBLISHED',
          title: 'Test Page',
          fields: { title: 'Test Page' },
          changeSummary: 'Updated title',
          changedFields: ['title'],
          isDraft: false,
          createdAt: new Date('2024-01-15'),
        },
        {
          id: 'v2',
          pageId: 'page-1',
          locale: 'en',
          versionNumber: 1,
          status: 'SUPERSEDED',
          title: 'Test Page',
          fields: { title: 'Original' },
          changeSummary: 'Initial version',
          changedFields: ['title'],
          isDraft: false,
          createdAt: new Date('2024-01-10'),
        },
      ] as never);

      vi.mocked(prisma.pageVersion.count).mockResolvedValue(2);

      const result = await service.listVersions('org-1', 'page', 'page-1', {
        locale: 'en',
        page: 1,
        page_size: 20,
      });

      expect(result.versions).toHaveLength(2);
      expect(result.versions[0].version_number).toBe(2);
      expect(result.versions[0].status).toBe('published');
      expect(result.total).toBe(2);
    });

    it('lists post versions', async () => {
      vi.mocked(prisma.postVersion.findMany).mockResolvedValue([
        {
          id: 'v1',
          postId: 'post-1',
          locale: 'en',
          versionNumber: 1,
          status: 'PUBLISHED',
          title: 'Test Post',
          body: '<p>Content</p>',
          summary: null,
          featuredImage: null,
          featuredImageAlt: null,
          seoTitle: null,
          seoDescription: null,
          changeSummary: 'Initial version',
          changedFields: ['title', 'body'],
          isDraft: false,
          createdAt: new Date('2024-01-15'),
        },
      ] as never);

      vi.mocked(prisma.postVersion.count).mockResolvedValue(1);

      const result = await service.listVersions('org-1', 'post', 'post-1');

      expect(result.versions).toHaveLength(1);
      expect(result.total).toBe(1);
    });

    it('lists collection item versions', async () => {
      vi.mocked(prisma.collectionItemVersion.findMany).mockResolvedValue([
        {
          id: 'v1',
          collectionItemId: 'item-1',
          locale: 'en',
          versionNumber: 1,
          status: 'DRAFT',
          fields: { name: 'Test Item' },
          changeSummary: 'Initial version',
          changedFields: ['name'],
          isDraft: true,
          createdAt: new Date('2024-01-15'),
        },
      ] as never);

      vi.mocked(prisma.collectionItemVersion.count).mockResolvedValue(1);

      const result = await service.listVersions('org-1', 'collection_item', 'item-1');

      expect(result.versions).toHaveLength(1);
      expect(result.versions[0].status).toBe('draft');
    });
  });

  describe('getVersion', () => {
    it('returns a specific page version', async () => {
      vi.mocked(prisma.pageVersion.findUnique).mockResolvedValue({
        id: 'v1',
        pageId: 'page-1',
        locale: 'en',
        versionNumber: 2,
        status: 'PUBLISHED',
        title: 'Test Page',
        fields: { content: 'Hello World' },
        changeSummary: 'Updated content',
        changedFields: ['content'],
        isDraft: false,
        createdAt: new Date('2024-01-15'),
      } as never);

      const result = await service.getVersion('org-1', 'page', 'page-1', 2, 'en');

      expect(result.version_number).toBe(2);
      expect(result.data.title).toBe('Test Page');
      expect(result.data.content).toBe('Hello World');
    });

    it('throws NotFoundError for non-existent version', async () => {
      vi.mocked(prisma.pageVersion.findUnique).mockResolvedValue(null);

      await expect(
        service.getVersion('org-1', 'page', 'page-1', 999, 'en')
      ).rejects.toThrow('not found');
    });

    it('returns a specific post version with all fields', async () => {
      vi.mocked(prisma.postVersion.findUnique).mockResolvedValue({
        id: 'v1',
        postId: 'post-1',
        locale: 'en',
        versionNumber: 1,
        status: 'PUBLISHED',
        title: 'Blog Post',
        body: '<p>Content</p>',
        summary: 'A summary',
        featuredImage: 'https://example.com/image.jpg',
        featuredImageAlt: 'Alt text',
        seoTitle: 'SEO Title',
        seoDescription: 'SEO Description',
        changeSummary: 'Initial version',
        changedFields: ['title', 'body'],
        isDraft: false,
        createdAt: new Date('2024-01-15'),
      } as never);

      const result = await service.getVersion('org-1', 'post', 'post-1', 1, 'en');

      expect(result.data.title).toBe('Blog Post');
      expect(result.data.body).toBe('<p>Content</p>');
      expect(result.data.featured_image).toBe('https://example.com/image.jpg');
    });
  });

  describe('compareVersions', () => {
    it('compares two page versions', async () => {
      vi.mocked(prisma.pageVersion.findUnique)
        .mockResolvedValueOnce({
          id: 'v1',
          pageId: 'page-1',
          locale: 'en',
          versionNumber: 1,
          status: 'SUPERSEDED',
          title: 'Original Title',
          fields: { hero: 'old-hero.jpg', body: 'Original content' },
          changeSummary: 'Initial',
          changedFields: ['title', 'hero', 'body'],
          isDraft: false,
          createdAt: new Date('2024-01-10'),
        } as never)
        .mockResolvedValueOnce({
          id: 'v2',
          pageId: 'page-1',
          locale: 'en',
          versionNumber: 2,
          status: 'PUBLISHED',
          title: 'Updated Title',
          fields: { hero: 'new-hero.jpg', body: 'Original content', sidebar: 'new' },
          changeSummary: 'Updated',
          changedFields: ['title', 'hero', 'sidebar'],
          isDraft: false,
          createdAt: new Date('2024-01-15'),
        } as never);

      const result = await service.compareVersions(
        'org-1',
        'page',
        'page-1',
        1,
        2,
        'en'
      );

      expect(result.from_version).toBe(1);
      expect(result.to_version).toBe(2);
      expect(result.changes).toContainEqual({
        field: 'title',
        type: 'modified',
        from: 'Original Title',
        to: 'Updated Title',
      });
      expect(result.changes).toContainEqual({
        field: 'hero',
        type: 'modified',
        from: 'old-hero.jpg',
        to: 'new-hero.jpg',
      });
      expect(result.changes).toContainEqual({
        field: 'sidebar',
        type: 'added',
        from: null,
        to: 'new',
      });
      expect(result.summary.modified).toBe(2);
      expect(result.summary.added).toBe(1);
    });

    it('throws error when comparing version to itself', async () => {
      await expect(
        service.compareVersions('org-1', 'page', 'page-1', 1, 1, 'en')
      ).rejects.toThrow('Cannot compare a version to itself');
    });

    it('throws NotFoundError for non-existent from version', async () => {
      vi.mocked(prisma.pageVersion.findUnique).mockResolvedValue(null);

      await expect(
        service.compareVersions('org-1', 'page', 'page-1', 1, 2, 'en')
      ).rejects.toThrow('not found');
    });
  });

  describe('restoreVersion', () => {
    it('restores a page version as draft', async () => {
      vi.mocked(prisma.pageVersion.findUnique).mockResolvedValue({
        id: 'v1',
        pageId: 'page-1',
        locale: 'en',
        versionNumber: 1,
        status: 'SUPERSEDED',
        title: 'Original Title',
        fields: { content: 'Original content' },
        changeSummary: 'Initial',
        changedFields: ['content'],
        isDraft: false,
        createdAt: new Date('2024-01-10'),
      } as never);

      // The newest version: read in the step that numbers the restored one (spec 083)
      vi.mocked(prisma.pageVersion.findMany).mockResolvedValue([{ versionNumber: 3, title: 'Newer Title', fields: { content: 'Newer content' } }] as never);

      vi.mocked(prisma.pageVersion.create).mockResolvedValue({} as never);

      const result = await service.restoreVersion(
        'org-1',
        'page',
        'page-1',
        1,
        'en',
        { restore_as: 'draft' }
      );

      expect(result.newVersionNumber).toBe(4);
      expect(prisma.pageVersion.create).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({
            pageId: 'page-1',
            locale: 'en',
            versionNumber: 4,
            status: 'RESTORED',
            isDraft: true,
            // The names of what the restore changes, against what was newest
            changedFields: ['title', 'content'],
          }),
        })
      );
      // A draft restore asks no gate and tells no announce hook: nothing public changes
      expect(gate).not.toHaveBeenCalled();
      expect(after).not.toHaveBeenCalled();
    });

    it('restores a page version as published and updates content status', async () => {
      vi.mocked(prisma.pageVersion.findUnique).mockResolvedValue({
        id: 'v1',
        pageId: 'page-1',
        locale: 'en',
        versionNumber: 1,
        status: 'SUPERSEDED',
        title: 'Original Title',
        fields: { content: 'Original content' },
        changeSummary: 'Initial',
        changedFields: ['content'],
        isDraft: false,
        seo: { title: 'For search' },
        createdAt: new Date('2024-01-10'),
      } as never);

      // The newest version: read in the step that numbers the restored one (spec 083)
      vi.mocked(prisma.pageVersion.findMany).mockResolvedValue([{ versionNumber: 2, title: 'Newer Title', fields: { content: 'Newer content' } }] as never);

      vi.mocked(prisma.pageVersion.create).mockResolvedValue({} as never);
      vi.mocked(prisma.page.updateMany).mockResolvedValue({ count: 1 } as never);

      await service.restoreVersion(
        'org-1',
        'page',
        'page-1',
        1,
        'en',
        { restore_as: 'published' }
      );

      expect(prisma.page.updateMany).toHaveBeenCalledWith(
        expect.objectContaining({
          where: { id: 'page-1', organizationId: 'org-1', deletedAt: null },
          data: expect.objectContaining({
            status: 'PUBLISHED',
          }),
        })
      );
      // The day it was first published is filled in only when there is none
      expect(prisma.page.updateMany).toHaveBeenCalledWith({ where: { id: 'page-1', organizationId: 'org-1', deletedAt: null, publishedAt: null }, data: { publishedAt: expect.any(Date) } });
      // The publish gate saw what goes live, SEO fields included, and the announce hooks hear of the publish
      expect(gate).toHaveBeenCalledWith('page', 'publish', 'org-1', { type: 'page', id: 'page-1' }, expect.objectContaining({ locale: 'en', status: 'published', restored_version: 1, fields: { content: 'Original content' }, seo: { title: 'For search' } }));
      expect(after).toHaveBeenCalledWith('page', ['publish'], 'org-1', { type: 'page', id: 'page-1' });
      expect(prisma.$transaction).toHaveBeenCalledTimes(1);
      // What was live until now is superseded
      expect(prisma.pageVersion.updateMany).toHaveBeenCalledWith({ where: { pageId: 'page-1', locale: 'en', status: 'PUBLISHED', versionNumber: { lt: 3 } }, data: { status: 'SUPERSEDED' } });
    });

    it('uses custom change summary when provided', async () => {
      vi.mocked(prisma.pageVersion.findUnique).mockResolvedValue({
        id: 'v1',
        pageId: 'page-1',
        locale: 'en',
        versionNumber: 1,
        status: 'SUPERSEDED',
        title: 'Original Title',
        fields: { content: 'Original content' },
        changeSummary: 'Initial',
        changedFields: ['content'],
        isDraft: false,
        createdAt: new Date('2024-01-10'),
      } as never);

      // The newest version: read in the step that numbers the restored one (spec 083)
      vi.mocked(prisma.pageVersion.findMany).mockResolvedValue([{ versionNumber: 2, title: 'Newer Title', fields: { content: 'Newer content' } }] as never);

      vi.mocked(prisma.pageVersion.create).mockResolvedValue({} as never);

      await service.restoreVersion(
        'org-1',
        'page',
        'page-1',
        1,
        'en',
        { restore_as: 'draft', change_summary: 'Reverted due to bug' }
      );

      expect(prisma.pageVersion.create).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({
            changeSummary: 'Reverted due to bug',
          }),
        })
      );
    });
  });

  describe('detectChanges', () => {
    it('detects added fields', () => {
      const oldData = { title: 'Hello' };
      const newData = { title: 'Hello', subtitle: 'World' };

      const result = service.detectChanges(oldData, newData);

      expect(result.changedFields).toContain('subtitle');
      expect(result.changeSummary).toBe('Updated subtitle');
    });

    it('detects modified fields', () => {
      const oldData = { title: 'Hello', body: 'Old' };
      const newData = { title: 'Hello', body: 'New' };

      const result = service.detectChanges(oldData, newData);

      expect(result.changedFields).toEqual(['body']);
      expect(result.changeSummary).toBe('Updated body');
    });

    it('detects removed fields', () => {
      const oldData = { title: 'Hello', deprecated: 'value' };
      const newData = { title: 'Hello' };

      const result = service.detectChanges(oldData, newData);

      expect(result.changedFields).toContain('deprecated');
    });

    it('detects multiple changes', () => {
      const oldData = { a: 1, b: 2, c: 3 };
      const newData = { a: 1, b: 20, d: 4 };

      const result = service.detectChanges(oldData, newData);

      expect(result.changedFields).toContain('b');
      expect(result.changedFields).toContain('c');
      expect(result.changedFields).toContain('d');
      expect(result.changeSummary).toMatch(/Updated b, c, d/);
    });

    it('handles more than 3 changes in summary', () => {
      const oldData = { a: 1, b: 2, c: 3, d: 4 };
      const newData = { a: 10, b: 20, c: 30, d: 40, e: 50 };

      const result = service.detectChanges(oldData, newData);

      expect(result.changedFields).toHaveLength(5);
      expect(result.changeSummary).toMatch(/and 2 more/);
    });

    it('returns no changes for identical data', () => {
      const data = { title: 'Hello', body: 'Content' };

      const result = service.detectChanges(data, { ...data });

      expect(result.changedFields).toHaveLength(0);
      expect(result.changeSummary).toBe('No changes');
    });

    it('handles nested objects', () => {
      const oldData = { meta: { author: 'John' } };
      const newData = { meta: { author: 'Jane' } };

      const result = service.detectChanges(oldData, newData);

      expect(result.changedFields).toContain('meta');
    });

    it('handles arrays', () => {
      const oldData = { tags: ['a', 'b'] };
      const newData = { tags: ['a', 'b', 'c'] };

      const result = service.detectChanges(oldData, newData);

      expect(result.changedFields).toContain('tags');
    });
  });

  describe('getNextVersionNumber', () => {
    it('returns 1 for first version', async () => {
      vi.mocked(prisma.pageVersion.findFirst).mockResolvedValue(null);

      const result = await service.getNextVersionNumber('page', 'page-1', 'en');

      expect(result).toBe(1);
    });

    it('increments from latest version', async () => {
      vi.mocked(prisma.pageVersion.findFirst).mockResolvedValue({
        versionNumber: 5,
      } as never);

      const result = await service.getNextVersionNumber('page', 'page-1', 'en');

      expect(result).toBe(6);
    });
  });
});
