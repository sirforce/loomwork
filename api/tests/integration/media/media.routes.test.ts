import { describe, it, expect, beforeAll, afterAll, vi, beforeEach } from 'vitest';
import request from 'supertest';
import type { FastifyInstance } from 'fastify';
import { buildApp } from '../../../src/app.js';
import { hashToken, generateApiToken } from '../../../src/shared/auth/token.js';

// Mock env config
vi.mock('../../../src/config/env.js', async (importOriginal) => {
  const original = await importOriginal() as Record<string, unknown>;
  return {
    ...original,
    loadEnv: vi.fn(() => ({
      API_PORT: 3800,
      API_HOST: '0.0.0.0',
      NODE_ENV: 'test',
      LOG_LEVEL: 'error',
      DATABASE_URL: 'postgresql://test:test@localhost:5432/test',
      REDIS_URL: 'redis://localhost:6379',
      JWT_SECRET: 'test-jwt-secret-not-a-known-default-value-32c',
      LEGACY_ADMIN_AUTH: true,
      R2_ACCOUNT_ID: 'test-account',
      R2_ACCESS_KEY_ID: 'test-key',
      R2_SECRET_ACCESS_KEY: 'test-secret',
      R2_BUCKET_NAME: 'test-bucket',
      R2_PUBLIC_URL: 'https://pub-test.r2.dev',
      IMAGEFLOW_URL: 'http://localhost:8080',
      IMAGEFLOW_SECURITY_KEY: undefined,
      IMAGEFLOW_ALLOW_UNSIGNED: true,
      CORS_ORIGINS: ['http://localhost:3801'],
      RATE_LIMIT_MAX: 1000,
      RATE_LIMIT_WINDOW_MS: 60000,
    })),
  };
});

// Mock the storage driver
vi.mock('../../../src/shared/storage/index.js', () => {
  const driver = {
    name: 's3',
    ensureReady: vi.fn(async () => {}),
    put: vi.fn(async () => {}),
    get: vi.fn(async () => Buffer.from('')),
    head: vi.fn(async () => ({ size: 0, contentType: 'application/octet-stream' })),
    delete: vi.fn(async () => {}),
    publicUrl: (key: string) => `https://pub-test.r2.dev/${key}`,
  };
  return { getStorageDriver: vi.fn(() => driver), resetStorageDriver: vi.fn() };
});

// Mock prisma
vi.mock('../../../src/shared/database/client.js', () => ({
  prisma: {
    apiToken: {
      findUnique: vi.fn(),
      update: vi.fn(),
    },
    media: {
      findMany: vi.fn(),
      findFirst: vi.fn(),
      create: vi.fn(),
      update: vi.fn(),
      count: vi.fn(),
    },
  },
}));

import { prisma } from '../../../src/shared/database/client.js';

