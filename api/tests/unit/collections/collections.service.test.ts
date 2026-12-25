import { describe, it, expect, vi, beforeEach } from 'vitest';
import { CollectionsService } from '../../../src/modules/collections/collections.service.js';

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
    collection: {
      findFirst: vi.fn(),
      findMany: vi.fn(),
    },
    collectionItem: {
      findMany: vi.fn(),
      count: vi.fn(async () => 0),
      findFirst: vi.fn(),
      findUnique: vi.fn(),
      create: vi.fn(),
      update: vi.fn(),
    },
    collectionItemVersion: {
      create: vi.fn(),
      findFirst: vi.fn(),
    },
    organization: {
      update: vi.fn(),
    },
  },
}));

import { prisma } from '../../../src/shared/database/client.js';

describe('CollectionsService', () => {
  let service: CollectionsService;

  beforeEach(() => {
    vi.clearAllMocks();
    service = new CollectionsService();
  });

  describe('list', () => {
    it('returns items from a single collection', async () => {
      vi.mocked(prisma.collection.findMany).mockResolvedValue([
        {
          id: 'coll-1',
          key: 'team-members',
          name: 'Team Members',
          organizationId: 'org-1',
        },
      ] as never);

      vi.mocked(prisma.collectionItem.findMany).mockResolvedValue([
        {
          id: 'item-1',
          numericId: 123,
          collectionId: 'coll-1',
          organizationId: 'org-1',
          status: 'PUBLISHED',
          createdAt: new Date('2024-01-01'),
          updatedAt: new Date('2024-01-15'),
          deletedAt: null,
          collection: { key: 'team-members' },
          versions: [
            {
              id: 'version-1',
              locale: 'en',
              fields: { name: 'Jane Smith', role: 'CEO' },
              isDraft: false,
              createdAt: new Date('2024-01-15'),
            },
          ],
        },
        {
          id: 'item-2',
          numericId: 124,
          collectionId: 'coll-1',
          organizationId: 'org-1',
          status: 'PUBLISHED',
          createdAt: new Date('2024-01-02'),
          updatedAt: new Date('2024-01-16'),
          deletedAt: null,
          collection: { key: 'team-members' },
          versions: [
            {
              id: 'version-2',
              locale: 'en',
              fields: { name: 'John Doe', role: 'CTO' },
              isDraft: false,
              createdAt: new Date('2024-01-16'),
            },
          ],
        },
      ] as never);

      const result = await service.list('org-1', ['team-members'], {
        page: 1,
        pageSize: 10,
        locale: 'en',
        preview: false,
      });

      expect(result.data['team-members']).toHaveLength(2);
      expect(result.data['team-members'][0].meta.id).toBe(123);
      expect(result.data['team-members'][0].name).toBe('Jane Smith');
    });

    it('returns items from multiple collections', async () => {
      vi.mocked(prisma.collection.findMany).mockResolvedValue([
        {
          id: 'coll-1',
          key: 'team-members',
          name: 'Team Members',
          organizationId: 'org-1',
        },
        {
          id: 'coll-2',
          key: 'departments',
          name: 'Departments',
          organizationId: 'org-1',
        },
      ] as never);

      vi.mocked(prisma.collectionItem.findMany).mockResolvedValue([
        {
          id: 'item-1',
          numericId: 123,
          collectionId: 'coll-1',
          organizationId: 'org-1',
          status: 'PUBLISHED',
          deletedAt: null,
          collection: { key: 'team-members' },
          versions: [
            {
              locale: 'en',
              fields: { name: 'Jane Smith' },
              isDraft: false,
            },
          ],
        },
        {
          id: 'item-2',
          numericId: 456,
          collectionId: 'coll-2',
          organizationId: 'org-1',
          status: 'PUBLISHED',
          deletedAt: null,
          collection: { key: 'departments' },
          versions: [
            {
              locale: 'en',
              fields: { name: 'Engineering' },
              isDraft: false,
            },
          ],
        },
      ] as never);

      const result = await service.list('org-1', ['team-members', 'departments'], {
        page: 1,
        pageSize: 10,
        locale: 'en',
        preview: false,
      });

      expect(result.data['team-members']).toHaveLength(1);
      expect(result.data['departments']).toHaveLength(1);
    });

    it('includes drafts when preview is true', async () => {
      vi.mocked(prisma.collection.findMany).mockResolvedValue([
        { id: 'coll-1', key: 'team-members', organizationId: 'org-1' },
      ] as never);

      vi.mocked(prisma.collectionItem.findMany).mockResolvedValue([]);

      await service.list('org-1', ['team-members'], {
        page: 1,
        pageSize: 10,
        locale: 'en',
        preview: true,
      });

      expect(prisma.collectionItem.findMany).toHaveBeenCalled();
    });

    it('applies field filters', async () => {
      vi.mocked(prisma.collection.findMany).mockResolvedValue([
        { id: 'coll-1', key: 'team-members', organizationId: 'org-1' },
      ] as never);

      vi.mocked(prisma.collectionItem.findMany).mockResolvedValue([
        {
          id: 'item-1',
          numericId: 123,
          collectionId: 'coll-1',
          status: 'PUBLISHED',
          deletedAt: null,
          collection: { key: 'team-members' },
          versions: [
            {
              locale: 'en',
              fields: { name: 'Jane', role: 'CEO' },
              isDraft: false,
            },
          ],
        },
        {
          id: 'item-2',
          numericId: 124,
          collectionId: 'coll-1',
          status: 'PUBLISHED',
          deletedAt: null,
          collection: { key: 'team-members' },
          versions: [
            {
              locale: 'en',
              fields: { name: 'John', role: 'Engineer' },
              isDraft: false,
            },
          ],
        },
      ] as never);

      const result = await service.list('org-1', ['team-members'], {
        page: 1,
        pageSize: 10,
        locale: 'en',
        preview: false,
        fieldFilters: { role: 'CEO' },
      });

      expect(result.data['team-members']).toHaveLength(1);
      expect(result.data['team-members'][0].role).toBe('CEO');
    });

    it('applies sorting', async () => {
      vi.mocked(prisma.collection.findMany).mockResolvedValue([
        { id: 'coll-1', key: 'team-members', organizationId: 'org-1' },
      ] as never);

      vi.mocked(prisma.collectionItem.findMany).mockResolvedValue([]);

      await service.list('org-1', ['team-members'], {
        page: 1,
        pageSize: 10,
        locale: 'en',
        preview: false,
        order: '-created',
      });

      expect(prisma.collectionItem.findMany).toHaveBeenCalled();
    });
  });

  describe('create', () => {
    it('creates a new collection item', async () => {
      vi.mocked(prisma.collection.findFirst).mockResolvedValue({
        id: 'coll-1',
        slug: 'team-members',
        name: 'Team Members',
        organizationId: 'org-1',
      } as never);

      vi.mocked(prisma.organization.update).mockResolvedValue({
        id: 'org-1',
        collectionItemCounter: 125,
      } as never);

      vi.mocked(prisma.collectionItem.create).mockResolvedValue({
        id: 'item-new',
        numericId: 125,
        collectionId: 'coll-1',
        organizationId: 'org-1',
        status: 'draft',
      } as never);

      await service.create('org-1', {
        key: 'team-members',
        status: 'draft',
        fields: {
          name: 'New Employee',
          role: 'Engineer',
        },
      });

      expect(prisma.collectionItem.create).toHaveBeenCalled();
    });

    it('throws error for non-existent collection', async () => {
      vi.mocked(prisma.collection.findFirst).mockResolvedValue(null);

      await expect(
        service.create('org-1', {
          key: 'non-existent',
          status: 'draft',
          fields: {},
        })
      ).rejects.toThrow();
    });
  });

  describe('update (PATCH)', () => {
    it('updates only specified fields', async () => {
      vi.mocked(prisma.collection.findFirst).mockResolvedValue({
        id: 'coll-1',
        key: 'team-members',
        organizationId: 'org-1',
      } as never);

      vi.mocked(prisma.collectionItem.findFirst).mockResolvedValue({
        id: 'item-1',
        numericId: 123,
        collectionId: 'coll-1',
        organizationId: 'org-1',
        status: 'PUBLISHED',
        deletedAt: null,
      } as never);

      vi.mocked(prisma.collectionItemVersion.findFirst).mockResolvedValue({
        id: 'version-1',
        locale: 'en',
        fields: { name: 'Jane Smith', role: 'CEO', bio: 'Original bio' },
        isDraft: false,
      } as never);

      vi.mocked(prisma.collectionItem.update).mockResolvedValue({} as never);

      let capturedFields: Record<string, unknown> = {};
      vi.mocked(prisma.collectionItemVersion.create).mockImplementation(async (args) => {
        capturedFields = args.data.fields as Record<string, unknown>;
        return {} as never;
      });

      await service.update('org-1', 'team-members', 123, {
        fields: { role: 'CEO & Founder' },
      }, 'PATCH');

      // Should preserve name and bio, update role
      expect(capturedFields.name).toBe('Jane Smith');
      expect(capturedFields.role).toBe('CEO & Founder');
      expect(capturedFields.bio).toBe('Original bio');
    });
  });

  describe('update (PUT)', () => {
    it('replaces entire item fields', async () => {
      vi.mocked(prisma.collection.findFirst).mockResolvedValue({
        id: 'coll-1',
        key: 'team-members',
        organizationId: 'org-1',
      } as never);

      vi.mocked(prisma.collectionItem.findFirst).mockResolvedValue({
        id: 'item-1',
        numericId: 123,
        collectionId: 'coll-1',
        organizationId: 'org-1',
        status: 'PUBLISHED',
        deletedAt: null,
      } as never);

      vi.mocked(prisma.collectionItemVersion.findFirst).mockResolvedValue({
        id: 'version-1',
        locale: 'en',
        fields: { name: 'Jane Smith', role: 'CEO', bio: 'Original bio' },
        isDraft: false,
      } as never);

      vi.mocked(prisma.collectionItem.update).mockResolvedValue({} as never);

      let capturedFields: Record<string, unknown> = {};
      vi.mocked(prisma.collectionItemVersion.create).mockImplementation(async (args) => {
        capturedFields = args.data.fields as Record<string, unknown>;
        return {} as never;
      });

      await service.update('org-1', 'team-members', 123, {
        fields: { name: 'Jane Smith', role: 'CEO & Founder' },
      }, 'PUT');

      // Should only have the new fields (bio should be gone)
      expect(capturedFields.name).toBe('Jane Smith');
      expect(capturedFields.role).toBe('CEO & Founder');
      expect(capturedFields.bio).toBeUndefined();
    });
  });

  describe('delete', () => {
    it('soft deletes a collection item', async () => {
      vi.mocked(prisma.collection.findFirst).mockResolvedValue({
        id: 'coll-1',
        key: 'team-members',
        organizationId: 'org-1',
      } as never);

      vi.mocked(prisma.collectionItem.findFirst).mockResolvedValue({
        id: 'item-1',
        numericId: 123,
        collectionId: 'coll-1',
        organizationId: 'org-1',
        deletedAt: null,
      } as never);

      vi.mocked(prisma.collectionItem.update).mockResolvedValue({} as never);

      await service.delete('org-1', 'team-members', 123);

      expect(prisma.collectionItem.update).toHaveBeenCalledWith(
        expect.objectContaining({
          where: { id: 'item-1' },
          data: expect.objectContaining({
            deletedAt: expect.any(Date),
          }),
        })
      );
    });

    it('throws error for non-existent item', async () => {
      vi.mocked(prisma.collection.findFirst).mockResolvedValue({
        id: 'coll-1',
        slug: 'team-members',
        organizationId: 'org-1',
      } as never);

      vi.mocked(prisma.collectionItem.findFirst).mockResolvedValue(null);

      await expect(
        service.delete('org-1', 'team-members', 999)
      ).rejects.toThrow();
    });
  });
});
