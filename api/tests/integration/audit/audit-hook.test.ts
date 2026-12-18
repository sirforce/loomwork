import { describe, it, expect, beforeAll, afterAll, vi, beforeEach } from 'vitest';
import request from 'supertest';
import type { FastifyInstance } from 'fastify';
import { buildApp } from '../../../src/app.js';
import { generateApiToken } from '../../../src/shared/auth/token.js';
import { AuditWriter, setAuditWriter } from '../../../src/shared/audit/writer.js';
import type { AuditEventInput } from '../../../src/shared/audit/types.js';
import { AUDIT_ROUTES, isAuditedRoute } from '../../../src/shared/audit/route-map.js';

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
  prisma: { apiToken: { findUnique: vi.fn(), update: vi.fn() } },
}));
vi.mock('../../../src/modules/transfer/export.service.js', () => ({
  exportPackage: vi.fn(async () => ({ format: 'loomwork-package', version: 1, source: { slug: 'acme' }, scope: { kind: 'full' }, pages: [] })),
}));
vi.mock('../../../src/modules/transfer/import.service.js', () => ({
  importPackage: vi.fn(async () => ({
    dry_run: false,
    mode: 'merge',
    created: { pages: 2 },
    updated: { posts: 1 },
    skipped: {},
    deleted: {},
    warnings: ['one'],
  })),
}));
vi.mock('../../../src/modules/transfer/backup.service.js', () => ({
  createBackup: vi.fn(async () => ({ id: 'b1' })),
  listBackups: vi.fn(async () => [{ id: 'b1' }]),
  getBackupPackage: vi.fn(async () => ({ format: 'loomwork-package', source: { slug: 'acme' }, scope: { kind: 'full' } })),
  restoreBackup: vi.fn(async () => ({ dry_run: false, mode: 'replace', created: { pages: 1 }, updated: {}, skipped: {}, deleted: { pages: 3 }, warnings: [] })),
  deleteBackup: vi.fn(async () => {}),
}));

import { prisma } from '../../../src/shared/database/client.js';

const org = { id: 'org-1', name: 'Acme', slug: 'acme' };