describe('Media API Routes', () => {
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

  describe('GET /v2/media/', () => {
    it('lists media with pagination', async () => {
      const mockMedia = [
        {
          id: 'media-1',
          filename: 'image.jpg',
          mimeType: 'image/jpeg',
          size: 123456,
          url: 'https://pub-test.r2.dev/org-1/image.jpg',
          storageKey: 'org-1/image.jpg',
          width: 800,
          height: 600,
          duration: null,
          metadata: null,
          organizationId: 'org-1',
          createdAt: new Date('2024-01-15'),
          deletedAt: null,
        },
      ];

      vi.mocked(prisma.media.findMany).mockResolvedValue(mockMedia as never);
      vi.mocked(prisma.media.count).mockResolvedValue(1);

      const response = await request(app.server)
        .get('/v2/media/')
        .query({ auth_token: readToken })
        .expect(200);

      expect(response.body.meta.count).toBe(1);
      expect(response.body.data).toHaveLength(1);
      expect(response.body.data[0].filename).toBe('image.jpg');
      expect(response.body.data[0].mime_type).toBe('image/jpeg');
    });

    it('filters by type', async () => {
      vi.mocked(prisma.media.findMany).mockResolvedValue([]);
      vi.mocked(prisma.media.count).mockResolvedValue(0);

      await request(app.server)
        .get('/v2/media/')
        .query({ auth_token: readToken, type: 'image' })
        .expect(200);

      expect(prisma.media.findMany).toHaveBeenCalledWith(
        expect.objectContaining({
          where: expect.objectContaining({
            mimeType: { startsWith: 'image/' },
          }),
        })
      );
    });

    it('searches by filename', async () => {
      vi.mocked(prisma.media.findMany).mockResolvedValue([]);
      vi.mocked(prisma.media.count).mockResolvedValue(0);

      await request(app.server)
        .get('/v2/media/')
        .query({ auth_token: readToken, search: 'hero' })
        .expect(200);

      expect(prisma.media.findMany).toHaveBeenCalledWith(
        expect.objectContaining({
          where: expect.objectContaining({
            filename: { contains: 'hero', mode: 'insensitive' },
          }),
        })
      );
    });

    it('requires authentication', async () => {
      const response = await request(app.server).get('/v2/media/').expect(401);

      expect(response.body.code).toBe('INVALID_TOKEN');
    });
  });

  describe('GET /v2/media/:id/', () => {
    it('returns a single media item', async () => {
      const mockMedia = {
        id: 'media-1',
        filename: 'image.jpg',
        mimeType: 'image/jpeg',
        size: 123456,
        url: 'https://pub-test.r2.dev/org-1/image.jpg',
        storageKey: 'org-1/image.jpg',
        width: 800,
        height: 600,
        duration: null,
        metadata: { format: 'jpg' },
        organizationId: 'org-1',
        createdAt: new Date('2024-01-15'),
        deletedAt: null,
      };

      vi.mocked(prisma.media.findFirst).mockResolvedValue(mockMedia as never);

      const response = await request(app.server)
        .get('/v2/media/media-1/')
        .query({ auth_token: readToken })
        .expect(200);

      expect(response.body.data.id).toBe('media-1');
      expect(response.body.data.storage_key).toBe('org-1/image.jpg');
    });

    it('returns 404 for non-existent media', async () => {
      vi.mocked(prisma.media.findFirst).mockResolvedValue(null);

      const response = await request(app.server)
        .get('/v2/media/not-found/')
        .query({ auth_token: readToken })
        .expect(404);

      expect(response.body.code).toBe('NOT_FOUND');
    });

    it('requires trailing slash', async () => {
      await request(app.server)
        .get('/v2/media/media-1')
        .query({ auth_token: readToken })
        .expect(404);
    });
  });

  describe('GET /v2/media/:id/transform', () => {
    it('returns Imageflow transformation URL', async () => {
      const mockMedia = {
        id: 'media-1',
        url: 'https://pub-test.r2.dev/org-1/image.jpg',
        mimeType: 'image/jpeg',
        organizationId: 'org-1',
        deletedAt: null,
      };

      vi.mocked(prisma.media.findFirst).mockResolvedValue(mockMedia as never);

      const response = await request(app.server)
        .get('/v2/media/media-1/transform')
        .query({ auth_token: readToken, w: 300, h: 200, mode: 'crop' })
        .expect(200);

      expect(response.body.url).toContain('w=300');
      expect(response.body.url).toContain('h=200');
      expect(response.body.url).toContain('mode=crop');
    });

    it('returns 404 for non-existent media', async () => {
      vi.mocked(prisma.media.findFirst).mockResolvedValue(null);

      const response = await request(app.server)
        .get('/v2/media/not-found/transform')
        .query({ auth_token: readToken, w: 300 })
        .expect(404);

      expect(response.body.code).toBe('NOT_FOUND');
    });

    it('returns error for non-image media', async () => {
      const mockMedia = {
        id: 'media-1',
        url: 'https://pub-test.r2.dev/org-1/video.mp4',
        mimeType: 'video/mp4',
        organizationId: 'org-1',
        deletedAt: null,
      };

      vi.mocked(prisma.media.findFirst).mockResolvedValue(mockMedia as never);

      const response = await request(app.server)
        .get('/v2/media/media-1/transform')
        .query({ auth_token: readToken, w: 300 })
        .expect(400);

      expect(response.body.message).toContain('only available for images');
    });
  });

  describe('POST /v2/media/', () => {
    it('rejects invalid file type', async () => {
      const response = await request(app.server)
        .post('/v2/media/')
        .set('Authorization', `Bearer ${writeToken}`)
        .send({ url: 'https://example.com/file.exe' })
        .expect(400);

      expect(response.body.message).toContain('File type not allowed');
    });

    it('rejects with read token', async () => {
      const response = await request(app.server)
        .post('/v2/media/')
        .set('Authorization', `Bearer ${readToken}`)
        .send({ url: 'https://example.com/image.jpg' })
        .expect(403);

      expect(response.body.code).toBe('INSUFFICIENT_PERMISSIONS');
    });

    it('validates URL format', async () => {
      const response = await request(app.server)
        .post('/v2/media/')
        .set('Authorization', `Bearer ${writeToken}`)
        .send({ url: 'not-a-url' })
        .expect(400);

      expect(response.body.code).toBe('VALIDATION_ERROR');
    });
  });

  describe('DELETE /v2/media/:id/', () => {
    it('soft deletes media', async () => {
      const mockMedia = {
        id: 'media-1',
        storageKey: 'org-1/image.jpg',
        organizationId: 'org-1',
        deletedAt: null,
      };

      vi.mocked(prisma.media.findFirst).mockResolvedValue(mockMedia as never);
      vi.mocked(prisma.media.update).mockResolvedValue({} as never);

      await request(app.server)
        .delete('/v2/media/media-1/')
        .set('Authorization', `Bearer ${writeToken}`)
        .expect(204);

      expect(prisma.media.update).toHaveBeenCalledWith(
        expect.objectContaining({
          where: { id: 'media-1' },
          data: expect.objectContaining({
            deletedAt: expect.any(Date),
          }),
        })
      );
    });

    it('returns 404 for non-existent media', async () => {
      vi.mocked(prisma.media.findFirst).mockResolvedValue(null);

      const response = await request(app.server)
        .delete('/v2/media/not-found/')
        .set('Authorization', `Bearer ${writeToken}`)
        .expect(404);

      expect(response.body.code).toBe('NOT_FOUND');
    });

    it('rejects with read token', async () => {
      const response = await request(app.server)
        .delete('/v2/media/media-1/')
        .set('Authorization', `Bearer ${readToken}`)
        .expect(403);

      expect(response.body.code).toBe('INSUFFICIENT_PERMISSIONS');
    });
  });
});
