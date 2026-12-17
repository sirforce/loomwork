import { describe, it, expect, vi, beforeEach } from 'vitest';
import { BulkService } from '../../../src/modules/bulk/bulk.service.js';

// Mock prisma
vi.mock('../../../src/shared/database/client.js', () => ({
  prisma: {
    bulkOperation: {
      findFirst: vi.fn(),
      findUnique: vi.fn(),
      findMany: vi.fn(),
      create: vi.fn(),
      update: vi.fn(),
      count: vi.fn(),
    },
    page: {
      update: vi.fn(),
      delete: vi.fn(),
      findFirst: vi.fn(async () => ({ id: 'owned' })),
    },
    post: {
      update: vi.fn(),
      delete: vi.fn(),
      findFirst: vi.fn(async () => ({ id: 'owned' })),
    },
    collectionItem: {
      update: vi.fn(),
      delete: vi.fn(),
      findFirst: vi.fn(async () => ({ id: 'owned' })),
    },
    pageVersion: {
      findFirst: vi.fn(),
      update: vi.fn(),
    },
    postVersion: {
      findFirst: vi.fn(),
      update: vi.fn(),
    },
    collectionItemVersion: {
      findFirst: vi.fn(),
      update: vi.fn(),
    },
    tag: {
      findFirst: vi.fn(),
      findMany: vi.fn(),
    },
    postTag: {
      upsert: vi.fn(),
      deleteMany: vi.fn(),
    },
    category: {
      findFirst: vi.fn(),
    },
    postCategory: {
      upsert: vi.fn(),
    },
    author: {
      findFirst: vi.fn(),
    },
    organization: {
      update: vi.fn(),
    },
  },
}));

import { prisma } from '../../../src/shared/database/client.js';

