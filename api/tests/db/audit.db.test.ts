/** Spec 056: the API audit store against a real database. */
import { describe, it, expect, beforeAll, afterAll, beforeEach } from 'vitest';
import request from 'supertest';
import type { FastifyInstance } from 'fastify';
import { buildApp } from '../../src/app.js';
import { prisma } from '../../src/shared/database/client.js';
import { generateApiToken, hashToken } from '../../src/shared/auth/token.js';
import { AuditWriter, prismaAuditSink, setAuditWriter, getAuditWriter } from '../../src/shared/audit/writer.js';
import { listAuditEvents, auditEventsToCsv, pruneAuditEvents } from '../../src/modules/audit/audit.service.js';
import { createOrganization, createPageType } from './fixtures.js';

async function token(organizationId: string, type: 'READ' | 'WRITE') {
  const t = generateApiToken(type);
  await prisma.apiToken.create({ data: { name: type, token: hashToken(t), tokenPrefix: t.slice(0, 12), type, organizationId } });
  return t;
}

const DAY = 24 * 60 * 60 * 1000;

async function event(organizationId: string | null, data: Partial<Parameters<typeof prisma.auditEvent.create>[0]['data']> = {}) {
  return prisma.auditEvent.create({
    data: { organizationId, actorType: 'api_key', action: 'content.page.updated', ...data },
  });
}

