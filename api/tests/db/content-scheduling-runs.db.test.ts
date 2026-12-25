/**
 * Runs of schedules under pressure (spec 083, step 2, after its reviews): nobody's schedules can hold up anybody
 * else's; a run that keeps failing gives up and says so once; a hook that was merely away is asked again; a review
 * opened after scheduling is respected; what went live when a run stopped halfway is said; a long publish cannot
 * be repeated; and a schedule may only take an item down.
 */
import { describe, it, expect, beforeAll, afterAll, beforeEach, vi } from 'vitest';

const { add } = vi.hoisted(() => ({ add: vi.fn(async () => ({})) }));
vi.mock('../../src/jobs/webhooks/webhook.queue.js', () => ({ getWebhookQueue: () => ({ add }) }));

import type { FastifyInstance } from 'fastify';
import { buildApp } from '../../src/app.js';
import { prisma } from '../../src/shared/database/client.js';
import { getAuditWriter } from '../../src/shared/audit/writer.js';
import { HookRefusedError } from '../../src/shared/hooks/runner.js';
import { PagesService } from '../../src/modules/pages/pages.service.js';
import { CLAIM_MS, MAX_ATTEMPTS, schedulingService, isValidTimeZone } from '../../src/modules/scheduling/scheduling.service.js';
import { createAccessFixture, type AccessFixture } from './fixtures.js';

