/**
 * Scheduling as the Admin UI's Schedule card and Content → Scheduled use it (spec 083, step 2): who may schedule,
 * what a schedule may say, what a run puts on the site (the newest saved version, through the content services:
 * a version, the events, the hooks, whoever has the item open), what is kept of a run that could not be done, and
 * what the read-only demo visitor is shown.
 */
import { describe, it, expect, beforeAll, afterAll, beforeEach, vi } from 'vitest';

const { add } = vi.hoisted(() => ({ add: vi.fn(async () => ({})) }));
vi.mock('../../src/jobs/webhooks/webhook.queue.js', () => ({ getWebhookQueue: () => ({ add }) }));

import type { FastifyInstance } from 'fastify';
import { buildApp } from '../../src/app.js';
import { prisma } from '../../src/shared/database/client.js';
import { getAuditWriter } from '../../src/shared/audit/writer.js';
import { onContentSaved } from '../../src/modules/versions/stale.js';
import { schedulingService } from '../../src/modules/scheduling/scheduling.service.js';
import { getVersionsToDelete } from '../../src/jobs/version-cleanup/version-cleanup.worker.js';
import { DEFAULT_RETENTION_CONFIG } from '../../src/jobs/version-cleanup/version-cleanup.types.js';
import { createAccessFixture, type AccessFixture } from './fixtures.js';

