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
    page: {
      findMany: vi.fn(),
      findFirst: vi.fn(),
      count: vi.fn().mockResolvedValue(0),
      create: vi.fn(),
      update: vi.fn(),
    },
    pageType: {
      findFirst: vi.fn(),
      findUnique: vi.fn(),
    },
    pageVersion: {
      create: vi.fn(),
      findFirst: vi.fn(),
    },
    $queryRaw: vi.fn(),
    // Site settings for the seo block (spec 039)
    organization: { findUnique: vi.fn(async () => ({ settings: {} })) },
  },
}));

import { prisma } from '../../../src/shared/database/client.js';
import { setHookSource } from '../../../src/shared/hooks/runner.js';

// These tests script every database answer. Hooks (spec 067) add lookups of their own, and have their own tests:
// with no source registered, a write goes straight to the service as before.
setHookSource('gates', null);

describe('Pages API Routes', () => {
  let app: FastifyInstance;
  let readToken: string;
  let writeToken: string;

  beforeAll(async () => {
    app = await buildApp({ logger: false });
    await app.ready();

    // Generate tokens
    readToken = generateApiToken('READ');
    writeToken = generateApiToken('WRITE');
  });

  afterAll(async () => {
    await app.close();
  });

  beforeEach(() => {
    vi.clearAllMocks();

    // Setup mock for read token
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

  describe('GET /v2/pages/:pageType/', () => {
    it('lists pages by type', async () => {
      vi.mocked(prisma.pageType.findFirst).mockResolvedValue({
        id: 'type-1',
        slug: 'case-studies',
        name: 'Case Studies',
        organizationId: 'org-1',
      } as never);

      vi.mocked(prisma.page.findMany).mockResolvedValue([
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
      ] as never);

      const response = await request(app.server)
        .get('/v2/pages/case-studies/')
        .query({ auth_token: readToken })
        .expect(200);

      expect(response.body.data).toHaveLength(1);
      expect(response.body.data[0].slug).toBe('case-study-1');
      expect(response.body.data[0].fields.title).toBe('Case Study 1');
      expect(response.body.meta).toHaveProperty('count');
    });

    it('lists single pages with * type', async () => {
      vi.mocked(prisma.page.findMany).mockResolvedValue([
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
              fields: { title: 'Homepage' },
              isDraft: false,
              createdAt: new Date('2024-01-01'),
            },
          ],
        },
      ] as never);

      const response = await request(app.server)
        .get('/v2/pages/*/')
        .query({ auth_token: readToken })
        .expect(200);

      expect(response.body.data).toHaveLength(1);
      expect(response.body.data[0].page_type).toBeNull();
    });

    it('requires authentication', async () => {
      const response = await request(app.server)
        .get('/v2/pages/case-studies/')
        .expect(401);

      expect(response.body.code).toBe('INVALID_TOKEN');
    });

    it('requires trailing slash', async () => {
      const response = await request(app.server)
        .get('/v2/pages/case-studies')
        .query({ auth_token: readToken })
        .expect(404);
    });
  });

  describe('GET /v2/pages/:pageType/:slug/', () => {
    it('gets a single page', async () => {
      vi.mocked(prisma.pageType.findFirst).mockResolvedValue({
        id: 'type-1',
        slug: 'case-studies',
      } as never);

      vi.mocked(prisma.page.findFirst).mockResolvedValue({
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
      } as never);

      const response = await request(app.server)
        .get('/v2/pages/case-studies/acme-case-study/')
        .query({ auth_token: readToken })
        .expect(200);

      expect(response.body.data.slug).toBe('acme-case-study');
      expect(response.body.data.fields.title).toBe('Acme Case Study');
    });

    it('returns 404 for non-existent page', async () => {
      vi.mocked(prisma.pageType.findFirst).mockResolvedValue({
        id: 'type-1',
        slug: 'case-studies',
      } as never);

      vi.mocked(prisma.page.findFirst).mockResolvedValue(null);

      const response = await request(app.server)
        .get('/v2/pages/case-studies/non-existent/')
        .query({ auth_token: readToken })
        .expect(404);

      expect(response.body.code).toBe('NOT_FOUND');
    });

    it('gets single page with * type', async () => {
      vi.mocked(prisma.page.findFirst).mockResolvedValue({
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
      } as never);

      const response = await request(app.server)
        .get('/v2/pages/*/homepage/')
        .query({ auth_token: readToken })
        .expect(200);

      expect(response.body.data.slug).toBe('homepage');
      expect(response.body.data.page_type).toBeNull();
    });
  });

  describe('GET /v2/pages/search/', () => {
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

      const response = await request(app.server)
        .get('/v2/pages/search/')
        .query({ auth_token: readToken, query: 'search term' })
        .expect(200);

      expect(response.body.data).toHaveLength(1);
      expect(response.body.data[0].slug).toBe('matching-page');
    });

    it('requires query parameter', async () => {
      const response = await request(app.server)
        .get('/v2/pages/search/')
        .query({ auth_token: readToken })
        .expect(400);

      expect(response.body.code).toBe('VALIDATION_ERROR');
    });
  });

  describe('POST /v2/pages/', () => {
    it('creates a page with write token', async () => {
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

      const response = await request(app.server)
        .post('/v2/pages/')
        .set('Authorization', `Bearer ${writeToken}`)
        .send({
          page_type: 'case-studies',
          slug: 'new-case-study',
          status: 'draft',
          fields: {
            title: 'New Case Study',
            client: 'New Client',
          },
        })
        .expect(202);

      expect(response.body.status).toBe('accepted');
    });

    it('rejects with read token', async () => {
      const response = await request(app.server)
        .post('/v2/pages/')
        .set('Authorization', `Bearer ${readToken}`)
        .send({
          page_type: 'case-studies',
          slug: 'new-case-study',
          fields: {},
        })
        .expect(403);

      expect(response.body.code).toBe('INSUFFICIENT_PERMISSIONS');
    });

    it('validates slug format', async () => {
      const response = await request(app.server)
        .post('/v2/pages/')
        .set('Authorization', `Bearer ${writeToken}`)
        .send({
          page_type: 'case-studies',
          slug: 'Invalid Slug!',
          fields: {},
        })
        .expect(400);

      expect(response.body.code).toBe('VALIDATION_ERROR');
    });
  });

  describe('PATCH /v2/pages/:pageType/:slug/', () => {
    it('updates page fields', async () => {
      vi.mocked(prisma.pageType.findFirst).mockResolvedValue({
        id: 'type-1',
        slug: 'case-studies',
      } as never);

      vi.mocked(prisma.page.findFirst).mockResolvedValue({
        id: 'page-1',
        slug: 'acme-case-study',
        pageTypeId: 'type-1',
        organizationId: 'org-1',
        status: 'draft',
        deletedAt: null,
        versions: [
          {
            id: 'version-1',
            locale: 'en',
            fields: { title: 'Original Title', client: 'Acme Corp' },
            isDraft: true,
          },
        ],
      } as never);

      vi.mocked(prisma.page.update).mockResolvedValue({} as never);
      vi.mocked(prisma.pageVersion.create).mockResolvedValue({} as never);

      const response = await request(app.server)
        .patch('/v2/pages/case-studies/acme-case-study/')
        .set('Authorization', `Bearer ${writeToken}`)
        .send({
          fields: { title: 'Updated Title' },
        })
        .expect(202);

      expect(response.body.status).toBe('accepted');
    });

    it('rejects with read token', async () => {
      const response = await request(app.server)
        .patch('/v2/pages/case-studies/acme-case-study/')
        .set('Authorization', `Bearer ${readToken}`)
        .send({
          fields: { title: 'Updated' },
        })
        .expect(403);
    });
  });

  describe('DELETE /v2/pages/:pageType/:slug/', () => {
    it('soft deletes a page', async () => {
      vi.mocked(prisma.pageType.findFirst).mockResolvedValue({
        id: 'type-1',
        slug: 'case-studies',
      } as never);

      vi.mocked(prisma.page.findFirst).mockResolvedValue({
        id: 'page-1',
        slug: 'to-delete',
        pageTypeId: 'type-1',
        organizationId: 'org-1',
        deletedAt: null,
      } as never);

      vi.mocked(prisma.page.update).mockResolvedValue({} as never);

      await request(app.server)
        .delete('/v2/pages/case-studies/to-delete/')
        .set('Authorization', `Bearer ${writeToken}`)
        .expect(204);

      expect(prisma.page.update).toHaveBeenCalledWith(
        expect.objectContaining({
          where: { id: 'page-1' },
          data: expect.objectContaining({
            deletedAt: expect.any(Date),
          }),
        })
      );
    });

    it('returns 404 for non-existent page', async () => {
      vi.mocked(prisma.pageType.findFirst).mockResolvedValue({
        id: 'type-1',
        slug: 'case-studies',
      } as never);

      vi.mocked(prisma.page.findFirst).mockResolvedValue(null);

      const response = await request(app.server)
        .delete('/v2/pages/case-studies/non-existent/')
        .set('Authorization', `Bearer ${writeToken}`)
        .expect(404);

      expect(response.body.code).toBe('NOT_FOUND');
    });
  });
});
