import { describe, it, expect, beforeAll, afterAll, vi, beforeEach } from 'vitest';
import request from 'supertest';
import type { FastifyInstance } from 'fastify';
import { buildApp } from '../../../src/app.js';
import { generateApiToken, hashToken } from '../../../src/shared/auth/token.js';
import { AuditWriter, setAuditWriter } from '../../../src/shared/audit/writer.js';

vi.mock('../../../src/config/env.js', async (importOriginal) => {
  const original = (await importOriginal()) as Record<string, unknown>;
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
      CORS_ORIGINS: ['http://localhost:3801'],
      RATE_LIMIT_MAX: 1000,
      RATE_LIMIT_WINDOW_MS: 60000,
    })),
  };
});

vi.mock('../../../src/shared/database/client.js', () => ({
  prisma: {
    apiToken: { findUnique: vi.fn(), update: vi.fn() },
    form: { findMany: vi.fn(async () => [{ id: 'f1', definition: { fields: [{ key: 'email', type: 'email' }, { key: 'note', type: 'long_text' }, { key: 'topic', type: 'single_choice' }] } }]) },
  },
}));

const submission = {
  id: 's1', form: 'contact', form_id: 'f1', name: 'Ada Lovelace', email: 'ada@example.com', message: 'Hello there',
  answers: { email: 'ada@example.com', note: 'Call me', topic: 'catering' }, fields: {}, hidden: {}, meta: {}, assignee: null,
};
vi.mock('../../../src/modules/forms/inbox.service.js', async (importOriginal) => ({
  ...((await importOriginal()) as object),
  listFormSubmissions: vi.fn(async () => ({ data: [submission], meta: { count: 1 } })),
  getSubmission: vi.fn(async () => submission),
  exportSubmissions: vi.fn(async () => ({ filename: 'contact.csv', body: 'name,email\nAda Lovelace,ada@example.com\n' })),
}));
vi.mock('../../../src/modules/commerce/orders.js', async (importOriginal) => ({
  ...((await importOriginal()) as object),
  listOrders: vi.fn(async () => ({ data: [{ id: 'o1', email: 'ada@example.com', name: 'Ada Lovelace', total: 1200, notes: null, shipping_address: null }], meta: { count: 1 } })),
}));
vi.mock('../../../src/modules/commerce/credentials.js', async (importOriginal) => ({
  ...((await importOriginal()) as object),
  providerConfig: vi.fn(async () => null),
}));
vi.mock('../../../src/modules/audit/audit.service.js', async (importOriginal) => ({
  ...((await importOriginal()) as object),
  listAuditEvents: vi.fn(async () => ({
    data: [{ id: 'a1', timestamp: new Date(0), actorType: 'user', actorId: 't', actorLabel: 'owner@example.com', action: 'x', outcome: 'success', resourceType: null, resourceId: null, resourceName: null, method: 'GET', path: '/', status: 200, requestId: 'r', ip: '203.0.113.9', userAgent: 'UA', metadata: {} }],
    nextCursor: null,
  })),
}));

import { prisma } from '../../../src/shared/database/client.js';
import { wantsMasking } from '../../../src/shared/privacy/plugin.js';

const org = { id: 'org-1', name: 'Acme', slug: 'acme' };
const write = generateApiToken('WRITE');
const MASK = 'X-Loomwork-Mask-Personal-Data';

describe('masked responses for the demo visitor (spec 058 §2)', () => {
  let app: FastifyInstance;

  beforeAll(async () => {
    process.env.PROVISIONING_SECRET = 'p'.repeat(40);
    app = await buildApp({ logger: false });
    await app.ready();
  });
  afterAll(async () => {
    delete process.env.PROVISIONING_SECRET;
    await app.close();
  });

  beforeEach(() => {
    setAuditWriter(new AuditWriter({ sink: { write: async () => {} }, flushIntervalMs: 60_000 }));
    vi.mocked(prisma.apiToken.findUnique).mockImplementation((async (args: { where: { token: string } }) => {
      const isWrite = args.where.token === hashToken(write);
      return { id: isWrite ? 'tw' : 'tr', type: isWrite ? 'WRITE' : 'READ', tokenPrefix: 'x', organizationId: org.id, organization: org, expiresAt: null };
    }) as never);
    vi.mocked(prisma.apiToken.update).mockResolvedValue({} as never);
  });

  it('masks inbox entries with the header and a write key', async () => {
    const res = await request(app.server).get('/v2/admin/forms/f1/submissions/').set('Authorization', `Bearer ${write}`).set(MASK, 'true').expect(200);
    expect(res.body.data[0]).toMatchObject({ name: 'A••• L•••', email: 'a•••@e•••.com', message: '[hidden in the demo]', answers: { email: 'a•••@e•••.com', note: '[hidden in the demo]', topic: 'catering' } });
    expect(JSON.stringify(res.body)).not.toMatch(/Lovelace|ada@example/);
  });

  it('masks a single entry, orders and audit events', async () => {
    const one = await request(app.server).get('/v2/admin/forms/submissions/s1/').set('Authorization', `Bearer ${write}`).set(MASK, 'true').expect(200);
    expect(one.body.data.email).toBe('a•••@e•••.com');
    const orders = await request(app.server).get('/v2/admin/commerce/orders/').set('Authorization', `Bearer ${write}`).set(MASK, 'true').expect(200);
    expect(orders.body.data[0]).toMatchObject({ email: 'a•••@e•••.com', name: 'A••• L•••', total: 1200 });
    const audit = await request(app.server).get('/v2/admin/audit/').set('Authorization', `Bearer ${write}`).set(MASK, 'true').expect(200);
    expect(audit.body.data[0].actor.label).toBe('o•••@e•••.com');
    expect(audit.body.data[0].request.ip).toBe('203.•.•.•');
  });

  it('does not mask without the header', async () => {
    const res = await request(app.server).get('/v2/admin/forms/f1/submissions/').set('Authorization', `Bearer ${write}`).expect(200);
    expect(res.body.data[0].email).toBe('ada@example.com');
  });

  it('honours the header only with a write key or the provisioning secret', () => {
    const req = (extra: Record<string, unknown>) => ({ headers: { 'x-loomwork-mask-personal-data': 'true' }, ...extra }) as never;
    expect(wantsMasking(req({ tokenType: 'WRITE' }))).toBe(true);
    expect(wantsMasking(req({ provisioning: true }))).toBe(true);
    expect(wantsMasking(req({ tokenType: 'READ' }))).toBe(false);
    expect(wantsMasking(req({}))).toBe(false);
    expect(wantsMasking({ headers: { 'x-loomwork-mask-personal-data': 'false' }, tokenType: 'WRITE' } as never)).toBe(false);
  });

  it('refuses exports when masking is on, and allows them otherwise', async () => {
    await request(app.server).get('/v2/admin/forms/f1/export.csv').set('Authorization', `Bearer ${write}`).set(MASK, 'true').expect(403);
    const ok = await request(app.server).get('/v2/admin/forms/f1/export.csv').set('Authorization', `Bearer ${write}`).expect(200);
    expect(ok.text).toContain('Ada Lovelace');
  });
});