describe('scheduling for the Schedule card (database)', () => {
  let app: FastifyInstance;
  let fx: AccessFixture;
  let key: Record<string, string>;
  let org: string;
  type Res = Awaited<ReturnType<FastifyInstance['inject']>>;
  const call = (method: 'GET' | 'POST' | 'PATCH' | 'DELETE', url: string, payload?: unknown, headers: Record<string, string> | null = key): Promise<Res> =>
    app.inject({ method, url, ...(headers && { headers }), ...(payload !== undefined && { payload: payload as object }) });
  const pageId = async (slug = 'guide') => (await prisma.page.findFirstOrThrow({ where: { organizationId: org, slug } })).id;
  const path = async (slug = 'guide') => `/v2/content/page/${await pageId(slug)}/schedule/`;
  const live = async (slug = 'guide') => await call('GET', `/v2/pages/*/${slug}/`, undefined, fx.bearer(fx.env.aDev.read));
  const editor = async (slug = 'guide') => (await call('GET', `/v2/pages/*/${slug}/?preview=1`)).json().data;
  const events = () => add.mock.calls.map((c) => (c[1] as { event: string }).event);
  const rows = async (slug = 'guide') => (await prisma.pageVersion.findMany({ where: { pageId: await pageId(slug) }, orderBy: { versionNumber: 'asc' } })).map((v) => [v.versionNumber, v.status, v.isDraft]);
  const inMinutes = (n: number) => new Date(Date.now() + n * 60_000).toISOString();
  const row = async (slug = 'guide') => prisma.contentSchedule.findFirstOrThrow({ where: { organizationId: org, contentId: await pageId(slug) } });
  /** Its time has come: what the worker finds a minute later */
  const due = async (slug = 'guide', what: 'publishAt' | 'unpublishAt' = 'publishAt') => prisma.contentSchedule.updateMany({ where: { organizationId: org, contentId: await pageId(slug) }, data: { [what]: new Date(Date.now() - 30_000), nextExecutionAt: new Date(Date.now() - 30_000) } });
  const audit = async (action: string) => {
    await getAuditWriter().flush();
    return prisma.auditEvent.findMany({ where: { organizationId: org, action }, orderBy: { timestamp: 'asc' } });
  };

  beforeAll(async () => {
    app = await buildApp({ logger: false });
    await app.ready();
  });
  afterAll(async () => app.close());
  beforeEach(async () => {
    add.mockClear();
    fx = await createAccessFixture();
    key = fx.bearer(fx.env.aDev.write);
    org = fx.env.aDev.id;
    await prisma.webhook.create({ data: { organizationId: org, name: 'Site', url: 'https://hooks.example/site', events: ['PAGE_ALL', 'POST_ALL', 'COLLECTION_ITEM_ALL'], isActive: true } });
    // Live, with a draft that waits over it
    await call('POST', '/v2/pages/', { page_type: null, slug: 'guide', status: 'published', fields: { title: 'Guide', body: 'Live text' } }, fx.as('aAdmin', 'aDev')!);
    await call('PATCH', '/v2/pages/*/guide/', { status: 'draft', fields: { body: 'Draft text' } }, fx.as('aEditor', 'aDev')!);
    // Never published
    await call('POST', '/v2/pages/', { page_type: null, slug: 'launch', status: 'draft', fields: { title: 'Launch', body: 'Not yet' } });
    add.mockClear();
  });

  describe('making, reading and cancelling', () => {
    it('an Editor schedules; the schedule says who made it and when; a Viewer reads it and changes nothing', async () => {
      const at = inMinutes(60);
      const made = await call('POST', await path(), { schedule_type: 'one_time', publish_at: at, timezone: 'Europe/London' }, fx.as('aEditor', 'aDev')!);
      expect(made.statusCode, made.body).toBe(202);
      expect(made.json().data).toMatchObject({ schedule_type: 'one_time', status: 'pending', publish_at: at, unpublish_at: null, timezone: 'Europe/London', created_by: { type: 'person', name: fx.people.aEditor.email }, failure: null, replaced: false });
      expect(Date.parse(made.json().data.created_at)).toBeGreaterThan(Date.now() - 60_000);

      const viewer = fx.as('aViewer', 'aDev')!;
      const read = await call('GET', await path(), undefined, viewer);
      expect(read.statusCode).toBe(200);
      expect(read.json().data).toMatchObject({ status: 'pending', created_by: { type: 'person', name: fx.people.aEditor.email } });
      expect((await call('POST', await path(), { schedule_type: 'one_time', publish_at: at }, viewer)).statusCode).toBe(403);
      expect((await call('DELETE', await path(), undefined, viewer)).statusCode).toBe(403);
      expect((await row()).status).toBe('PENDING');
      // A bare write key is an Admin, as everywhere; a read key learns nothing
      expect((await call('GET', await path())).statusCode).toBe(200);
      expect((await call('GET', `${await path()}?auth_token=${fx.env.aDev.read}`, undefined, null)).statusCode).toBe(403);
      // Another environment's key finds no such item
      expect((await call('GET', await path(), undefined, fx.bearer(fx.env.bDev.write))).statusCode).toBe(404);
      expect((await call('POST', await path(), { schedule_type: 'one_time', publish_at: at }, fx.bearer(fx.env.bDev.write))).statusCode).toBe(404);
      expect((await call('DELETE', await path(), undefined, fx.bearer(fx.env.bDev.write))).statusCode).toBe(404);
    });

    it('is recorded with its times and zone, and a replacement is told from a new schedule', async () => {
      const first = inMinutes(60);
      const second = inMinutes(120);
      await call('POST', await path(), { schedule_type: 'one_time', publish_at: first, timezone: 'Europe/London' }, fx.as('aEditor', 'aDev')!);
      const again = await call('POST', await path(), { schedule_type: 'one_time', publish_at: second, unpublish_at: inMinutes(180), timezone: 'Asia/Tokyo' }, fx.as('aAdmin', 'aDev')!);
      expect(again.json().data).toMatchObject({ replaced: true, publish_at: second, timezone: 'Asia/Tokyo', created_by: { name: fx.people.aAdmin.email } });
      const recorded = await audit('content.schedule.created');
      expect(recorded.map((e) => (e.metadata as { replaced: boolean }).replaced)).toEqual([false, true]);
      expect(recorded[1]).toMatchObject({ resourceType: 'page', resourceId: await pageId(), actorLabel: fx.people.aAdmin.email });
      expect(recorded[1]!.metadata).toMatchObject({ schedule_type: 'one_time', publish_at: second, timezone: 'Asia/Tokyo' });
      expect(JSON.stringify(recorded.map((e) => e.metadata))).not.toMatch(/Live text|Draft text/);

      const cancelled = await call('DELETE', await path(), undefined, fx.as('aEditor', 'aDev')!);
      expect(cancelled.statusCode).toBe(202);
      expect((await call('GET', await path())).json().data.status).toBe('cancelled');
      expect((await audit('content.schedule.cancelled'))[0]).toMatchObject({ actorLabel: fx.people.aEditor.email });
      // There is nothing left to cancel: said, not done twice
      const twice = await call('DELETE', await path());
      expect(twice.statusCode).toBe(409);
      expect(twice.json()).toMatchObject({ code: 'NOT_SCHEDULED' });
      // (The refusal is in the audit log as a refusal)
      expect((await audit('content.schedule.cancelled')).map((e) => e.outcome)).toEqual(['success', 'failure']);
      // An item that never had a schedule
      expect((await call('GET', await path('launch'))).statusCode).toBe(404);
      expect((await call('DELETE', await path('launch'))).statusCode).toBe(404);
    });

    it('refuses what cannot be meant: a time that has passed, an end before its start, a zone that is none, sizes out of range', async () => {
      const url = await path();
      const bad: Array<[string, object]> = [
        ['a publish time in the past', { schedule_type: 'one_time', publish_at: inMinutes(-10) }],
        ['an unpublish time before the publish time', { schedule_type: 'one_time', publish_at: inMinutes(60), unpublish_at: inMinutes(30) }],
        ['an unpublish time equal to the publish time', { schedule_type: 'one_time', publish_at: '2031-01-05T09:00:00Z', unpublish_at: '2031-01-05T10:00:00+01:00' }],
        ['a time that is no time', { schedule_type: 'one_time', publish_at: '2031-02-30T09:00:00Z' }],
        ['a time without a zone', { schedule_type: 'one_time', publish_at: '2031-01-05T09:00:00' }],
        ['a time too far ahead', { schedule_type: 'one_time', publish_at: '2099-01-05T09:00:00Z' }],
        ['a zone that is an offset, not a place', { schedule_type: 'one_time', publish_at: inMinutes(60), timezone: '+01:00' }],
        ['a zone that does not exist', { schedule_type: 'one_time', publish_at: inMinutes(60), timezone: 'Mars/Olympus' }],
        ['a zone of absurd length', { schedule_type: 'one_time', publish_at: inMinutes(60), timezone: 'x'.repeat(200) }],
        ['a kind that does not exist', { schedule_type: 'sometimes', publish_at: inMinutes(60) }],
        ['a field that is not known', { schedule_type: 'one_time', publish_at: inMinutes(60), version_number: 3 }],
        ['a window that is no time of day', { schedule_type: 'recurring', recurring_rule: { frequency: 'daily', start_date: '2031-01-01' }, window_start: '99:99', window_end: '10:00' }],
      ];
      for (const [what, body] of bad) {
        const res = await call('POST', url, body);
        expect(res.statusCode, `${what}: ${res.body}`).toBe(400);
      }
      expect(await prisma.contentSchedule.count({ where: { organizationId: org } })).toBe(0);
      expect((await call('POST', `/v2/content/page/${'x'.repeat(65)}/schedule/`, { schedule_type: 'one_time', publish_at: inMinutes(60) })).statusCode).toBe(400);
      expect((await call('GET', `/v2/content/page/${'x'.repeat(65)}/schedule/`)).statusCode).toBe(400);
      expect((await call('POST', `/v2/content/widget/${await pageId()}/schedule/`, { schedule_type: 'one_time', publish_at: inMinutes(60) })).statusCode).toBe(400);
    });

    it('takes a time with an offset as the same moment as its UTC form, and a minute just past as now', async () => {
      const res = await call('POST', await path(), { schedule_type: 'one_time', publish_at: '2031-01-05T10:00:00+01:00', unpublish_at: '2031-01-05T23:30:00-05:00', timezone: 'Europe/Paris' });
      expect(res.statusCode, res.body).toBe(202);
      expect(res.json().data).toMatchObject({ publish_at: '2031-01-05T09:00:00.000Z', unpublish_at: '2031-01-06T04:30:00.000Z', timezone: 'Europe/Paris' });
      // The clock of the person and the server's are not the same to the second
      expect((await call('POST', await path('launch'), { schedule_type: 'one_time', publish_at: new Date(Date.now() - 20_000).toISOString() })).statusCode).toBe(202);
    });

    it('two people scheduling the same item at the same moment both get an answer, and there is one schedule', async () => {
      const url = await path('launch');
      const both = await Promise.all([inMinutes(60), inMinutes(90), inMinutes(120), inMinutes(150)].map((publish_at) => call('POST', url, { schedule_type: 'one_time', publish_at })));
      expect(both.map((r) => r.statusCode)).toEqual([202, 202, 202, 202]);
      expect(await prisma.contentSchedule.count({ where: { organizationId: org, contentId: await pageId('launch') } })).toBe(1);
    });

    it('is refused while a review is open: a schedule would publish past the reviewers', async () => {
      const id = await pageId();
      const workflow = await prisma.workflowDefinition.create({ data: { organizationId: org, name: 'Editorial', stages: [{ id: 's1', name: 'Review' }] as never } });
      await prisma.workflowInstance.create({ data: { organizationId: org, contentType: 'PAGE', contentId: id, workflowId: workflow.id, currentStageId: 's1', status: 'IN_PROGRESS' } });
      const refused = await call('POST', await path(), { schedule_type: 'one_time', publish_at: inMinutes(60) });
      expect(refused.statusCode, refused.body).toBe(409);
      expect(refused.json()).toMatchObject({ code: 'REVIEW_OPEN' });
      expect(await prisma.contentSchedule.count({ where: { organizationId: org } })).toBe(0);
      // Once the review is over it can be scheduled
      await prisma.workflowInstance.updateMany({ where: { contentId: id }, data: { status: 'APPROVED' } });
      expect((await call('POST', await path(), { schedule_type: 'one_time', publish_at: inMinutes(60) })).statusCode).toBe(202);
    });

    it('the demo visitor sees who made a schedule masked, on every route that says it', async () => {
      await call('POST', await path(), { schedule_type: 'one_time', publish_at: inMinutes(60) }, fx.as('aEditor', 'aDev')!);
      const masked = { ...key, 'x-loomwork-mask-personal-data': 'true' };
      for (const url of [await path(), '/v2/schedules/']) {
        const res = await call('GET', url, undefined, masked);
        expect(res.statusCode).toBe(200);
        expect(res.body, url).not.toContain(fx.people.aEditor.email);
        expect(res.body, url).toMatch(/•••@/);
      }
      const made = await call('POST', await path('launch'), { schedule_type: 'one_time', publish_at: inMinutes(60) }, { ...fx.as('aEditor', 'aDev')!, 'x-loomwork-mask-personal-data': 'true' });
      expect(made.body).not.toContain(fx.people.aEditor.email);
    });
  });

  describe('the list of an environment', () => {
    it('lists what is scheduled, soonest first, with where each item is, who scheduled it, and filters', async () => {
      await prisma.author.create({ data: { organizationId: org, slug: 'ada', firstName: 'A', lastName: 'L', email: 'a@example.com' } });
      await call('POST', '/v2/posts/', { slug: 'news', title: 'News', body: 'Soon', status: 'draft', author: 'ada' });
      await call('POST', '/v2/admin/collections/', { key: 'faq', name: 'FAQ', schema: { fields: [{ key: 'question', name: 'Question', type: 'short_text' }] } });
      await call('POST', '/v2/content/', { key: 'faq', status: 'draft', fields: { question: 'When?' } });
      const post = await prisma.post.findFirstOrThrow({ where: { organizationId: org } });
      const item = await prisma.collectionItem.findFirstOrThrow({ where: { organizationId: org } });
      await call('POST', await path(), { schedule_type: 'one_time', publish_at: inMinutes(180) }, fx.as('aEditor', 'aDev')!);
      await call('POST', await path('launch'), { schedule_type: 'one_time', publish_at: inMinutes(60) });
      await call('POST', `/v2/content/post/${post.id}/schedule/`, { schedule_type: 'one_time', publish_at: inMinutes(120) });
      await call('POST', `/v2/content/collection_item/${item.id}/schedule/`, { schedule_type: 'one_time', publish_at: inMinutes(240) });

      const list = (await call('GET', '/v2/schedules/')).json();
      expect(list.meta).toMatchObject({ count: 4, current_page: 1, total_pages: 1 });
      expect(list.data.map((s: { content_title: string }) => s.content_title)).toEqual(['Launch', 'News', 'Guide', 'When?']);
      expect(list.data[0]).toMatchObject({ content_type: 'page', content: { slug: 'launch', page_type: '*', status: 'draft' }, status: 'pending', failure: null });
      expect(list.data[1]).toMatchObject({ content_type: 'post', content: { slug: 'news', status: 'draft' } });
      expect(list.data[2]).toMatchObject({ content: { slug: 'guide', status: 'published' }, created_by: { type: 'person', name: fx.people.aEditor.email } });
      expect(list.data[3]).toMatchObject({ content_type: 'collection_item', content: { collection: 'faq', item: item.numericId, status: 'draft' } });

      expect((await call('GET', '/v2/schedules/?content_type=post')).json().data).toHaveLength(1);
      expect((await call('GET', '/v2/schedules/?page_size=3&page=2')).json()).toMatchObject({ data: [{ content_title: 'When?' }], meta: { count: 4, current_page: 2, total_pages: 2 } });
      await call('DELETE', await path('launch'));
      expect((await call('GET', '/v2/schedules/')).json().meta.count).toBe(3);
      expect((await call('GET', '/v2/schedules/?status=cancelled')).json().data.map((s: { content_title: string }) => s.content_title)).toEqual(['Launch']);
      // What is still to come, in one question: waiting to publish, or on the site and waiting to be taken down
      await prisma.contentSchedule.updateMany({ where: { organizationId: org, contentId: post.id }, data: { status: 'COMPLETED', nextExecutionAt: null } });
      await prisma.contentSchedule.updateMany({ where: { organizationId: org, contentId: item.id }, data: { status: 'ACTIVE' } });
      expect((await call('GET', '/v2/schedules/?status=upcoming')).json().data.map((s: { content_title: string; status: string }) => [s.content_title, s.status])).toEqual([['Guide', 'pending'], ['When?', 'active']]);
      expect((await call('GET', '/v2/schedules/')).json().meta.count).toBe(3);
      for (const bad of ['?page_size=101', '?page=0', '?page=99999999999', '?status=sideways', '?content_type=widget', '?from=yesterday']) expect((await call('GET', `/v2/schedules/${bad}`)).statusCode, bad).toBe(400);
      // Another environment has its own
      expect((await call('GET', '/v2/schedules/', undefined, fx.bearer(fx.env.bDev.write))).json().meta.count).toBe(0);
      expect((await call('GET', '/v2/schedules/', undefined, fx.as('aViewer', 'aDev')!)).statusCode).toBe(200);
    });
  });

  describe('a run', () => {
    it('puts the newest saved version on the site: a version, the event once, the hooks, and whoever has the item open', async () => {
      const saved = vi.fn();
      onContentSaved(saved);
      await call('POST', await path(), { schedule_type: 'one_time', publish_at: inMinutes(60) }, fx.as('aEditor', 'aDev')!);
      await due();
      expect((await live()).json().data.fields.body).toBe('Live text');

      const result = await schedulingService.processPendingSchedules();
      expect(result).toMatchObject({ processed: 1, published: 1, unpublished: 0, failed: 0 });
      // What waited as a draft is what visitors see now
      expect((await live()).json().data.fields.body).toBe('Draft text');
      expect(await rows()).toEqual([[1, 'PUBLISHED', false], [2, 'DRAFT', true], [3, 'PUBLISHED', false]]);
      expect(await editor()).toMatchObject({ status: 'published', has_unpublished_changes: false, version: 3, version_saved_by: { type: 'system', name: 'Loomwork' } });
      expect(events()).toEqual(['page.published']);
      expect(saved).toHaveBeenCalledWith(expect.objectContaining({ organizationId: org, kind: 'page', id: await pageId(), locale: 'en', version: 3 }));
      expect(await row()).toMatchObject({ status: 'COMPLETED', executionCount: 1, nextExecutionAt: null, failure: null });
      const recorded = await audit('content.page.published');
      expect(recorded.filter((e) => e.actorType === 'system')).toHaveLength(1);
      expect(recorded.find((e) => e.actorType === 'system')).toMatchObject({ actorLabel: 'scheduler', resourceId: await pageId() });
      // The history says which version is on the site, and the clean-up keeps it
      const versions = (await call('GET', `/v2/content/page/${await pageId()}/versions/`)).json().data as Array<{ version_number: number; live: boolean }>;
      expect(versions.filter((v) => v.live).map((v) => v.version_number)).toEqual([3]);
      const stored = await prisma.pageVersion.findMany({ where: { pageId: await pageId() }, orderBy: { versionNumber: 'desc' } });
      expect(getVersionsToDelete(stored, { ...DEFAULT_RETENTION_CONFIG, maxVersions: 1 }).map((id) => stored.find((v) => v.id === id)!.versionNumber)).not.toContain(3);

      // A second run finds nothing to do: nothing is published or told twice
      add.mockClear();
      expect(await schedulingService.processPendingSchedules()).toMatchObject({ processed: 0 });
      expect(events()).toEqual([]);
      expect(await rows()).toHaveLength(3);
    });

    it('an editor that was open on the item meanwhile is told its save is stale', async () => {
      await call('POST', await path(), { schedule_type: 'one_time', publish_at: inMinutes(60) });
      await due();
      await schedulingService.processPendingSchedules();
      const late = await call('PATCH', '/v2/pages/*/guide/', { status: 'draft', fields: { body: 'Typed before the run' }, base_version: 2 });
      expect(late.statusCode).toBe(409);
      expect(late.json()).toMatchObject({ code: 'STALE_DRAFT', details: { current_version: 3 } });
    });

    it('publishes an item that was never published, and takes it down again at its time', async () => {
      await call('POST', await path('launch'), { schedule_type: 'one_time', publish_at: inMinutes(60), unpublish_at: inMinutes(120) });
      await due('launch');
      expect((await live('launch')).statusCode).toBe(404);
      expect(await schedulingService.processPendingSchedules()).toMatchObject({ published: 1 });
      expect((await live('launch')).json().data.fields.body).toBe('Not yet');
      expect(await row('launch')).toMatchObject({ status: 'ACTIVE' });
      expect(events()).toEqual(['page.published']);

      add.mockClear();
      await due('launch', 'unpublishAt');
      expect(await schedulingService.processPendingSchedules()).toMatchObject({ unpublished: 1 });
      expect((await live('launch')).statusCode).toBe(404);
      expect(await row('launch')).toMatchObject({ status: 'COMPLETED', executionCount: 2 });
      // The site is told that it is gone; nothing of the text is lost, and nothing is "on the site"
      expect(events()).toEqual(['page.unpublished']);
      expect(await editor('launch')).toMatchObject({ status: 'draft', fields: { body: 'Not yet' } });
      const versions = (await call('GET', `/v2/content/page/${await pageId('launch')}/versions/`)).json().data as Array<{ live: boolean }>;
      expect(versions.some((v) => v.live)).toBe(false);
      expect((await audit('content.page.unpublished')).filter((e) => e.actorType === 'system')).toHaveLength(1);
    });

    it('changes nothing about who may read the item, and checks every language before any goes live', { timeout: 30_000 }, async () => {
      await prisma.organization.update({ where: { id: org }, data: { settings: { locales: ['en', 'de'], default_locale: 'en' } } });
      await call('POST', '/v2/admin/page-types/', { name: 'Offer', slug: 'offer', schema: { fields: [{ key: 'title', name: 'Title', type: 'short_text' }, { key: 'headline', name: 'Headline', type: 'short_text', required: true }] } });
      await call('POST', '/v2/pages/', { page_type: 'offer', slug: 'spring', status: 'draft', fields: { title: 'Spring', headline: 'One' }, access: { mode: 'restricted', tags: ['members'] } });
      await call('PATCH', '/v2/pages/offer/spring/', { locale: 'de', status: 'draft', fields: { title: 'Frühling' } });
      await call('POST', await path('spring'), { schedule_type: 'one_time', publish_at: inMinutes(60) }, fx.as('aEditor', 'aDev')!);
      await due('spring');

      // German has no headline: nothing goes live, and the schedule says why
      expect(await schedulingService.processPendingSchedules()).toMatchObject({ processed: 1, published: 0, failed: 1 });
      expect((await prisma.page.findFirstOrThrow({ where: { organizationId: org, slug: 'spring' } })).status).toBe('DRAFT');
      const failed = (await call('GET', await path('spring'))).json().data;
      expect(failed).toMatchObject({ status: 'failed', failure: { reason: 'content_invalid' }, next_execution_at: null });
      expect(failed.failure.message).toMatch(/headline/i);
      expect(Date.parse(failed.failure.at)).toBeGreaterThan(Date.now() - 60_000);
      // (The reason names fields, never what they hold)
      expect(JSON.stringify(failed.failure)).not.toContain('Frühling');
      expect((await audit('content.schedule.failed'))[0]!.metadata).toMatchObject({ reason: 'content_invalid' });
      expect((await call('GET', '/v2/schedules/?status=failed')).json().data).toMatchObject([{ content: { slug: 'spring', page_type: 'offer', status: 'draft' }, status: 'failed', failure: { reason: 'content_invalid' } }]);
      // It is not tried again by itself
      expect(await schedulingService.processPendingSchedules()).toMatchObject({ processed: 0 });

      // Mended and scheduled again: it goes live, still for members only
      await call('PATCH', '/v2/pages/offer/spring/', { locale: 'de', status: 'draft', fields: { headline: 'Eins' } });
      expect((await call('POST', await path('spring'), { schedule_type: 'one_time', publish_at: inMinutes(60) })).json().data).toMatchObject({ status: 'pending', failure: null });
      await due('spring');
      expect(await schedulingService.processPendingSchedules()).toMatchObject({ published: 1 });
      const page = await prisma.page.findFirstOrThrow({ where: { organizationId: org, slug: 'spring' } });
      expect(page).toMatchObject({ status: 'PUBLISHED', accessMode: 'RESTRICTED', accessTags: ['members'] });
      expect((await call('GET', '/v2/pages/offer/spring/', undefined, fx.bearer(fx.env.aDev.read))).statusCode).toBe(404);
    });

    // (What happens to a schedule that someone replaces or cancels while it runs: content-scheduling-runs.db.test.ts)

    it('two workers at once run a schedule once', async () => {
      await call('POST', await path(), { schedule_type: 'one_time', publish_at: inMinutes(60) });
      await due();
      const both = await Promise.all([schedulingService.processPendingSchedules(), schedulingService.processPendingSchedules()]);
      expect(both.map((r) => r.published).sort()).toEqual([0, 1]);
      expect(events()).toEqual(['page.published']);
      expect(await rows()).toHaveLength(3);
    });
  });

  describe('what happens around a schedule', () => {
    it('an item moved to the trash is no longer scheduled, and is not scheduled again when it comes back', async () => {
      await call('POST', await path('launch'), { schedule_type: 'one_time', publish_at: inMinutes(60) });
      const id = await pageId('launch');
      expect((await call('DELETE', '/v2/pages/*/launch/')).statusCode).toBe(204);
      const after = await prisma.contentSchedule.findFirstOrThrow({ where: { organizationId: org, contentId: id } });
      expect(after).toMatchObject({ status: 'CANCELLED', nextExecutionAt: null });
      expect((await call('GET', '/v2/schedules/')).json().meta.count).toBe(0);
      expect((await audit('content.schedule.cancelled'))[0]!.metadata).toMatchObject({ reason: 'content_trashed' });
      // Its time comes: nothing runs
      await prisma.contentSchedule.updateMany({ where: { contentId: id }, data: { publishAt: new Date(Date.now() - 30_000) } });
      expect(await schedulingService.processPendingSchedules()).toMatchObject({ processed: 0 });
      // The same for posts and collection items
      await prisma.author.create({ data: { organizationId: org, slug: 'ada', firstName: 'A', lastName: 'L', email: 'a@example.com' } });
      await call('POST', '/v2/posts/', { slug: 'news', title: 'News', body: 'Soon', status: 'draft', author: 'ada' });
      await call('POST', '/v2/admin/collections/', { key: 'faq', name: 'FAQ', schema: { fields: [{ key: 'question', name: 'Question', type: 'short_text' }] } });
      await call('POST', '/v2/content/', { key: 'faq', status: 'draft', fields: { question: 'When?' } });
      const post = await prisma.post.findFirstOrThrow({ where: { organizationId: org } });
      const item = await prisma.collectionItem.findFirstOrThrow({ where: { organizationId: org } });
      await call('POST', `/v2/content/post/${post.id}/schedule/`, { schedule_type: 'one_time', publish_at: inMinutes(60) });
      await call('POST', `/v2/content/collection_item/${item.id}/schedule/`, { schedule_type: 'one_time', publish_at: inMinutes(60) });
      expect((await call('DELETE', '/v2/posts/news/')).statusCode).toBe(204);
      expect((await call('DELETE', `/v2/content/faq/${item.numericId}/`)).statusCode).toBe(204);
      expect((await prisma.contentSchedule.findMany({ where: { organizationId: org, contentId: { in: [post.id, item.id] } } })).map((s) => s.status)).toEqual(['CANCELLED', 'CANCELLED']);
    });

    it('publishing or unpublishing by hand leaves a schedule as it is: it still runs at its time', async () => {
      await call('POST', await path('launch'), { schedule_type: 'one_time', publish_at: inMinutes(60) });
      await call('PATCH', '/v2/pages/*/launch/', { status: 'published' });
      expect(await row('launch')).toMatchObject({ status: 'PENDING' });
      await call('PATCH', '/v2/pages/*/launch/', { status: 'draft', fields: { body: 'Changed since' } });
      await due('launch');
      expect(await schedulingService.processPendingSchedules()).toMatchObject({ published: 1 });
      expect((await live('launch')).json().data.fields.body).toBe('Changed since');
    });

    it('an embargo is a schedule to publish and hides nothing by itself; it runs as one', async () => {
      // (Documented as it is: an item that is on the site stays there while its "embargo" waits)
      await call('POST', await path(), { schedule_type: 'embargo', publish_at: inMinutes(60) });
      expect((await live()).statusCode).toBe(200);
      await due();
      expect(await schedulingService.processPendingSchedules()).toMatchObject({ published: 1 });
      expect((await live()).json().data.fields.body).toBe('Draft text');
      expect(await row()).toMatchObject({ status: 'COMPLETED' });
    });
  });
});
