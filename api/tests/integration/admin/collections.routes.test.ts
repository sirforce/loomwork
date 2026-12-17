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
      JWT_SECRET: 'test-secret-key-that-is-32-characters-long',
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
    collection: {
      findMany: vi.fn(),
      findFirst: vi.fn(),
      create: vi.fn(),
    },
  },
}));

import { prisma } from '../../../src/shared/database/client.js';

const now = new Date('2026-12-16T00:00:00Z');
const collectionRow = {
  id: 'col-1',
  name: 'FAQs',
  key: 'faqs',
  schema: { fields: [{ name: 'Question', key: 'question', type: 'short_text', required: true }] },
  organizationId: 'org-1',
  createdAt: now,
  updatedAt: now,
  _count: { items: 3 },
};

const validBody = {
  name: 'FAQs',
  key: 'faqs',
  schema: { fields: [{ name: 'Question', key: 'question', type: 'short_text' }] },
};

describe('Admin collections routes: API key access', () => {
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
    vi.mocked(prisma.apiToken.update).mockReturnValue(Promise.resolve({}) as never);
    vi.mocked(prisma.apiToken.findUnique).mockImplementation((async () => ({
      id: 'tok-1',
      type: 'READ',
      expiresAt: null,
      organization: { id: 'org-1' },
    })) as never);
    vi.mocked(prisma.collection.findMany).mockResolvedValue([collectionRow] as never);
  });

  const asType = (type: 'READ' | 'WRITE') =>
    vi.mocked(prisma.apiToken.findUnique).mockImplementation((async () => ({
      id: 'tok-1',
      type,
      expiresAt: null,
      organization: { id: 'org-1' },
    })) as never);

  it('lists collections with a read key in the query string', async () => {
    const res = await request(app.server)
      .get('/v2/admin/collections/')
      .query({ auth_token: readToken })
      .expect(200);

    expect(res.body.data[0]).toMatchObject({ key: 'faqs', item_count: 3 });
    expect(res.body.data[0].schema.fields).toEqual([
      { name: 'Question', key: 'question', type: 'short_text', required: true },
    ]);
    expect(prisma.collection.findMany).toHaveBeenCalledWith(
      expect.objectContaining({ where: { organizationId: 'org-1' } })
    );
  });

  it('refuses to create a collection with a read key', async () => {
    await request(app.server)
      .post('/v2/admin/collections/')
      .set('Authorization', `Bearer ${readToken}`)
      .send(validBody)
      .expect(403);
    expect(prisma.collection.create).not.toHaveBeenCalled();
  });

  it('creates a collection with a write key, scoped to the key organization', async () => {
    asType('WRITE');
    vi.mocked(prisma.collection.findFirst).mockResolvedValue(null as never);
    vi.mocked(prisma.collection.create).mockResolvedValue(collectionRow as never);

    await request(app.server)
      .post('/v2/admin/collections/')
      .set('Authorization', `Bearer ${writeToken}`)
      .send(validBody)
      .expect(201);

    expect(prisma.collection.create).toHaveBeenCalledWith(
      expect.objectContaining({ data: expect.objectContaining({ organizationId: 'org-1' }) })
    );
  });

  it('still accepts an admin JWT', async () => {
    const jwt = app.jwt.sign({ sub: 'user-1', org: 'org-1', role: 'VIEWER' });
    await request(app.server)
      .get('/v2/admin/collections/')
      .set('Authorization', `Bearer ${jwt}`)
      .expect(200);
  });

  it('rejects requests with no credentials', async () => {
    await request(app.server).get('/v2/admin/collections/').expect(401);
  });
});