describe('audit capture hook (spec 056)', () => {
  let app: FastifyInstance;
  let events: AuditEventInput[];
  let writer: AuditWriter;
  const write = generateApiToken('WRITE');
  const read = generateApiToken('READ');

  async function recorded(): Promise<AuditEventInput[]> {
    await writer.flush();
    return events;
  }

  beforeAll(async () => {
    app = await buildApp({ logger: false });
    await app.ready();
  });
  afterAll(async () => {
    await app.close();
  });

  beforeEach(() => {
    events = [];
    writer = new AuditWriter({ sink: { write: async (batch) => void events.push(...batch) }, flushIntervalMs: 60_000 });
    setAuditWriter(writer);
    vi.mocked(prisma.apiToken.findUnique).mockImplementation((async (args: { where: { token: string } }) => {
      const isWrite = args.where.token === (await import('../../../src/shared/auth/token.js')).hashToken(write);
      return {
        id: isWrite ? 'tok-write' : 'tok-read',
        type: isWrite ? 'WRITE' : 'READ',
        tokenPrefix: isWrite ? write.slice(0, 12) : read.slice(0, 12),
        organizationId: org.id,
        organization: org,
        expiresAt: null,
      };
    }) as never);
    vi.mocked(prisma.apiToken.update).mockResolvedValue({} as never);
  });

  it('records a mutation with action, resource, request context and the person from X-Loomwork-Actor', async () => {
    await request(app.server)
      .post('/v2/admin/backups/b1/restore/')
      .set('Authorization', `Bearer ${write}`)
      .set('X-Loomwork-Actor', 'ada@example.com')
      .set('User-Agent', 'audit-test')
      .set('X-Request-Id', 'req-123')
      .send({ mode: 'replace' })
      .expect(200);

    const [event] = await recorded();
    expect(event).toMatchObject({
      organizationId: 'org-1',
      actorType: 'user',
      actorId: 'tok-write',
      actorLabel: 'ada@example.com',
      action: 'data.backup.restored',
      outcome: 'success',
      resourceType: 'backup',
      resourceId: 'b1',
      method: 'POST',
      path: '/v2/admin/backups/b1/restore/',
      status: 200,
      requestId: 'req-123',
      userAgent: 'audit-test',
    });
    // Restores and imports record their counts
    expect(event.metadata).toMatchObject({ counts: { created: { pages: 1 }, deleted: { pages: 3 } } });
  });

  it('records imports with counts, never the package content', async () => {
    await request(app.server)
      .post('/v2/admin/import/')
      .set('Authorization', `Bearer ${write}`)
      .send({ package: { pages: [{ slug: 'top-secret', fields: { headline: 'Confidential headline' } }] } })
      .expect(200);
    const [event] = await recorded();
    expect(event.action).toBe('data.imported');
    expect(event.metadata).toMatchObject({ counts: { created: { pages: 2 }, updated: { posts: 1 }, warnings: 1 } });
    expect(JSON.stringify(event)).not.toContain('Confidential headline');
    expect(JSON.stringify(event)).not.toContain('top-secret');
  });

  it('never records a backup password or its hint, on a backup, a restore or an import (spec 064)', async () => {
    const password = 'correct horse battery staple';
    const hint = 'the horse one';
    await request(app.server).post('/v2/admin/backups/').set('Authorization', `Bearer ${write}`).send({ level: 'everything', password, hint }).expect(201);
    await request(app.server).post('/v2/admin/backups/b1/restore/').set('Authorization', `Bearer ${write}`).send({ password, dry_run: true }).expect(200);
    await request(app.server).post('/v2/admin/import/').set('Authorization', `Bearer ${write}`).send({ package: { pages: [] }, password }).expect(200);
    const events = await recorded();
    expect(events).toHaveLength(3);
    expect(events[0]!.metadata).toMatchObject({ level: 'everything' });
    const text = JSON.stringify(events);
    expect(text).not.toContain(password);
    expect(text).not.toContain(hint);
  });

  it('does not record plain reads', async () => {
    await request(app.server).get('/v2/admin/backups/').set('Authorization', `Bearer ${write}`).expect(200);
    expect(await recorded()).toEqual([]);
  });

  it('records reads that export data', async () => {
    await request(app.server).get('/v2/admin/backups/b1/').set('Authorization', `Bearer ${write}`).expect(200);
    const [event] = await recorded();
    expect(event).toMatchObject({ action: 'data.backup.downloaded', resourceId: 'b1', actorType: 'api_key', actorLabel: write.slice(0, 12) });
  });

  it('ignores X-Loomwork-Actor on a read key, and records the denial', async () => {
    await request(app.server)
      .post('/v2/admin/export/')
      .set('Authorization', `Bearer ${read}`)
      .set('X-Loomwork-Actor', 'mallory@example.com')
      .send({})
      .expect(403);
    const [event] = await recorded();
    expect(event).toMatchObject({
      actorType: 'api_key',
      actorId: 'tok-read',
      actorLabel: read.slice(0, 12),
      action: 'access.denied',
      outcome: 'denied',
      status: 403,
      metadata: expect.objectContaining({ attempted: 'data.exported' }),
    });
    expect(JSON.stringify(event)).not.toContain('mallory');
  });

  it('records 401s, without the token in the path', async () => {
    await request(app.server).get(`/v2/pages/landing/?auth_token=${read.slice(0, 9)}bad`).expect(401);
    const [event] = await recorded();
    expect(event).toMatchObject({ action: 'access.denied', outcome: 'denied', status: 401, actorType: 'anonymous' });
    expect(event.path).toBe('/v2/pages/landing/');
    expect(JSON.stringify(event)).not.toContain('auth_token');
  });

  it('records failed mutations with outcome failure', async () => {
    await request(app.server)
      .post('/v2/admin/backups/')
      .set('Authorization', `Bearer ${write}`)
      .send({ label: 'x'.repeat(500) })
      .expect(422);
    const [event] = await recorded();
    expect(event).toMatchObject({ action: 'data.backup.created', outcome: 'failure', status: 422 });
  });

  it('never fails the request when the audit store fails', async () => {
    setAuditWriter(new AuditWriter({ sink: { write: async () => { throw new Error('down'); } }, onError: () => {} }));
    await request(app.server).post('/v2/admin/backups/').set('Authorization', `Bearer ${write}`).send({}).expect(201);
  });

  describe('route coverage', () => {
    it('maps every mutating route to an audit action', () => {
      const mutating = app.auditRouteTable.filter((r) => r.method !== 'GET' && r.method !== 'HEAD' && isAuditedRoute(r.method, r.url));
      expect(mutating.length).toBeGreaterThan(50);
      const unmapped = mutating.map((r) => `${r.method} ${r.url}`).filter((key) => !AUDIT_ROUTES[key]);
      expect(unmapped).toEqual([]);
    });

    it('has no stale mappings for routes that no longer exist', () => {
      // JWT-only admin routes register only when LEGACY_ADMIN_AUTH=true; workflow/bulk/preview
      // stay unregistered until spec 051. Their map entries remain so denials and a future
      // re-enable stay audited.
      const gated = new Set([
        'POST /v2/admin/auth/login',
        'POST /v2/admin/auth/logout',
        'POST /v2/admin/auth/password',
        'POST /v2/admin/users/invite',
        'PATCH /v2/admin/users/:id',
        'DELETE /v2/admin/users/:id',
        'POST /v2/admin/tokens',
        'DELETE /v2/admin/tokens/:id',
        'PATCH /v2/admin/organization',
        'POST /v2/admin/locales',
        'PATCH /v2/admin/locales/default',
        'POST /v2/admin/authors',
        'PATCH /v2/admin/authors/:id',
        'DELETE /v2/admin/authors/:id',
      ]);
      const existing = new Set(app.auditRouteTable.map((r) => `${r.method} ${r.url}`));
      expect(Object.keys(AUDIT_ROUTES).filter((key) => !existing.has(key) && !gated.has(key))).toEqual([]);
    });
  });
});
