import { describe, it, expect, beforeAll, afterAll, vi, beforeEach } from 'vitest';
import request from 'supertest';
import type { FastifyInstance } from 'fastify';
import { buildApp } from '../../../src/app.js';
import { hashToken, generateApiToken } from '../../../src/shared/auth/token.js';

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
    apiToken: {
      findUnique: vi.fn(),
      update: vi.fn(),
    },
    collection: {
      findFirst: vi.fn(),
      findMany: vi.fn(),
    },
    collectionItem: {
      findMany: vi.fn(),
      count: vi.fn(async () => 0),
      findFirst: vi.fn(),
      create: vi.fn(),
      update: vi.fn(),
    },
    collectionItemVersion: {
      create: vi.fn(),
      findFirst: vi.fn(),
    },
    organization: {
      update: vi.fn(),
      // Site settings for the seo block (spec 039)
      findUnique: vi.fn(async () => ({ settings: {} })),
    },
  },
}));

import { prisma } from '../../../src/shared/database/client.js';
import { setHookSource } from '../../../src/shared/hooks/runner.js';

// These tests script every database answer. Hooks (spec 067) add lookups of their own, and have their own tests:
// with no source registered, a write goes straight to the service as before.
setHookSource('gates', null);

describe('Collections API Routes', () => {
  let app: FastifyInstance;
  let readToken: string;
  let writeToken: string;

  beforeAll(async () => {
    app = await buildApp({ logger: false });
    await app.ready();

    readToken = generateApiToken('READ');
    writeToken = generateApiToken('WRITE');
  });

  afterAll(async () => {
    await app.close();
  });

  beforeEach(() => {
    vi.clearAllMocks();

    vi.mocked(prisma.apiToken.findUnique).mockImplementation(async ({ where }) => {
      const token = where.token;
      if (token === hashToken(readToken)) {
        return {
          id: 'token-read',
          token: hashToken(readToken),
          type: 'READ',
          organizationId: 'org-1',
          expiresAt: null,
          lastUsedAt: null,
          organization: {
            id: 'org-1',
            name: 'Test Org',
            slug: 'test-org',
          },
        } as never;
      }
      if (token === hashToken(writeToken)) {
        return {
          id: 'token-write',
          token: hashToken(writeToken),
          type: 'WRITE',
          organizationId: 'org-1',
          expiresAt: null,
          lastUsedAt: null,
          organization: {
            id: 'org-1',
            name: 'Test Org',
            slug: 'test-org',
          },
        } as never;
      }
      return null;
    });

    vi.mocked(prisma.apiToken.update).mockResolvedValue({} as never);
  });

  describe('GET /v2/content/:collectionKey/', () => {
    it('lists items from a collection', async () => {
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
          status: 'published',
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
      ] as never);

      const response = await request(app.server)
        .get('/v2/content/team-members/')
        .query({ auth_token: readToken })
        .expect(200);

      expect(response.body.data['team-members']).toHaveLength(1);
      expect(response.body.data['team-members'][0].meta.id).toBe(123);
      expect(response.body.data['team-members'][0].name).toBe('Jane Smith');
    });

    it('requires authentication', async () => {
      const response = await request(app.server)
        .get('/v2/content/team-members/')
        .expect(401);

      expect(response.body.code).toBe('INVALID_TOKEN');
    });

    it('requires trailing slash', async () => {
      const response = await request(app.server)
        .get('/v2/content/team-members')
        .query({ auth_token: readToken })
        .expect(404);
    });
  });

  describe('GET /v2/content/?keys=...', () => {
    it('lists items from multiple collections', async () => {
      vi.mocked(prisma.collection.findMany).mockResolvedValue([
        { id: 'coll-1', key: 'team-members', organizationId: 'org-1' },
        { id: 'coll-2', key: 'departments', organizationId: 'org-1' },
      ] as never);

      vi.mocked(prisma.collectionItem.findMany).mockResolvedValue([
        {
          id: 'item-1',
          numericId: 123,
          collectionId: 'coll-1',
          status: 'published',
          deletedAt: null,
          collection: { key: 'team-members' },
          versions: [
            { locale: 'en', fields: { name: 'Jane' }, isDraft: false },
          ],
        },
        {
          id: 'item-2',
          numericId: 456,
          collectionId: 'coll-2',
          status: 'published',
          deletedAt: null,
          collection: { key: 'departments' },
          versions: [
            { locale: 'en', fields: { name: 'Engineering' }, isDraft: false },
          ],
        },
      ] as never);

      const response = await request(app.server)
        .get('/v2/content/')
        .query({ auth_token: readToken, keys: 'team-members,departments' })
        .expect(200);

      expect(response.body.data['team-members']).toHaveLength(1);
      expect(response.body.data['departments']).toHaveLength(1);
    });

    it('requires keys parameter', async () => {
      const response = await request(app.server)
        .get('/v2/content/')
        .query({ auth_token: readToken })
        .expect(400);

      expect(response.body.code).toBe('VALIDATION_ERROR');
    });
  });

  describe('POST /v2/content/', () => {
    it('creates a collection item with write token', async () => {
      vi.mocked(prisma.collection.findFirst).mockResolvedValue({
        id: 'coll-1',
        key: 'team-members',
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

      const response = await request(app.server)
        .post('/v2/content/')
        .set('Authorization', `Bearer ${writeToken}`)
        .send({
          key: 'team-members',
          status: 'draft',
          fields: {
            name: 'New Employee',
            role: 'Engineer',
          },
        })
        .expect(202);

      expect(response.body.status).toBe('accepted');
    });

    it('rejects with read token', async () => {
      const response = await request(app.server)
        .post('/v2/content/')
        .set('Authorization', `Bearer ${readToken}`)
        .send({
          key: 'team-members',
          fields: { name: 'Test' },
        })
        .expect(403);

      expect(response.body.code).toBe('INSUFFICIENT_PERMISSIONS');
    });
  });

  describe('PUT /v2/content/:collectionKey/:itemId/', () => {
    it('fully updates a collection item', async () => {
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
        status: 'published',
        deletedAt: null,
        versions: [
          {
            locale: 'en',
            fields: { name: 'Jane', role: 'CEO', bio: 'Original' },
            isDraft: false,
          },
        ],
      } as never);

      vi.mocked(prisma.collectionItem.update).mockResolvedValue({} as never);
      vi.mocked(prisma.collectionItemVersion.create).mockResolvedValue({} as never);

      const response = await request(app.server)
        .put('/v2/content/team-members/123/')
        .set('Authorization', `Bearer ${writeToken}`)
        .send({
          fields: { name: 'Jane', role: 'CEO & Founder' },
        })
        .expect(202);

      expect(response.body.status).toBe('accepted');
    });
  });

  describe('PATCH /v2/content/:collectionKey/:itemId/', () => {
    it('partially updates a collection item', async () => {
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
        status: 'published',
        deletedAt: null,
        versions: [
          {
            locale: 'en',
            fields: { name: 'Jane', role: 'CEO' },
            isDraft: false,
          },
        ],
      } as never);

      vi.mocked(prisma.collectionItem.update).mockResolvedValue({} as never);
      vi.mocked(prisma.collectionItemVersion.create).mockResolvedValue({} as never);

      const response = await request(app.server)
        .patch('/v2/content/team-members/123/')
        .set('Authorization', `Bearer ${writeToken}`)
        .send({
          fields: { role: 'CEO & Founder' },
        })
        .expect(202);

      expect(response.body.status).toBe('accepted');
    });
  });

  describe('DELETE /v2/content/:collectionKey/:itemId/', () => {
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

      await request(app.server)
        .delete('/v2/content/team-members/123/')
        .set('Authorization', `Bearer ${writeToken}`)
        .expect(204);

      expect(prisma.collectionItem.update).toHaveBeenCalledWith(
        expect.objectContaining({
          where: { id: 'item-1' },
          data: expect.objectContaining({
            deletedAt: expect.any(Date),
          }),
        })
      );
    });

    it('returns 404 for non-existent item', async () => {
      vi.mocked(prisma.collection.findFirst).mockResolvedValue({
        id: 'coll-1',
        key: 'team-members',
        organizationId: 'org-1',
      } as never);

      vi.mocked(prisma.collectionItem.findFirst).mockResolvedValue(null);

      const response = await request(app.server)
        .delete('/v2/content/team-members/999/')
        .set('Authorization', `Bearer ${writeToken}`)
        .expect(404);

      expect(response.body.code).toBe('NOT_FOUND');
    });
  });
});
