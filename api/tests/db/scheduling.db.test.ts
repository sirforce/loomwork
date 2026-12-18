/**
 * Scheduling is scoped to the caller's organization: a key of one tenant must
 * not schedule, publish, unpublish or learn the title of another tenant's
 * content, and one schedule that cannot run must not stop the others.
 */
import { describe, it, expect, beforeAll, afterAll, beforeEach } from 'vitest';
import request from 'supertest';
import type { FastifyInstance } from 'fastify';
import { buildApp } from '../../src/app.js';
import { prisma } from '../../src/shared/database/client.js';
import { generateApiToken, hashToken } from '../../src/shared/auth/token.js';
import { schedulingService } from '../../src/modules/scheduling/scheduling.service.js';
import { AuditWriter, setAuditWriter, getAuditWriter } from '../../src/shared/audit/writer.js';
import type { AuditEventInput } from '../../src/shared/audit/types.js';
import { createOrganization } from './fixtures.js';

async function token(organizationId: string, type: 'READ' | 'WRITE') {
  const t = generateApiToken(type);
  await prisma.apiToken.create({ data: { name: type, token: hashToken(t), tokenPrefix: t.slice(0, 12), type, organizationId } });
  return t;
}

const past = (minutes: number) => new Date(Date.now() - minutes * 60_000);
const future = () => new Date(Date.now() + 24 * 60 * 60_000).toISOString();

async function pageWithTitle(organizationId: string, slug: string, title: string, status: 'DRAFT' | 'PUBLISHED' = 'DRAFT') {
  return prisma.page.create({
    data: {
      organizationId, slug, status, ...(status === 'PUBLISHED' && { publishedAt: past(60) }),
      versions: { create: [{ locale: 'en', versionNumber: 1, status, title, fields: {}, isDraft: status === 'DRAFT' }] },
    },
  });
}

