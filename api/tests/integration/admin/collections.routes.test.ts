import { describe, it, expect, beforeAll, afterAll, vi, beforeEach } from 'vitest';
import request from 'supertest';
import type { FastifyInstance } from 'fastify';
import { buildApp } from '../../../src/app.js';
import { generateApiToken } from '../../../src/shared/auth/token.js';
import { resetEnvCache } from '../../../src/config/env.js';
import { resetConfigCache } from '../../../src/config/index.js';

// Its history is tested on a real database (tests/db)
vi.mock('../../../src/modules/content-model/history-store.js', async (original) => ({ ...(await original<object>()), recordModel: vi.fn() }));
vi.mock('../../../src/shared/database/client.js', () => {
  const prisma = {
    $transaction: vi.fn((work: (tx: unknown) => unknown) => work(prisma)),
    $executeRaw: vi.fn(),
    user: {
      findUnique: vi.fn(),
    },
    apiToken: {
      findUnique: vi.fn(),
      update: vi.fn(),
    },
    collection: {
      findMany: vi.fn(),
      findFirst: vi.fn(),
      create: vi.fn(),
    },
  };
  return { prisma };
});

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
    process.env.LEGACY_ADMIN_AUTH = 'true';
    process.env.JWT_SECRET = 'test-jwt-secret-not-a-known-default-value-32c';
    resetEnvCache();
    resetConfigCache();
    app = await buildApp({ logger: false });
    await app.ready();
    readToken = generateApiToken('READ');
    writeToken = generateApiToken('WRITE');
  });

  afterAll(async () => {
    await app.close();
  });

  beforeEach(() => {
    vi.mocked(prisma.user.findUnique).mockReset();
    vi.mocked(prisma.apiToken.findUnique).mockReset();
    vi.mocked(prisma.apiToken.update).mockReset();
    vi.mocked(prisma.collection.findMany).mockReset();
    vi.mocked(prisma.collection.findFirst).mockReset();
    vi.mocked(prisma.collection.create).mockReset();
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
    vi.mocked(prisma.user.findUnique).mockResolvedValue({
      id: 'user-1',
      organizationId: 'org-1',
      role: 'VIEWER',
      isActive: true,
    } as never);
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