describe('BulkService', () => {
  let service: BulkService;

  const mockUser = {
    id: 'user-1',
    name: 'John Doe',
  };

  beforeEach(() => {
    vi.clearAllMocks();
    service = new BulkService();
  });

  describe('createBulkOperation', () => {
    it('creates a publish bulk operation', async () => {
      vi.mocked(prisma.bulkOperation.create).mockResolvedValue({
        id: 'bulk-1',
        organizationId: 'org-1',
        operation: 'PUBLISH',
        contentType: 'PAGE',
        contentIds: ['page-1', 'page-2'],
        parameters: null,
        totalItems: 2,
        processedItems: 0,
        successCount: 0,
        failureCount: 0,
        status: 'PENDING',
        results: [
          { content_id: 'page-1', status: 'pending' },
          { content_id: 'page-2', status: 'pending' },
        ],
        errorMessage: null,
        createdAt: new Date(),
        startedAt: null,
        completedAt: null,
        createdBy: mockUser,
      } as never);

      const result = await service.createBulkOperation('org-1', 'user-1', {
        operation: 'publish',
        content_type: 'page',
        content_ids: ['page-1', 'page-2'],
      });

      expect(result.id).toBe('bulk-1');
      expect(result.operation).toBe('publish');
      expect(result.total_items).toBe(2);
      expect(result.status).toBe('pending');
      expect(prisma.bulkOperation.create).toHaveBeenCalled();
    });

    it('creates an update_fields operation', async () => {
      vi.mocked(prisma.bulkOperation.create).mockResolvedValue({
        id: 'bulk-2',
        organizationId: 'org-1',
        operation: 'UPDATE_FIELDS',
        contentType: 'POST',
        contentIds: ['post-1'],
        parameters: { fields: { featured: true } },
        totalItems: 1,
        processedItems: 0,
        successCount: 0,
        failureCount: 0,
        status: 'PENDING',
        results: [{ content_id: 'post-1', status: 'pending' }],
        errorMessage: null,
        createdAt: new Date(),
        startedAt: null,
        completedAt: null,
        createdBy: mockUser,
      } as never);

      const result = await service.createBulkOperation('org-1', 'user-1', {
        operation: 'update_fields',
        content_type: 'post',
        content_ids: ['post-1'],
        parameters: { fields: { featured: true } },
      });

      expect(result.operation).toBe('update_fields');
    });

    it('throws error when exceeding rate limit', async () => {
      const contentIds = Array.from({ length: 101 }, (_, i) => `page-${i}`);

      await expect(
        service.createBulkOperation('org-1', 'user-1', {
          operation: 'publish',
          content_type: 'page',
          content_ids: contentIds,
        })
      ).rejects.toThrow('Maximum 100 items');
    });

    it('throws error for empty content_ids', async () => {
      await expect(
        service.createBulkOperation('org-1', 'user-1', {
          operation: 'publish',
          content_type: 'page',
          content_ids: [],
        })
      ).rejects.toThrow('At least one content item required');
    });

    it('validates add_tags requires posts', async () => {
      await expect(
        service.createBulkOperation('org-1', 'user-1', {
          operation: 'add_tags',
          content_type: 'page',
          content_ids: ['page-1'],
          parameters: { tags: ['featured'] },
        })
      ).rejects.toThrow('only available for posts');
    });

    it('validates add_tags requires tags parameter', async () => {
      await expect(
        service.createBulkOperation('org-1', 'user-1', {
          operation: 'add_tags',
          content_type: 'post',
          content_ids: ['post-1'],
        })
      ).rejects.toThrow('tags parameter required');
    });
  });

  describe('getBulkOperation', () => {
    it('returns a bulk operation when found', async () => {
      vi.mocked(prisma.bulkOperation.findFirst).mockResolvedValue({
        id: 'bulk-1',
        organizationId: 'org-1',
        operation: 'PUBLISH',
        contentType: 'PAGE',
        contentIds: ['page-1'],
        parameters: null,
        totalItems: 1,
        processedItems: 1,
        successCount: 1,
        failureCount: 0,
        status: 'COMPLETED',
        results: [{ content_id: 'page-1', status: 'success' }],
        errorMessage: null,
        createdAt: new Date(),
        startedAt: new Date(),
        completedAt: new Date(),
        createdBy: mockUser,
      } as never);

      const result = await service.getBulkOperation('org-1', 'bulk-1');

      expect(result).not.toBeNull();
      expect(result!.id).toBe('bulk-1');
      expect(result!.status).toBe('completed');
      expect(result!.progress_percent).toBe(100);
    });

    it('returns null when not found', async () => {
      vi.mocked(prisma.bulkOperation.findFirst).mockResolvedValue(null);

      const result = await service.getBulkOperation('org-1', 'nonexistent');

      expect(result).toBeNull();
    });
  });

  describe('listBulkOperations', () => {
    it('lists bulk operations', async () => {
      vi.mocked(prisma.bulkOperation.findMany).mockResolvedValue([
        {
          id: 'bulk-1',
          operation: 'PUBLISH',
          contentType: 'PAGE',
          contentIds: ['page-1'],
          totalItems: 1,
          processedItems: 1,
          successCount: 1,
          failureCount: 0,
          status: 'COMPLETED',
          results: [],
          errorMessage: null,
          createdAt: new Date(),
          startedAt: new Date(),
          completedAt: new Date(),
          createdBy: mockUser,
        },
      ] as never);
      vi.mocked(prisma.bulkOperation.count).mockResolvedValue(1);

      const { operations, total } = await service.listBulkOperations('org-1');

      expect(operations).toHaveLength(1);
      expect(total).toBe(1);
    });

    it('filters by status', async () => {
      vi.mocked(prisma.bulkOperation.findMany).mockResolvedValue([]);
      vi.mocked(prisma.bulkOperation.count).mockResolvedValue(0);

      await service.listBulkOperations('org-1', { status: 'PENDING' });

      expect(prisma.bulkOperation.findMany).toHaveBeenCalledWith(
        expect.objectContaining({
          where: expect.objectContaining({
            status: 'PENDING',
          }),
        })
      );
    });
  });

  describe('cancelBulkOperation', () => {
    it('cancels a pending operation', async () => {
      vi.mocked(prisma.bulkOperation.findFirst).mockResolvedValue({
        id: 'bulk-1',
        status: 'PENDING',
        processedItems: 0,
      } as never);
      vi.mocked(prisma.bulkOperation.update).mockResolvedValue({
        id: 'bulk-1',
        status: 'CANCELLED',
        processedItems: 0,
      } as never);

      const result = await service.cancelBulkOperation('org-1', 'bulk-1');

      expect(result.status).toBe('cancelled');
      expect(result.message).toContain('cancelled');
    });

    it('cancels an in_progress operation', async () => {
      vi.mocked(prisma.bulkOperation.findFirst).mockResolvedValue({
        id: 'bulk-1',
        status: 'IN_PROGRESS',
        processedItems: 5,
      } as never);
      vi.mocked(prisma.bulkOperation.update).mockResolvedValue({
        id: 'bulk-1',
        status: 'CANCELLED',
        processedItems: 5,
      } as never);

      const result = await service.cancelBulkOperation('org-1', 'bulk-1');

      expect(result.processed_items).toBe(5);
    });

    it('throws error for completed operation', async () => {
      vi.mocked(prisma.bulkOperation.findFirst).mockResolvedValue({
        id: 'bulk-1',
        status: 'COMPLETED',
      } as never);

      await expect(service.cancelBulkOperation('org-1', 'bulk-1')).rejects.toThrow(
        'Cannot cancel'
      );
    });

    it('throws error when not found', async () => {
      vi.mocked(prisma.bulkOperation.findFirst).mockResolvedValue(null);

      await expect(service.cancelBulkOperation('org-1', 'nonexistent')).rejects.toThrow(
        'not found'
      );
    });
  });

  describe('processItem', () => {
    it('publishes a page', async () => {
      vi.mocked(prisma.page.update).mockResolvedValue({} as never);

      await service.processItem('org-1', 'PUBLISH', 'PAGE', 'page-1', null);

      expect(prisma.page.update).toHaveBeenCalledWith({
        where: { id: 'page-1' },
        data: expect.objectContaining({ status: 'PUBLISHED' }),
      });
    });

    it('unpublishes a post', async () => {
      vi.mocked(prisma.post.update).mockResolvedValue({} as never);

      await service.processItem('org-1', 'UNPUBLISH', 'POST', 'post-1', null);

      expect(prisma.post.update).toHaveBeenCalledWith({
        where: { id: 'post-1' },
        data: { status: 'DRAFT' },
      });
    });

    it('soft deletes a collection item', async () => {
      vi.mocked(prisma.collectionItem.update).mockResolvedValue({} as never);

      await service.processItem('org-1', 'DELETE', 'COLLECTION_ITEM', 'item-1', null);

      expect(prisma.collectionItem.update).toHaveBeenCalledWith({
        where: { id: 'item-1' },
        data: { deletedAt: expect.any(Date) },
      });
    });

    it('hard deletes a page', async () => {
      vi.mocked(prisma.page.delete).mockResolvedValue({} as never);

      await service.processItem('org-1', 'HARD_DELETE', 'PAGE', 'page-1', null);

      expect(prisma.page.delete).toHaveBeenCalledWith({
        where: { id: 'page-1' },
      });
    });

    it('adds tags to a post', async () => {
      vi.mocked(prisma.tag.findFirst).mockResolvedValue({
        id: 'tag-1',
        slug: 'featured',
      } as never);
      vi.mocked(prisma.postTag.upsert).mockResolvedValue({} as never);

      await service.processItem('org-1', 'ADD_TAGS', 'POST', 'post-1', {
        tags: ['featured'],
      });

      expect(prisma.postTag.upsert).toHaveBeenCalled();
    });

    it('removes tags from a post', async () => {
      vi.mocked(prisma.tag.findMany).mockResolvedValue([
        { id: 'tag-1', slug: 'old-tag' },
      ] as never);
      vi.mocked(prisma.postTag.deleteMany).mockResolvedValue({ count: 1 } as never);

      await service.processItem('org-1', 'REMOVE_TAGS', 'POST', 'post-1', {
        tags: ['old-tag'],
      });

      expect(prisma.postTag.deleteMany).toHaveBeenCalled();
    });

    it('changes post author', async () => {
      vi.mocked(prisma.author.findFirst).mockResolvedValue({
        id: 'author-2',
        organizationId: 'org-1',
      } as never);
      vi.mocked(prisma.post.update).mockResolvedValue({} as never);

      await service.processItem('org-1', 'CHANGE_AUTHOR', 'POST', 'post-1', {
        author_id: 'author-2',
      });

      expect(prisma.post.update).toHaveBeenCalledWith({
        where: { id: 'post-1' },
        data: { authorId: 'author-2' },
      });
    });

    it('throws error for unknown author', async () => {
      vi.mocked(prisma.author.findFirst).mockResolvedValue(null);

      await expect(
        service.processItem('org-1', 'CHANGE_AUTHOR', 'POST', 'post-1', {
          author_id: 'nonexistent',
        })
      ).rejects.toThrow('Author not found');
    });
  });

  describe('updateProgress', () => {
    it('updates operation progress', async () => {
      vi.mocked(prisma.bulkOperation.update).mockResolvedValue({} as never);

      await service.updateProgress('bulk-1', 5, 4, 1, [
        { content_id: 'page-1', status: 'success' },
      ]);

      expect(prisma.bulkOperation.update).toHaveBeenCalledWith({
        where: { id: 'bulk-1' },
        data: {
          processedItems: 5,
          successCount: 4,
          failureCount: 1,
          results: [{ content_id: 'page-1', status: 'success' }],
        },
      });
    });
  });

  describe('completeBulkOperation', () => {
    it('marks operation as completed', async () => {
      vi.mocked(prisma.bulkOperation.update).mockResolvedValue({} as never);

      await service.completeBulkOperation('bulk-1', 5, 0, []);

      expect(prisma.bulkOperation.update).toHaveBeenCalledWith({
        where: { id: 'bulk-1' },
        data: {
          status: 'COMPLETED',
          completedAt: expect.any(Date),
          results: [],
        },
      });
    });

    it('marks operation as failed when all items fail', async () => {
      vi.mocked(prisma.bulkOperation.update).mockResolvedValue({} as never);

      await service.completeBulkOperation('bulk-1', 0, 5, []);

      expect(prisma.bulkOperation.update).toHaveBeenCalledWith({
        where: { id: 'bulk-1' },
        data: expect.objectContaining({
          status: 'FAILED',
        }),
      });
    });

    it('marks operation as partially_completed when some items fail', async () => {
      vi.mocked(prisma.bulkOperation.update).mockResolvedValue({} as never);

      await service.completeBulkOperation('bulk-1', 3, 2, []);

      expect(prisma.bulkOperation.update).toHaveBeenCalledWith({
        where: { id: 'bulk-1' },
        data: expect.objectContaining({
          status: 'PARTIALLY_COMPLETED',
        }),
      });
    });
  });

  describe('isOperationCancelled', () => {
    it('returns true when operation is cancelled', async () => {
      vi.mocked(prisma.bulkOperation.findUnique).mockResolvedValue({
        status: 'CANCELLED',
      } as never);

      const result = await service.isOperationCancelled('bulk-1');

      expect(result).toBe(true);
    });

    it('returns false when operation is not cancelled', async () => {
      vi.mocked(prisma.bulkOperation.findUnique).mockResolvedValue({
        status: 'IN_PROGRESS',
      } as never);

      const result = await service.isOperationCancelled('bulk-1');

      expect(result).toBe(false);
    });
  });
});