describe('API audit store (database)', () => {
  let app: FastifyInstance;
  let orgId: string;
  let write: string;
  let read: string;

  beforeAll(async () => {
    setAuditWriter(new AuditWriter({ sink: prismaAuditSink, flushIntervalMs: 60_000 }));
    app = await buildApp({ logger: false });
    await app.ready();
  });
  afterAll(async () => {
    await app.close();
    setAuditWriter(null);
  });

  beforeEach(async () => {
    orgId = (await createOrganization('audit')).id;
    write = await token(orgId, 'WRITE');
    read = await token(orgId, 'READ');
  });

  it('names the action the same with or without the trailing slash on a create (the documented form has one)', async () => {
    await createPageType(orgId, 'landing');
    for (const [url, slug] of [['/v2/pages/', 'with-slash'], ['/v2/pages', 'without']] as const) {
      const res = await request(app.server).post(url).set('Authorization', `Bearer ${write}`).send({ page_type: 'landing', slug, fields: { headline: 'Hi' } });
      expect(res.status).toBe(202);
    }
    await getAuditWriter().flush();
    const rows = await prisma.auditEvent.findMany({ where: { organizationId: orgId }, orderBy: { timestamp: 'asc' } });
    expect(rows.map((r) => r.action)).toEqual(['content.page.created', 'content.page.created']);
  });

  it('records a page update made through the Admin proxy, naming the person and never the content', async () => {
    await createPageType(orgId, 'landing');
    const created = await request(app.server)
      .post('/v2/pages')
      .set('Authorization', `Bearer ${write}`)
      .set('X-Loomwork-Actor', 'ada@example.com')
      .send({ page_type: 'landing', slug: 'launch', title: 'Launch day', fields: { headline: 'Our confidential launch' } });
    expect(created.status).toBeLessThan(300);
    await getAuditWriter().flush();

    const rows = await prisma.auditEvent.findMany({ where: { organizationId: orgId } });
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ action: 'content.page.created', actorType: 'user', actorLabel: 'ada@example.com', outcome: 'success', method: 'POST' });
    expect(JSON.stringify(rows[0])).not.toContain('confidential');
    expect(JSON.stringify(rows[0])).not.toContain(write);
    expect((rows[0].metadata as { fields: string[] }).fields).toContain('fields.headline');
  });

  describe('GET /v2/admin/audit/', () => {
    beforeEach(async () => {
      const now = Date.now();
      await event(orgId, { action: 'content.page.updated', actorLabel: 'ada@example.com', resourceType: 'page', resourceId: 'landing/home', timestamp: new Date(now - 1000) });
      await event(orgId, { action: 'content.post.deleted', actorLabel: 'bob@example.com', resourceType: 'post', resourceId: 'hello', timestamp: new Date(now - 2000) });
      await event(orgId, { action: 'access.denied', outcome: 'denied', actorType: 'anonymous', status: 401, timestamp: new Date(now - 3000) });
      await event(orgId, { action: 'data.exported', actorLabel: 'ada@example.com', timestamp: new Date(now - 10 * DAY) });
      const other = await createOrganization('other');
      await event(other.id, { action: 'content.page.updated', actorLabel: 'eve@example.com' });
    });

    const get = (query: string, key = write) =>
      request(app.server).get(`/v2/admin/audit/${query}`).set('Authorization', `Bearer ${key}`);

    it('lists the organization\'s events, newest first, and nothing from other organizations', async () => {
      const res = await get('').expect(200);
      expect(res.body.data.map((e: { action: string }) => e.action)).toEqual([
        'content.page.updated',
        'content.post.deleted',
        'access.denied',
        'data.exported',
      ]);
      expect(JSON.stringify(res.body)).not.toContain('eve@example.com');
    });

    it('filters by action prefix, actor, resource, outcome, date range and text', async () => {
      expect((await get('?action=content.').expect(200)).body.data).toHaveLength(2);
      expect((await get('?actor=bob@').expect(200)).body.data.map((e: { action: string }) => e.action)).toEqual(['content.post.deleted']);
      expect((await get('?resource_type=page&resource_id=landing/home').expect(200)).body.data).toHaveLength(1);
      expect((await get('?outcome=denied').expect(200)).body.data).toHaveLength(1);
      const from = new Date(Date.now() - DAY).toISOString();
      expect((await get(`?from=${encodeURIComponent(from)}`).expect(200)).body.data).toHaveLength(3);
      const to = new Date(Date.now() - 5 * DAY).toISOString();
      expect((await get(`?to=${encodeURIComponent(to)}`).expect(200)).body.data.map((e: { action: string }) => e.action)).toEqual(['data.exported']);
      expect((await get('?q=hello').expect(200)).body.data).toHaveLength(1);
    });

    it('pages with a cursor', async () => {
      const first = await get('?limit=3').expect(200);
      expect(first.body.data).toHaveLength(3);
      expect(first.body.meta.next_cursor).toBeTruthy();
      const second = await get(`?limit=3&cursor=${encodeURIComponent(first.body.meta.next_cursor)}`).expect(200);
      expect(second.body.data.map((e: { action: string }) => e.action)).toEqual(['data.exported']);
      expect(second.body.meta.next_cursor).toBeNull();
    });

    it('needs a write key', async () => {
      await get('', read).expect(403);
    });

    it('exports CSV, and records the export', async () => {
      const res = await request(app.server).get('/v2/admin/audit/export.csv?action=content.').set('Authorization', `Bearer ${write}`).expect(200);
      expect(res.headers['content-type']).toContain('text/csv');
      const lines = res.text.trim().split('\n');
      expect(lines[0]).toBe('timestamp,actor_type,actor_id,actor_label,action,outcome,resource_type,resource_id,resource_name,method,path,status,request_id,ip,user_agent,metadata');
      expect(lines).toHaveLength(3);
      await getAuditWriter().flush();
      expect(await prisma.auditEvent.count({ where: { organizationId: orgId, action: 'audit.exported' } })).toBe(1);
    });
  });

  it('escapes CSV values (and defuses spreadsheet formulas)', () => {
    const csv = auditEventsToCsv([
      { timestamp: new Date('2026-12-01T00:00:00Z'), actorType: 'user', actorId: null, actorLabel: 'a,"b"', action: 'x', outcome: 'success', resourceType: null, resourceId: '=cmd()', resourceName: null, method: null, path: null, status: null, requestId: null, ip: null, userAgent: null, metadata: {} } as never,
    ]);
    const row = csv.trim().split('\n')[1];
    expect(row).toContain('"a,""b"""');
    expect(row).toContain("'=cmd()");
  });

  describe('pruning', () => {
    it('deletes events older than each organization\'s retention and records audit.pruned', async () => {
      await prisma.organization.update({ where: { id: orgId }, data: { auditRetention: '30d' } });
      const keep = await createOrganization('keep'); // retention: forever (default)
      const now = new Date('2027-03-01T00:00:00Z');
      await event(orgId, { timestamp: new Date(now.getTime() - 31 * DAY) });
      await event(orgId, { timestamp: new Date(now.getTime() - 40 * DAY) });
      await event(orgId, { timestamp: new Date(now.getTime() - 5 * DAY) });
      await event(keep.id, { timestamp: new Date(now.getTime() - 900 * DAY) });

      const result = await pruneAuditEvents({ now });
      expect(result.organizations).toEqual([
        expect.objectContaining({ organizationId: orgId, retention: '30d', deleted: 2 }),
      ]);

      const remaining = await prisma.auditEvent.findMany({ where: { organizationId: orgId }, orderBy: { timestamp: 'asc' } });
      expect(remaining.map((e) => e.action)).toEqual(['content.page.updated', 'audit.pruned']);
      expect(remaining[1]).toMatchObject({ actorType: 'system', resourceType: 'audit_log' });
      expect(remaining[1].metadata).toMatchObject({ deleted: 2, retention: '30d', cutoff: '2027-01-30T00:00:00.000Z' });
      expect(await prisma.auditEvent.count({ where: { organizationId: keep.id } })).toBe(1);
    });

    it('prunes earlier audit.pruned records too: they are subject to retention', async () => {
      await prisma.organization.update({ where: { id: orgId }, data: { auditRetention: '60d' } });
      const now = new Date('2027-03-01T00:00:00Z');
      await event(orgId, { action: 'audit.pruned', actorType: 'system', timestamp: new Date(now.getTime() - 90 * DAY) });
      await pruneAuditEvents({ now });
      const rows = await prisma.auditEvent.findMany({ where: { organizationId: orgId } });
      expect(rows).toHaveLength(1);
      expect(rows[0].metadata).toMatchObject({ deleted: 1 });
    });

    it('prunes a single organization when asked', async () => {
      const other = await createOrganization('other-30');
      await prisma.organization.updateMany({ data: { auditRetention: '30d' } });
      const now = new Date();
      await event(orgId, { timestamp: new Date(now.getTime() - 31 * DAY) });
      await event(other.id, { timestamp: new Date(now.getTime() - 31 * DAY) });
      await pruneAuditEvents({ now, organizationId: orgId });
      expect(await prisma.auditEvent.count({ where: { organizationId: other.id } })).toBe(1);
    });

    it('lists through the service with the same filters', async () => {
      await event(orgId, { action: 'content.page.updated' });
      const page = await listAuditEvents(orgId, { action: 'content.' }, { limit: 10 });
      expect(page.data).toHaveLength(1);
      expect(page.nextCursor).toBeNull();
    });
  });
});