describe('Scheduling tenant isolation (database)', () => {
  let app: FastifyInstance;
  let events: AuditEventInput[];
  let orgA: string;
  let orgB: string;
  let writeA: string;
  let readA: string;
  let writeB: string;

  beforeAll(async () => {
    app = await buildApp({ logger: false });
    await app.ready();
  });
  afterAll(async () => {
    await app.close();
    setAuditWriter(null);
  });

  beforeEach(async () => {
    events = [];
    setAuditWriter(new AuditWriter({ sink: { write: async (batch) => void events.push(...batch) }, flushIntervalMs: 60_000 }));
    orgA = (await createOrganization('org-a')).id;
    orgB = (await createOrganization('org-b')).id;
    writeA = await token(orgA, 'WRITE');
    readA = await token(orgA, 'READ');
    writeB = await token(orgB, 'WRITE');
  });

  const schedule = (key: string, type: string, id: string, body: object) =>
    request(app.server).post(`/v2/content/${type}/${id}/schedule/`).set('Authorization', `Bearer ${key}`).send(body);

  describe('routes', () => {
    it("refuses a schedule for another organization's content", async () => {
      const victim = await pageWithTitle(orgA, 'home', 'Tenant A home', 'PUBLISHED');

      const res = await schedule(writeB, 'page', victim.id, { schedule_type: 'one_time', publish_at: future(), unpublish_at: future() });

      expect(res.status).toBe(404);
      expect(await prisma.contentSchedule.count()).toBe(0);
    });

    it('refuses a schedule for content that does not exist or was deleted', async () => {
      const gone = await pageWithTitle(orgA, 'gone', 'Gone');
      await prisma.page.update({ where: { id: gone.id }, data: { deletedAt: new Date() } });

      for (const id of ['does-not-exist', gone.id]) {
        const res = await schedule(writeA, 'page', id, { schedule_type: 'one_time', publish_at: future() });
        expect(res.status, id).toBe(404);
      }
      expect(await prisma.contentSchedule.count()).toBe(0);
    });

    it('rejects a time zone that is not an IANA zone', async () => {
      const own = await pageWithTitle(orgA, 'mine', 'Mine');
      const res = await schedule(writeA, 'page', own.id, { schedule_type: 'one_time', publish_at: future(), timezone: 'Mars/Olympus' });
      expect(res.status).toBe(400);
    });

    it("creates, reads, lists and cancels a schedule for the caller's own content", async () => {
      const own = await pageWithTitle(orgA, 'launch', 'Launch day');

      const created = await schedule(writeA, 'page', own.id, { schedule_type: 'one_time', publish_at: future(), timezone: 'Europe/London' });
      expect(created.status).toBe(202);

      const one = await request(app.server).get(`/v2/content/page/${own.id}/schedule/`).set('Authorization', `Bearer ${writeA}`);
      expect(one.status).toBe(200);
      expect(one.body.data.status).toBe('pending');

      const list = await request(app.server).get('/v2/schedules/').set('Authorization', `Bearer ${writeA}`);
      expect(list.status).toBe(200);
      expect(list.body.data).toHaveLength(1);
      expect(list.body.data[0]).toMatchObject({ content_id: own.id, content_title: 'Launch day' });

      const cancelled = await request(app.server).delete(`/v2/content/page/${own.id}/schedule/`).set('Authorization', `Bearer ${writeA}`);
      expect(cancelled.status).toBe(202);
    });

    it('needs a write key to read schedules: they name unpublished content', async () => {
      const own = await pageWithTitle(orgA, 'embargoed', 'Embargoed announcement');
      await schedule(writeA, 'page', own.id, { schedule_type: 'embargo', publish_at: future() });

      const list = await request(app.server).get(`/v2/schedules/?auth_token=${readA}`);
      expect(list.status).toBe(403);
      expect(JSON.stringify(list.body)).not.toContain('Embargoed');

      const one = await request(app.server).get(`/v2/content/page/${own.id}/schedule/?auth_token=${readA}`);
      expect(one.status).toBe(403);
    });

    it("never shows another organization's content title in the list", async () => {
      const victim = await pageWithTitle(orgA, 'secret', 'Tenant A unreleased title');
      // A row as an older version could have stored it: organization B, content of organization A
      await prisma.contentSchedule.create({
        data: { organizationId: orgB, contentType: 'PAGE', contentId: victim.id, scheduleType: 'EMBARGO', publishAt: new Date(future()), status: 'PENDING', nextExecutionAt: new Date(future()) },
      });

      const list = await request(app.server).get('/v2/schedules/').set('Authorization', `Bearer ${writeB}`);
      expect(list.status).toBe(200);
      expect(list.body.data).toHaveLength(1);
      expect(JSON.stringify(list.body)).not.toContain('Tenant A unreleased title');
    });
  });

  describe('executor', () => {
    it("does not publish another organization's content, and cancels the schedule", async () => {
      const victim = await pageWithTitle(orgA, 'draft', 'Draft');
      const bad = await prisma.contentSchedule.create({
        data: { organizationId: orgB, contentType: 'PAGE', contentId: victim.id, scheduleType: 'ONE_TIME', publishAt: past(5), status: 'PENDING' },
      });

      const result = await schedulingService.processPendingSchedules();

      expect(result).toMatchObject({ published: 0, failed: 1 });
      expect((await prisma.page.findUnique({ where: { id: victim.id } }))?.status).toBe('DRAFT');
      expect((await prisma.contentSchedule.findUnique({ where: { id: bad.id } }))?.status).toBe('CANCELLED');
    });

    it("does not unpublish another organization's content", async () => {
      const victim = await pageWithTitle(orgA, 'home', 'Home', 'PUBLISHED');
      await prisma.contentSchedule.create({
        data: { organizationId: orgB, contentType: 'PAGE', contentId: victim.id, scheduleType: 'ONE_TIME', publishAt: past(10), unpublishAt: past(5), status: 'ACTIVE' },
      });

      const result = await schedulingService.processPendingSchedules();

      expect(result).toMatchObject({ unpublished: 0, failed: 1 });
      expect((await prisma.page.findUnique({ where: { id: victim.id } }))?.status).toBe('PUBLISHED');
    });

    it('marks a schedule that cannot run as failed and still runs the others', async () => {
      const first = await pageWithTitle(orgA, 'first', 'First');
      const second = await pageWithTitle(orgB, 'second', 'Second');
      const row = (organizationId: string, contentId: string, createdAt: Date) =>
        prisma.contentSchedule.create({
          data: { organizationId, contentType: 'PAGE', contentId, scheduleType: 'ONE_TIME', publishAt: past(5), status: 'PENDING', createdAt },
        });
      await row(orgA, first.id, past(30));
      const missing = await row(orgA, 'content-that-was-hard-deleted', past(20));
      await row(orgB, second.id, past(10));

      const result = await schedulingService.processPendingSchedules();

      expect(result).toMatchObject({ processed: 3, published: 2, failed: 1 });
      expect((await prisma.page.findUnique({ where: { id: first.id } }))?.status).toBe('PUBLISHED');
      expect((await prisma.page.findUnique({ where: { id: second.id } }))?.status).toBe('PUBLISHED');
      expect((await prisma.contentSchedule.findUnique({ where: { id: missing.id } }))?.status).toBe('CANCELLED');

      await getAuditWriter().flush();
      const failure = events.find((e) => e.action === 'content.schedule.failed');
      expect(failure).toMatchObject({ organizationId: orgA, actorType: 'system', outcome: 'failure', resourceId: 'content-that-was-hard-deleted' });

      // The failed schedule is not picked up again
      expect(await schedulingService.processPendingSchedules()).toMatchObject({ processed: 0, failed: 0 });
    });

    it("publishes the caller's own content when its time comes", async () => {
      const own = await pageWithTitle(orgA, 'launch', 'Launch');
      await prisma.contentSchedule.create({
        data: { organizationId: orgA, contentType: 'PAGE', contentId: own.id, scheduleType: 'EMBARGO', publishAt: past(1), status: 'PENDING' },
      });

      expect(await schedulingService.processPendingSchedules()).toMatchObject({ processed: 1, published: 1, failed: 0 });
      expect((await prisma.page.findUnique({ where: { id: own.id } }))?.status).toBe('PUBLISHED');
      await getAuditWriter().flush();
      expect(events.find((e) => e.action === 'content.page.published')).toMatchObject({ organizationId: orgA, actorLabel: 'scheduler' });
    });
  });
});