describe('runs of schedules (database)', () => {
  let app: FastifyInstance;
  let fx: AccessFixture;
  let key: Record<string, string>;
  let org: string;
  type Res = Awaited<ReturnType<FastifyInstance['inject']>>;
  const call = (method: 'GET' | 'POST' | 'PATCH' | 'DELETE', url: string, payload?: unknown, headers: Record<string, string> | null = key): Promise<Res> =>
    app.inject({ method, url, ...(headers && { headers }), ...(payload !== undefined && { payload: payload as object }) });
  const pageId = async (slug = 'guide') => (await prisma.page.findFirstOrThrow({ where: { organizationId: org, slug } })).id;
  const path = async (slug = 'guide') => `/v2/content/page/${await pageId(slug)}/schedule/`;
  const live = async (slug = 'guide', locale = 'en') => await call('GET', `/v2/pages/*/${slug}/?locale=${locale}`, undefined, fx.bearer(fx.env.aDev.read));
  const events = () => add.mock.calls.map((c) => (c[1] as { event: string }).event);
  const inMinutes = (n: number) => new Date(Date.now() + n * 60_000).toISOString();
  const row = async (slug = 'guide') => prisma.contentSchedule.findFirstOrThrow({ where: { organizationId: org, contentId: await pageId(slug) } });
  const shown = async (slug = 'guide') => (await call('GET', await path(slug))).json().data;
  const due = async (slug = 'guide', what: 'publishAt' | 'unpublishAt' = 'publishAt') => prisma.contentSchedule.updateMany({ where: { organizationId: org, contentId: await pageId(slug) }, data: { [what]: new Date(Date.now() - 30_000), nextExecutionAt: new Date(Date.now() - 30_000) } });
  const audit = async (action: string) => {
    await getAuditWriter().flush();
    return prisma.auditEvent.findMany({ where: { organizationId: org, action }, orderBy: { timestamp: 'asc' } });
  };
  const service = schedulingService as unknown as { publishContent: (...a: unknown[]) => Promise<unknown> };
  /** What publishing does for the length of a test */
  const publishing = (does: (original: (...a: unknown[]) => Promise<unknown>, ...args: unknown[]) => Promise<unknown>) => {
    const original = service.publishContent.bind(schedulingService);
    return vi.spyOn(service, 'publishContent').mockImplementation((...args: unknown[]) => does(original, ...args));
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
    await prisma.webhook.create({ data: { organizationId: org, name: 'Site', url: 'https://hooks.example/site', events: ['PAGE_ALL'], isActive: true } });
    await call('POST', '/v2/pages/', { page_type: null, slug: 'guide', status: 'published', fields: { title: 'Guide', body: 'Live text' } });
    await call('PATCH', '/v2/pages/*/guide/', { status: 'draft', fields: { body: 'Draft text' } });
    await call('POST', '/v2/pages/', { page_type: null, slug: 'launch', status: 'draft', fields: { title: 'Launch', body: 'Not yet' } });
    add.mockClear();
  });

  it('five hundred schedules of one environment that are due and have nothing to do hold up nobody else', { timeout: 120_000 }, async () => {
    // Another environment: recurring schedules whose window is not open (their dates have not begun), due for evaluation
    const other = fx.env.bDev.id;
    const past = new Date(Date.now() - 3_600_000);
    await prisma.contentSchedule.createMany({
      data: Array.from({ length: 520 }, (_, i) => ({ organizationId: other, contentType: 'PAGE' as const, contentId: `stuck-${i}`, scheduleType: 'RECURRING' as const, status: 'PENDING' as const, recurringRule: { frequency: 'daily', startDate: '2099-01-01' }, windowStart: '09:00', windowEnd: '17:00', timezone: 'UTC', nextExecutionAt: past, createdAt: past })),
    });
    await call('POST', await path(), { schedule_type: 'one_time', publish_at: inMinutes(60) });
    await due();

    const result = await schedulingService.processPendingSchedules();
    expect(result.published).toBe(1);
    expect((await live()).json().data.fields.body).toBe('Draft text');
    // What had nothing to do is not looked at again every minute: its next look is ahead, or there is none
    expect(await prisma.contentSchedule.count({ where: { organizationId: other, nextExecutionAt: { lte: new Date() } } })).toBe(0);
    expect(await schedulingService.processPendingSchedules()).toMatchObject({ processed: 0 });
  });

  it('a window that ends when it starts, or before, is refused', async () => {
    const rule = { frequency: 'daily', start_date: '2031-01-01' };
    for (const [window_start, window_end] of [['09:00', '09:00'], ['17:00', '09:00']]) {
      const res = await call('POST', await path(), { schedule_type: 'recurring', recurring_rule: rule, window_start, window_end });
      expect(res.statusCode, `${window_start} to ${window_end}`).toBe(400);
      expect(res.json().message).toMatch(/window_end must be later in the day than window_start/);
    }
    expect((await call('POST', await path(), { schedule_type: 'recurring', recurring_rule: rule, window_start: '09:00', window_end: '17:00' })).statusCode).toBe(202);
  });

  it('a run that keeps failing for a reason that may pass is tried a bounded number of times, then gives up and says so once', async () => {
    await call('POST', await path('launch'), { schedule_type: 'one_time', publish_at: inMinutes(60) });
    await due('launch');
    const log = vi.spyOn(console, 'error').mockImplementation(() => {});
    const failing = publishing(async () => { throw new Error('connection reset'); });
    try {
      for (let n = 1; n < MAX_ATTEMPTS; n++) {
        expect(await schedulingService.processPendingSchedules(), `try ${n}`).toMatchObject({ processed: 1, failed: 1, published: 0 });
        expect(await row('launch')).toMatchObject({ status: 'PENDING', attempts: n, claimedAt: null });
      }
      expect(await audit('content.schedule.failed')).toHaveLength(0);
      await schedulingService.processPendingSchedules();
    } finally {
      failing.mockRestore();
      log.mockRestore();
    }
    expect(await shown('launch')).toMatchObject({ status: 'failed', failure: { reason: 'kept_failing', step: 'publish' } });
    expect((await shown('launch')).failure.message).toBe(`It was tried ${MAX_ATTEMPTS} times and could not be done.`);
    // (What went wrong inside the server is in its log, not on the schedule)
    expect(JSON.stringify(await shown('launch'))).not.toContain('connection reset');
    expect(await audit('content.schedule.failed')).toHaveLength(1);
    // It is over: nothing is tried, and nothing recorded, the next minute
    expect(await schedulingService.processPendingSchedules()).toMatchObject({ processed: 0 });
    expect(await audit('content.schedule.failed')).toHaveLength(1);
    // A passing failure that passes is forgotten
    await call('POST', await path('launch'), { schedule_type: 'one_time', publish_at: inMinutes(60) });
    expect(await row('launch')).toMatchObject({ status: 'PENDING', attempts: 0 });
  });

  it('a hook that did not answer is asked again at the next run; a hook that said no ends the schedule at once', async () => {
    await call('POST', await path('launch'), { schedule_type: 'one_time', publish_at: inMinutes(60) });
    await due('launch');
    let answer: Error = new HookRefusedError('Approval service', 'content:page:before_publish', '"Approval service" did not answer in time, so this was not allowed.', { unavailable: true });
    const asked = publishing(async () => { throw answer; });
    try {
      expect(await schedulingService.processPendingSchedules()).toMatchObject({ processed: 1, failed: 1 });
      expect(await row('launch')).toMatchObject({ status: 'PENDING', attempts: 1 });
      expect(await audit('content.schedule.failed')).toHaveLength(0);
      answer = new HookRefusedError('Approval service', 'content:page:before_publish', 'Not before the board has met.');
      expect(await schedulingService.processPendingSchedules()).toMatchObject({ processed: 1, failed: 1 });
    } finally {
      asked.mockRestore();
    }
    expect(await shown('launch')).toMatchObject({ status: 'failed', failure: { reason: 'hook_refused', message: 'Not before the board has met.', step: 'publish' } });
    // What a hook said is its owner's text: the demo visitor is not shown it
    const masked = (await call('GET', await path('launch'), undefined, { ...key, 'x-loomwork-mask-personal-data': 'true' })).json().data;
    expect(masked.failure).toMatchObject({ reason: 'hook_refused', message: '[hidden in the demo]' });
    expect((await call('GET', '/v2/schedules/?status=failed', undefined, { ...key, 'x-loomwork-mask-personal-data': 'true' })).body).not.toContain('board has met');
  });

  it('a review opened after the item was scheduled is respected: the run publishes nothing and says why', async () => {
    await call('POST', await path('launch'), { schedule_type: 'one_time', publish_at: inMinutes(60) });
    const id = await pageId('launch');
    const workflow = await prisma.workflowDefinition.create({ data: { organizationId: org, name: 'Editorial', stages: [{ id: 's1', name: 'Review' }] as never } });
    await prisma.workflowInstance.create({ data: { organizationId: org, contentType: 'PAGE', contentId: id, workflowId: workflow.id, currentStageId: 's1', status: 'IN_PROGRESS' } });
    await due('launch');
    expect(await schedulingService.processPendingSchedules()).toMatchObject({ processed: 1, published: 0, failed: 1 });
    expect((await live('launch')).statusCode).toBe(404);
    expect(await shown('launch')).toMatchObject({ status: 'failed', failure: { reason: 'review_open', step: 'publish' } });
    expect((await audit('content.schedule.failed'))[0]!.metadata).toMatchObject({ reason: 'review_open' });
    expect(events()).toEqual([]);
  });

  it('when a run stops after some languages went live, the site is told of those, and the schedule says which', async () => {
    await prisma.organization.update({ where: { id: org }, data: { settings: { locales: ['en', 'de'], default_locale: 'en' } } });
    await call('PATCH', '/v2/pages/*/launch/', { locale: 'de', status: 'draft', fields: { title: 'Start', body: 'Noch nicht' } });
    await call('POST', await path('launch'), { schedule_type: 'one_time', publish_at: inMinutes(60) });
    await due('launch');
    add.mockClear();
    // A publish gate that agrees to the first language and refuses the second
    const update = PagesService.prototype.update;
    let calls = 0;
    const gate = vi.spyOn(PagesService.prototype, 'update').mockImplementation(async function (this: PagesService, ...args: Parameters<typeof update>) {
      if (++calls === 2) throw new HookRefusedError('Legal', 'content:page:before_publish', 'The German text is not cleared.');
      return update.apply(this, args);
    });
    try {
      expect(await schedulingService.processPendingSchedules()).toMatchObject({ processed: 1, failed: 1 });
    } finally {
      gate.mockRestore();
    }
    const failed = await shown('launch');
    expect(failed).toMatchObject({ status: 'failed', failure: { reason: 'hook_refused', message: 'The German text is not cleared.', step: 'publish' } });
    const went = failed.failure.published_locales as string[];
    expect(went).toHaveLength(1);
    // Exactly what the schedule says went live is what a site is shown, and what it was told of
    expect((await live('launch', went[0])).statusCode).toBe(200);
    expect(events()).toEqual(['page.published']);
    expect((await audit('content.schedule.failed'))[0]!.metadata).toMatchObject({ reason: 'hook_refused', published_locales: went });
  });

  it('a publish that takes long is not repeated, and a schedule cannot be replaced or cancelled while it runs: said in words', async () => {
    const url = await path();
    await call('POST', url, { schedule_type: 'one_time', publish_at: inMinutes(60) });
    await due();
    let during: Res[] = [];
    let second: unknown;
    const slow = publishing(async (original, ...args) => {
      // While the run publishes: someone schedules the item anew, someone cancels, and another worker looks
      during = await Promise.all([call('POST', url, { schedule_type: 'one_time', publish_at: inMinutes(600) }), call('DELETE', url)]);
      second = await schedulingService.processPendingSchedules();
      return original(...args);
    });
    try {
      expect(await schedulingService.processPendingSchedules()).toMatchObject({ published: 1 });
    } finally {
      slow.mockRestore();
    }
    expect(during.map((r) => r.statusCode)).toEqual([409, 409]);
    expect(during[0]!.json()).toMatchObject({ code: 'SCHEDULE_RUNNING', message: 'This schedule is running right now. Try again in a minute.' });
    expect(second).toMatchObject({ processed: 0, published: 0 });
    expect(events()).toEqual(['page.published']);
    expect(await row()).toMatchObject({ status: 'COMPLETED', claimedAt: null, attempts: 0 });
    expect((await audit('content.page.published')).filter((e) => e.actorType === 'system')).toHaveLength(1);
    // Afterwards it can be scheduled again
    expect((await call('POST', url, { schedule_type: 'one_time', publish_at: inMinutes(600) })).statusCode).toBe(202);
  });

  it('a run whose worker died is taken up again once it could not still be running', async () => {
    await call('POST', await path('launch'), { schedule_type: 'one_time', publish_at: inMinutes(60) });
    await due('launch');
    await prisma.contentSchedule.updateMany({ where: { contentId: await pageId('launch') }, data: { claimedAt: new Date(Date.now() - 60_000) } });
    expect(await schedulingService.processPendingSchedules()).toMatchObject({ processed: 0 });
    await prisma.contentSchedule.updateMany({ where: { contentId: await pageId('launch') }, data: { claimedAt: new Date(Date.now() - CLAIM_MS - 1000) } });
    expect(await schedulingService.processPendingSchedules()).toMatchObject({ published: 1 });
    expect((await live('launch')).statusCode).toBe(200);
  });

  it('a schedule may only take an item down, when the item is on the site', async () => {
    const down = inMinutes(120);
    const made = await call('POST', await path(), { schedule_type: 'one_time', unpublish_at: down }, fx.as('aEditor', 'aDev')!);
    expect(made.statusCode, made.body).toBe(202);
    expect(made.json().data).toMatchObject({ status: 'active', publish_at: null, unpublish_at: down, next_execution_at: down });
    expect((await call('GET', '/v2/schedules/?status=upcoming')).json().data).toMatchObject([{ content_title: 'Guide', status: 'active', publish_at: null }]);
    // An item that is not on the site has nothing to take down
    const refused = await call('POST', await path('launch'), { schedule_type: 'one_time', unpublish_at: down });
    expect(refused.statusCode).toBe(400);
    expect(refused.json().message).toBe('This item is not on the site, so there is nothing to take down. Give a publish_at as well, or publish it first.');
    expect((await call('POST', await path(), { schedule_type: 'one_time' })).statusCode).toBe(400);
    // Its time comes: it is taken off the site, the site is told, and the draft that waited is still there
    await due('guide', 'unpublishAt');
    expect(await schedulingService.processPendingSchedules()).toMatchObject({ unpublished: 1 });
    expect((await live()).statusCode).toBe(404);
    expect(events()).toEqual(['page.unpublished']);
    expect((await call('GET', '/v2/pages/*/guide/?preview=1')).json().data).toMatchObject({ status: 'draft', fields: { body: 'Draft text' } });
    expect(await row()).toMatchObject({ status: 'COMPLETED' });
  });

  it('a take-down that could not be done says that the item is still on the site', async () => {
    await call('POST', await path(), { schedule_type: 'one_time', unpublish_at: inMinutes(120) });
    await due('guide', 'unpublishAt');
    const service2 = schedulingService as unknown as { unpublishContent: (...a: unknown[]) => Promise<unknown> };
    const refused = vi.spyOn(service2, 'unpublishContent').mockRejectedValue(new HookRefusedError('Legal', 'content:page:before_unpublish', 'It must stay up until the end of the month.'));
    try {
      await schedulingService.processPendingSchedules();
    } finally {
      refused.mockRestore();
    }
    expect(await shown()).toMatchObject({ status: 'failed', failure: { reason: 'hook_refused', step: 'unpublish' } });
    expect((await live()).statusCode).toBe(200);
  });

  it('a schedule that could not run can be dismissed by an Editor, and is settled by itself once the item was published after it', async () => {
    for (const slug of ['launch', 'guide']) {
      await call('POST', await path(slug), { schedule_type: 'one_time', publish_at: inMinutes(60) });
      await due(slug);
    }
    const refusing = publishing(async () => { throw new HookRefusedError('Legal', 'content:page:before_publish', 'No.'); });
    try {
      await schedulingService.processPendingSchedules();
    } finally {
      refusing.mockRestore();
    }
    expect((await call('GET', '/v2/schedules/?status=failed')).json().meta.count).toBe(2);
    // Dismissed: a Viewer may not, an Editor may; it is recorded as that, and is no longer among the failed
    expect((await call('DELETE', await path('launch'), undefined, fx.as('aViewer', 'aDev')!)).statusCode).toBe(403);
    const dismissed = await call('DELETE', await path('launch'), undefined, fx.as('aEditor', 'aDev')!);
    expect(dismissed.statusCode, dismissed.body).toBe(202);
    expect(dismissed.json().message).toBe('Dismissed');
    expect(await shown('launch')).toMatchObject({ status: 'cancelled', failure: null });
    expect((await audit('content.schedule.cancelled')).at(-1)!.metadata).toMatchObject({ dismissed: true });
    // Published by hand since: the failure has been dealt with, and stops being counted at the next look
    await call('PATCH', '/v2/pages/*/guide/', { status: 'published' });
    await schedulingService.processPendingSchedules();
    expect((await call('GET', '/v2/schedules/?status=failed')).json().meta.count).toBe(0);
    expect(await shown('guide')).toMatchObject({ status: 'cancelled' });
  });

  it('takes the names of places the world uses, whatever this server\'s own list calls them, and no offsets', () => {
    for (const zone of ['Asia/Kolkata', 'Asia/Calcutta', 'Europe/Kyiv', 'Europe/Kiev', 'America/Argentina/Buenos_Aires', 'Asia/Ho_Chi_Minh', 'Asia/Kathmandu', 'Etc/UTC', 'UTC', 'Europe/London', 'America/Indiana/Indianapolis']) expect(isValidTimeZone(zone), zone).toBe(true);
    for (const zone of ['+01:00', '-0500', 'GMT+1', 'EST', 'Mars/Olympus', 'Europe/', '', 'europe/london; drop', 'x'.repeat(65)]) expect(isValidTimeZone(zone), zone).toBe(false);
  });

  it('a schedule made with a zone under either of its names is kept under the name that was sent', async () => {
    for (const timezone of ['Asia/Kolkata', 'Europe/Kyiv', 'Europe/Kiev']) {
      const res = await call('POST', await path('launch'), { schedule_type: 'one_time', publish_at: inMinutes(60), timezone });
      expect(res.statusCode, timezone).toBe(202);
      expect(res.json().data.timezone).toBe(timezone);
    }
  });
});
