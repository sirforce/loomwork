import { describe, it, expect, beforeAll, afterAll, vi, beforeEach } from 'vitest';
import request from 'supertest';
import type { FastifyInstance } from 'fastify';
import { buildApp } from '../../../src/app.js';
import { generateApiToken } from '../../../src/shared/auth/token.js';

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

vi.mock('../../../src/shared/database/client.js', () => ({
  prisma: {
    apiToken: {
      findUnique: vi.fn(),
      update: vi.fn(),
    },
    pageType: {
      findMany: vi.fn(),
      findFirst: vi.fn(),
      create: vi.fn(),
    },
  },
}));

import { prisma } from '../../../src/shared/database/client.js';

const now = new Date('2026-12-16T00:00:00Z');
const fields = [{ name: 'Headline', key: 'headline', type: 'short_text', required: true }];
const pageTypeRow = {
  id: 'pt-1',
  name: 'Landing Page',
  slug: 'landing-page',
  schema: { fields },
  organizationId: 'org-1',
  createdAt: now,
  updatedAt: now,
  _count: { pages: 2 },
};

describe('Admin page type routes: API key access', () => {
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

  const asType = (type: 'READ' | 'WRITE') =>
    vi.mocked(prisma.apiToken.findUnique).mockResolvedValue({
      id: 'tok-1',
      type,
      expiresAt: null,
      organization: { id: 'org-1' },
    } as never);

  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(prisma.apiToken.update).mockReturnValue(Promise.resolve({}) as never);
    vi.mocked(prisma.pageType.findMany).mockResolvedValue([pageTypeRow] as never);
  });

  it('lists page types with their field definitions using a read key', async () => {
    asType('READ');
    const res = await request(app.server)
      .get('/v2/admin/page-types/')
      .query({ auth_token: readToken })
      .expect(200);

    expect(res.body.data[0]).toMatchObject({ slug: 'landing-page', page_count: 2 });
    expect(res.body.data[0].schema.fields).toEqual(fields);
    expect(prisma.pageType.findMany).toHaveBeenCalledWith(
      expect.objectContaining({ where: expect.objectContaining({ organizationId: 'org-1' }) })
    );
  });

  it('refuses to create a page type with a read key', async () => {
    asType('READ');
    await request(app.server)
      .post('/v2/admin/page-types/')
      .set('Authorization', `Bearer ${readToken}`)
      .send({ name: 'Landing Page', slug: 'landing-page', schema: { fields } })
      .expect(403);
  });

  it('allows a write key past the role check', async () => {
    asType('WRITE');
    const res = await request(app.server)
      .post('/v2/admin/page-types/')
      .set('Authorization', `Bearer ${writeToken}`)
      .send({ name: 'Landing Page', slug: 'landing-page', schema: { fields } });
    expect([401, 403]).not.toContain(res.status);
  });

  it('rejects requests with no credentials', async () => {
    await request(app.server).get('/v2/admin/page-types/').expect(401);
  });
});
