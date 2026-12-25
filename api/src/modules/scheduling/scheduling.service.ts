import { publishById, publishedBefore, unpublishById } from '../content/by-id.js';
import { ContentRefusedError } from '../content-model/enforce.js';
import { announceSaved, savedByView, versionFacts } from '../versions/stale.js';
import { runWithHookActor } from '../../shared/hooks/context.js';
import { SYSTEM_ACTOR, storedActor, type Actor } from '../../shared/actor/index.js';
import { WAITING } from './cancel.js';
import { isValidTimeZone, windowInOrder } from './zones.js';

export { isValidTimeZone };
import { HookRefusedError } from '../../shared/hooks/runner.js';
import { prisma } from '../../shared/database/client.js';
import { ContentType, ScheduleType, Prisma } from '@prisma/client';
import { ApiError } from '../../shared/errors/index.js';
import { recordAuditEvent } from '../../shared/audit/writer.js';
import {
  CreateScheduleInput,
  ScheduleResponse,
  ScheduleListItem,
  ScheduleListOptions,
  RecurringRule,
  ScheduleFailure,
  ScheduledContent,
  toScheduleType,
  toSnakeCase,
  fromContentType,
} from './scheduling.types.js';

/** The scheduled content is gone, or is not in the schedule's organization: the schedule can never run. */

class ScheduledContentMissingError extends Error {
  constructor() {
    super('Scheduled content not found in the schedule\'s organization');
    this.name = 'ScheduledContentMissingError';
  }
}

/** How far ahead of the clock a publish time may be behind it: the person's clock and the server's differ */
export const PAST_GRACE_MS = 60_000;
/** Nothing is scheduled further ahead than this */
export const MAX_AHEAD_MS = 10 * 366 * 24 * 60 * 60_000;

/** How long a run may have a schedule before another run takes it over (the worker that had it is gone) */
export const CLAIM_MS = 10 * 60_000;
/** How many runs in a row may fail for a reason that may pass, before the schedule gives up (about half an hour) */
export const MAX_ATTEMPTS = 30;
/** How many due schedules one look takes on; the rest are a minute later */
const MOST_PER_RUN = 20_000;

/** A run has the schedule at this moment: replacing or cancelling it waits for the run, a minute at most */
const runningNow = (): ApiError => new ApiError({ status: 409, code: 'SCHEDULE_RUNNING', message: 'This schedule is running right now. Try again in a minute.' });

type Row = Prisma.ContentScheduleGetPayload<object>;
type Db = Prisma.TransactionClient;
type Outcome = 'published' | 'unpublished' | 'none';

export class SchedulingService {
  /**
   * Create or update a schedule for content
   */
  async createOrUpdateSchedule(
    organizationId: string,
    contentType: ContentType,
    contentId: string,
    input: CreateScheduleInput,
    actor?: Actor | null
  ): Promise<ScheduleResponse> {
    const scheduleType = toScheduleType(input.schedule_type);

    // Validate input based on schedule type
    this.validateScheduleInput(scheduleType, input);

    // Only content of the caller's organization can be scheduled; anything else is "not found"
    const onSite = await this.assertOwnedContent(organizationId, contentType, contentId);
    // Spec 083: a schedule would publish past the reviewers of an open review (spec 051)
    await this.assertNoOpenReview(organizationId, contentType, contentId);
    // Only a take-down: for an item that is on the site. It waits as `ACTIVE`, the state of an item that a
    // schedule has published and will take down.
    const takeDownOnly = scheduleType === 'ONE_TIME' && !input.publish_at;
    if (takeDownOnly && !onSite) throw ApiError.badRequest('This item is not on the site, so there is nothing to take down. Give a publish_at as well, or publish it first.', { errors: { publish_at: ['needed'] } });

    // Parse dates
    const publishAt = input.publish_at ? new Date(input.publish_at) : null;
    const unpublishAt = input.unpublish_at ? new Date(input.unpublish_at) : null;

    // Convert recurring rule to internal format
    const recurringRule = input.recurring_rule
      ? {
          frequency: input.recurring_rule.frequency,
          daysOfWeek: input.recurring_rule.days_of_week,
          daysOfMonth: input.recurring_rule.days_of_month,
          months: input.recurring_rule.months,
          startDate: input.recurring_rule.start_date,
          endDate: input.recurring_rule.end_date,
          excludeDates: input.recurring_rule.exclude_dates,
        }
      : null;

    const timezone = input.timezone || 'UTC';

    // Calculate next execution time
    const nextExecutionAt = takeDownOnly
      ? unpublishAt
      : this.calculateNextExecution(scheduleType, publishAt, unpublishAt, recurringRule, input.window_start ?? null, input.window_end ?? null, timezone);

    const where = { contentType_contentId_organizationId: { contentType, contentId, organizationId } };
    const said = {
      scheduleType,
      publishAt,
      unpublishAt,
      recurringRule: recurringRule as Prisma.InputJsonValue,
      windowStart: input.window_start ?? null,
      windowEnd: input.window_end ?? null,
      timezone,
      status: takeDownOnly ? ('ACTIVE' as const) : ('PENDING' as const),
      nextExecutionAt,
      claimedAt: null,
      attempts: 0,
      // Who made it: a new schedule, or one that takes the place of another, is this person's
      createdBy: actor ? (storedActor(actor) as unknown as Prisma.InputJsonValue) : Prisma.DbNull,
      failure: Prisma.DbNull,
    };
    // Whether one was waiting is read in the step that replaces it. A schedule that a run has just now is left
    // alone: the run finishes with the schedule it started with, and the person tries again in a minute.
    const { schedule, replaced } = await prisma.$transaction(async (tx) => {
      const [before] = await tx.$queryRaw<Array<{ status: string; claimedAt: Date | null }>>`SELECT "status"::text AS "status", "claimedAt" FROM "ContentSchedule" WHERE "organizationId" = ${organizationId} AND "contentType"::text = ${contentType} AND "contentId" = ${contentId} FOR UPDATE`;
      if (before && this.running(before.claimedAt)) throw runningNow();
      const row = await tx.contentSchedule.upsert({
        where,
        create: { organizationId, contentType, contentId, ...said },
        // (`createdAt` is when this schedule was made, not the first one the item ever had)
        update: { ...said, executionCount: 0, lastExecutedAt: null, createdAt: new Date() },
      });
      return { schedule: row, replaced: !!before && (WAITING as readonly string[]).includes(before.status) };
    });

    return { ...this.toScheduleResponse(schedule), replaced };
  }

  /**
   * Get schedule for content
   */
  async getSchedule(
    organizationId: string,
    contentType: ContentType,
    contentId: string
  ): Promise<ScheduleResponse | null> {
    const schedule = await prisma.contentSchedule.findUnique({
      where: {
        contentType_contentId_organizationId: {
          contentType,
          contentId,
          organizationId,
        },
      },
    });

    if (!schedule) {
      return null;
    }

    return this.toScheduleResponse(schedule);
  }

  /**
   * Delete schedule for content
   */
  async deleteSchedule(
    organizationId: string,
    contentType: ContentType,
    contentId: string
  ): Promise<'cancelled' | 'dismissed'> {
    const schedule = await prisma.contentSchedule.findUnique({
      where: {
        contentType_contentId_organizationId: {
          contentType,
          contentId,
          organizationId,
        },
      },
    });

    if (!schedule) {
      throw ApiError.notFound('Schedule');
    }

    if (this.running(schedule.claimedAt)) throw runningNow();
    // A schedule that could not run is dismissed: it has been seen, and stops being counted among the failed
    if (schedule.status === 'FAILED') {
      await prisma.contentSchedule.updateMany({ where: { id: schedule.id, status: 'FAILED' }, data: { status: 'CANCELLED' } });
      return 'dismissed';
    }
    // Only what is still to come can be cancelled. (Conditional: a run that starts just now wins, and the
    // person is told that it ran.)
    const { count } = await prisma.contentSchedule.updateMany({
      where: { id: schedule.id, status: { in: [...WAITING] }, ...this.notRunning(new Date()) },
      data: { status: 'CANCELLED', nextExecutionAt: null },
    });
    if (count === 0) {
      const now = await prisma.contentSchedule.findUnique({ where: { id: schedule.id }, select: { status: true, claimedAt: true } });
      if (now && this.running(now.claimedAt)) throw runningNow();
      const state = now?.status ?? schedule.status;
      const words = state === 'COMPLETED' ? 'It has already run.' : state === 'FAILED' ? 'Its run could not be done.' : 'It was cancelled before.';
      throw new ApiError({ status: 409, code: 'NOT_SCHEDULED', message: `There is no schedule waiting to cancel. ${words}`, details: { status: state.toLowerCase() } });
    }
    return 'cancelled';
  }

  /** A run has the schedule now (and has not had it for longer than a run can take) */
  private running(claimedAt: Date | null | undefined, now: Date = new Date()): boolean {
    return !!claimedAt && claimedAt.getTime() > now.getTime() - CLAIM_MS;
  }

  private notRunning(now: Date): Prisma.ContentScheduleWhereInput {
    return { OR: [{ claimedAt: null }, { claimedAt: { lte: new Date(now.getTime() - CLAIM_MS) } }] };
  }

  /**
   * List all scheduled content
   */
  async listSchedules(
    organizationId: string,
    options: ScheduleListOptions = {}
  ): Promise<{ schedules: ScheduleListItem[]; total: number }> {
    const { contentType, status, upcoming, from, to, page = 1, pageSize = 20 } = options;
    const skip = (page - 1) * pageSize;

    const where: Prisma.ContentScheduleWhereInput = {
      organizationId,
      status: { not: 'CANCELLED' },
    };

    if (contentType) {
      where.contentType = contentType;
    }

    if (status) {
      where.status = status;
    } else if (upcoming) {
      where.status = { in: [...WAITING] };
    }

    if (from || to) {
      where.nextExecutionAt = {};
      if (from) {
        where.nextExecutionAt.gte = from;
      }
      if (to) {
        where.nextExecutionAt.lte = to;
      }
    }

    const [schedules, total] = await Promise.all([
      prisma.contentSchedule.findMany({
        where,
        // Soonest first; what has nothing to come (done, failed) after it, newest change first
        orderBy: [{ nextExecutionAt: { sort: 'asc', nulls: 'last' } }, { updatedAt: 'desc' }],
        skip,
        take: pageSize,
      }),
      prisma.contentSchedule.count({ where }),
    ]);

    const scheduleItems = await Promise.all(
      schedules.map(async (schedule) => {
        const described = await this.describeContent(organizationId, schedule.contentType, schedule.contentId);
        return this.toScheduleListItem(schedule, described?.title ?? 'Untitled', described?.content ?? null);
      })
    );

    return { schedules: scheduleItems, total };
  }

  /**
   * Check if content should be visible based on schedule
   */
  async isContentVisible(
    organizationId: string,
    contentType: ContentType,
    contentId: string,
    preview: boolean = false
  ): Promise<boolean> {
    // Preview mode bypasses schedule restrictions
    if (preview) {
      return true;
    }

    const schedule = await prisma.contentSchedule.findUnique({
      where: {
        contentType_contentId_organizationId: {
          contentType,
          contentId,
          organizationId,
        },
      },
    });

    // No schedule means content is always visible (if published)
    if (!schedule) {
      return true;
    }

    // Check based on schedule type and status
    switch (schedule.scheduleType) {
      case 'EMBARGO':
        // Hidden if still pending
        return schedule.status !== 'PENDING';

      case 'RECURRING':
        // Visible only when active
        return schedule.status === 'ACTIVE';

      case 'ONE_TIME':
        // Hidden if pending or after unpublish
        if (schedule.status === 'PENDING') {
          return false;
        }
        if (schedule.status === 'COMPLETED' && schedule.unpublishAt) {
          return false;
        }
        return true;

      default:
        return true;
    }
  }

  /**
   * Process pending schedules (called by worker)
   */
  async processPendingSchedules(): Promise<{
    processed: number;
    published: number;
    unpublished: number;
    failed: number;
  }> {
    const now = new Date();
    let processed = 0;
    let published = 0;
    let unpublished = 0;
    let failed = 0;

    // A failure that has been dealt with (the item was published since) stops being one
    await this.settleFailures().catch((error: unknown) => console.error('Settling failed schedules did not work:', error));

    // Every schedule whose time has come and that no run has: all of them, a page at a time, so that none is
    // left behind however many there are. Only ids: each is read again once this run has claimed it.
    const dueNow: Prisma.ContentScheduleWhereInput = { AND: [this.dueWhere(now), this.notRunning(now)] };
    const found: Array<{ id: string; organizationId: string }> = [];
    for (let cursor: string | undefined; found.length < MOST_PER_RUN; ) {
      const page = await prisma.contentSchedule.findMany({ where: dueNow, orderBy: { id: 'asc' }, select: { id: true, organizationId: true }, take: 500, ...(cursor && { cursor: { id: cursor }, skip: 1 }) });
      found.push(...page);
      if (page.length < 500) break;
      cursor = page.at(-1)!.id;
    }
    // In turn by environment: one with very many due schedules does not make the others wait for all of them
    const queues = new Map<string, string[]>();
    for (const { id, organizationId } of found) queues.set(organizationId, [...(queues.get(organizationId) ?? []), id]);
    const inTurn: string[] = [];
    for (let i = 0; inTurn.length < found.length; i++) for (const ids of queues.values()) if (ids[i] !== undefined) inTurn.push(ids[i]!);

    for (const id of inTurn) {
      // Each schedule on its own: one that cannot run must not stop the ones after it
      let ran: { schedule: Row; result: Outcome | 'failed' | 'again' } | null;
      try {
        ran = await this.runClaimed(id, now);
      } catch (error) {
        failed++;
        processed++;
        console.error(`Schedule ${id}: its run could not be recorded:`, error);
        continue;
      }
      if (!ran || ran.result === 'none') continue;
      processed++;
      if (ran.result === 'failed' || ran.result === 'again') {
        failed++;
        continue;
      }
      // Spec 056: scheduled publishing is audited as the system
      const kind = ran.schedule.contentType.toLowerCase();
      recordAuditEvent({
        organizationId: ran.schedule.organizationId,
        actorType: 'system',
        actorLabel: 'scheduler',
        action: `content.${kind}.${ran.result}`,
        resourceType: kind,
        resourceId: ran.schedule.contentId,
        metadata: { scheduleId: ran.schedule.id, scheduleType: ran.schedule.scheduleType },
      });
      if (ran.result === 'published') published++;
      if (ran.result === 'unpublished') unpublished++;
    }

    return { processed, published, unpublished, failed };
  }

  /** The schedules whose time has come */
  private dueWhere(now: Date): Prisma.ContentScheduleWhereInput {
    return {
      OR: [
        // Publish time reached (an embargo is a schedule to publish)
        { scheduleType: { in: ['ONE_TIME', 'EMBARGO'] }, status: 'PENDING', publishAt: { lte: now } },
        // One-time: take-down time reached
        { scheduleType: 'ONE_TIME', status: 'ACTIVE', unpublishAt: { lte: now } },
        // Recurring: needs evaluation
        { scheduleType: 'RECURRING', status: { in: ['PENDING', 'ACTIVE', 'INACTIVE'] }, nextExecutionAt: { lte: now } },
      ],
    };
  }

  /**
   * Runs one schedule that this run has claimed (spec 083). The claim is one conditional write: of two workers
   * one gets it, and a schedule that was replaced or cancelled a moment before is no longer due and is not
   * claimed. While it is claimed nobody replaces or cancels it (they are told to try again in a minute). The
   * publish itself happens outside any transaction, however long its hooks take, and the schedule's new state is
   * written afterwards in a write of its own. A claim whose worker died is taken over after `CLAIM_MS`: the item
   * is then published already, the publish finds nothing to do, and the schedule is finished.
   */
  private async runClaimed(id: string, now: Date): Promise<{ schedule: Row; result: Outcome | 'failed' | 'again' } | null> {
    const claimedAt = new Date();
    const { count } = await prisma.contentSchedule.updateMany({ where: { id, AND: [this.dueWhere(now), this.notRunning(now)] }, data: { claimedAt } });
    if (count === 0) return null;
    const schedule = await prisma.contentSchedule.findUnique({ where: { id } });
    if (!schedule) return null;
    try {
      return { schedule, result: await this.processSchedule(schedule, now, prisma) };
    } catch (error) {
      const failure = this.lastingFailure(error);
      if (failure) {
        await this.markFailed(schedule, failure, error, now);
        return { schedule, result: 'failed' };
      }
      // A reason that may pass (the database was away, a hook did not answer): again at the next look, so many times
      const attempts = schedule.attempts + 1;
      if (attempts >= MAX_ATTEMPTS) {
        console.error(`Schedule ${id} failed ${attempts} times and is given up:`, error);
        await this.markFailed(schedule, { reason: 'kept_failing', message: `It was tried ${attempts} times and could not be done.` }, error, now);
        return { schedule, result: 'failed' };
      }
      console.error(`Schedule ${id} failed (try ${attempts} of ${MAX_ATTEMPTS}) and will be tried again:`, error);
      await prisma.contentSchedule.updateMany({ where: { id, claimedAt: schedule.claimedAt }, data: { attempts, claimedAt: null } });
      return { schedule, result: 'again' };
    }
  }

  /** What a run was about to do when it stopped */
  private stepOf(schedule: Row): 'publish' | 'unpublish' {
    return schedule.status === 'ACTIVE' ? 'unpublish' : 'publish';
  }

  /**
   * A reason that asking again would not change: the content is gone (deleted, or never in the schedule's
   * organization); a gate said no (spec 067); the content does not fit its type (spec 079); a review is open
   * (spec 051). A hook that could not be asked or did not answer said nothing: that may pass, like the database
   * being away, and is tried again (so many times).
   */
  private lastingFailure(error: unknown): { reason: string; message: string; hook?: string } | null {
    if (error instanceof ScheduledContentMissingError) return { reason: 'content_not_found', message: 'The item is no longer there.' };
    // (Names of fields and of hooks, and what a hook said: never the content)
    if (error instanceof HookRefusedError) return error.details?.unavailable === true ? null : { reason: 'hook_refused', message: error.message.slice(0, 300), hook: typeof error.details?.hook === 'string' ? error.details.hook : '' };
    if (error instanceof ContentRefusedError) return { reason: 'content_invalid', message: error.message.slice(0, 300) };
    if (error instanceof ApiError && error.code === 'REVIEW_OPEN') return { reason: 'review_open', message: 'The item was in review when its time came.' };
    return null;
  }

  /** The schedule is over, and says why: on itself (for whoever looks at it) and in the audit log, once */
  private async markFailed(schedule: Row, failure: { reason: string; message: string; hook?: string }, error: unknown, now: Date): Promise<void> {
    const went = publishedBefore(error);
    const kept: ScheduleFailure = { reason: failure.reason, message: failure.message, at: now.toISOString(), step: this.stepOf(schedule), ...(went.length > 0 && { published_locales: went }) };
    await prisma.contentSchedule.updateMany({ where: { id: schedule.id, claimedAt: schedule.claimedAt }, data: { status: 'FAILED', nextExecutionAt: null, claimedAt: null, failure: kept as unknown as Prisma.InputJsonValue } });
    const kind = schedule.contentType.toLowerCase();
    recordAuditEvent({
      organizationId: schedule.organizationId,
      actorType: 'system',
      actorLabel: 'scheduler',
      action: 'content.schedule.failed',
      outcome: 'failure',
      resourceType: kind,
      resourceId: schedule.contentId,
      metadata: { scheduleId: schedule.id, scheduleType: schedule.scheduleType, reason: failure.reason, step: kept.step, ...(failure.reason !== 'content_not_found' && { message: failure.message.slice(0, 200) }), ...(failure.hook !== undefined && { hook: failure.hook }), ...(went.length > 0 && { published_locales: went }) },
    });
  }

  /**
   * A schedule that could not publish, whose item was published since (by hand, or by a later schedule), has been
   * dealt with: it stops counting as failed. Looked at with every run; there are never many.
   */
  private async settleFailures(): Promise<void> {
    const failed = await prisma.contentSchedule.findMany({ where: { status: 'FAILED' }, select: { id: true, organizationId: true, contentType: true, contentId: true, failure: true }, take: 500, orderBy: { updatedAt: 'desc' } });
    for (const row of failed) {
      const f = row.failure as { at?: unknown; step?: unknown } | null;
      const at = typeof f?.at === 'string' ? new Date(f.at) : null;
      if (!at || Number.isNaN(at.getTime()) || f?.step === 'unpublish') continue;
      const where = { id: row.contentId, organizationId: row.organizationId, deletedAt: null, status: 'PUBLISHED' as const };
      const since = { where: { isDraft: false, createdAt: { gt: at } }, select: { id: true }, take: 1 };
      const item =
        row.contentType === 'PAGE' ? await prisma.page.findFirst({ where, select: { versions: since } })
        : row.contentType === 'POST' ? await prisma.post.findFirst({ where, select: { versions: since } })
        : await prisma.collectionItem.findFirst({ where, select: { versions: since } });
      if (item?.versions.length) await prisma.contentSchedule.updateMany({ where: { id: row.id, status: 'FAILED' }, data: { status: 'CANCELLED' } });
    }
  }

  /** Moves a claimed schedule to its next state, and lets go of it. False when the claim was lost meanwhile. */
  private async advanceSchedule(schedule: Row, data: Prisma.ContentScheduleUpdateManyMutationInput, _db?: unknown): Promise<boolean> {
    const { count } = await prisma.contentSchedule.updateMany({ where: { id: schedule.id, claimedAt: schedule.claimedAt }, data: { ...data, claimedAt: null, attempts: 0 } });
    if (count === 0) console.error(`Schedule ${schedule.id}: its run finished after another run had taken it over.`);
    return true;
  }

  // Private methods

  private async processSchedule(
    schedule: Prisma.ContentScheduleGetPayload<object>,
    now: Date,
    db: Db
  ): Promise<'published' | 'unpublished' | 'none'> {
    switch (schedule.scheduleType) {
      case 'ONE_TIME':
        return this.processOneTimeSchedule(schedule, now, db);
      case 'RECURRING':
        return this.processRecurringSchedule(schedule, now, db);
      case 'EMBARGO':
        return this.processEmbargoSchedule(schedule, now, db);
      default:
        return 'none';
    }
  }

  private async processOneTimeSchedule(
    schedule: Prisma.ContentScheduleGetPayload<object>,
    now: Date,
    db: Db
  ): Promise<'published' | 'unpublished' | 'none'> {
    if (schedule.status === 'PENDING' && schedule.publishAt && schedule.publishAt <= now) {
      // Publish content
      await this.publishContent(schedule.organizationId, schedule.contentType, schedule.contentId);

      const advanced = await this.advanceSchedule(schedule, {
        status: schedule.unpublishAt ? 'ACTIVE' : 'COMPLETED',
        lastExecutedAt: now,
        nextExecutionAt: schedule.unpublishAt,
        executionCount: { increment: 1 },
      }, db);

      return advanced ? 'published' : 'none';
    }

    if (schedule.status === 'ACTIVE' && schedule.unpublishAt && schedule.unpublishAt <= now) {
      // Unpublish content
      await this.unpublishContent(schedule.organizationId, schedule.contentType, schedule.contentId);

      const advanced = await this.advanceSchedule(schedule, {
        status: 'COMPLETED',
        lastExecutedAt: now,
        nextExecutionAt: null,
        executionCount: { increment: 1 },
      }, db);

      return advanced ? 'unpublished' : 'none';
    }

    return 'none';
  }

  private async processRecurringSchedule(
    schedule: Prisma.ContentScheduleGetPayload<object>,
    now: Date,
    db: Db
  ): Promise<'published' | 'unpublished' | 'none'> {
    const isInWindow = this.isWithinRecurringWindow(schedule, now);

    if (isInWindow && schedule.status !== 'ACTIVE') {
      // Enter window: publish
      await this.publishContent(schedule.organizationId, schedule.contentType, schedule.contentId);

      const advanced = await this.advanceSchedule(schedule, {
        status: 'ACTIVE',
        lastExecutedAt: now,
        nextExecutionAt: this.calculateNextWindowEnd(schedule, now),
        executionCount: { increment: 1 },
      }, db);

      return advanced ? 'published' : 'none';
    }

    if (!isInWindow && schedule.status === 'ACTIVE') {
      // Exit window: unpublish
      await this.unpublishContent(schedule.organizationId, schedule.contentType, schedule.contentId);

      const advanced = await this.advanceSchedule(schedule, {
        status: 'INACTIVE',
        lastExecutedAt: now,
        nextExecutionAt: this.calculateNextWindowStart(schedule, now),
        executionCount: { increment: 1 },
      }, db);

      return advanced ? 'unpublished' : 'none';
    }

    // Nothing to do just now (its window is not open, or still is). It is looked at again when that changes, not
    // every minute for ever: at the next start or end of a window, and at the latest tomorrow.
    const next = isInWindow ? this.calculateNextWindowEnd(schedule, now) : this.calculateNextWindowStart(schedule, now);
    const tomorrow = new Date(now.getTime() + 24 * 60 * 60_000);
    await this.advanceSchedule(schedule, { nextExecutionAt: next && next > now && next < tomorrow ? next : tomorrow }, db);
    return 'none';
  }

  private async processEmbargoSchedule(
    schedule: Prisma.ContentScheduleGetPayload<object>,
    now: Date,
    db: Db
  ): Promise<'published' | 'unpublished' | 'none'> {
    if (schedule.status === 'PENDING' && schedule.publishAt && schedule.publishAt <= now) {
      // Release embargo: publish content
      await this.publishContent(schedule.organizationId, schedule.contentType, schedule.contentId);

      const advanced = await this.advanceSchedule(schedule, {
        status: 'COMPLETED',
        lastExecutedAt: now,
        nextExecutionAt: null,
        executionCount: { increment: 1 },
      }, db);

      return advanced ? 'published' : 'none';
    }

    return 'none';
  }

  private isWithinRecurringWindow(
    schedule: Prisma.ContentScheduleGetPayload<object>,
    now: Date
  ): boolean {
    const rule = schedule.recurringRule as RecurringRule | null;
    if (!rule) return false;

    const timezone = schedule.timezone || 'UTC';

    // Convert to local time in the schedule's timezone
    const localTime = this.toTimezone(now, timezone);
    const dayOfWeek = localTime.getDay();
    const dayOfMonth = localTime.getDate();
    const month = localTime.getMonth() + 1;
    const timeOfDay = this.formatTime(localTime);
    const dateStr = this.formatDate(localTime);

    // Check date range
    if (rule.startDate && dateStr < rule.startDate) return false;
    if (rule.endDate && dateStr > rule.endDate) return false;

    // Check excluded dates
    if (rule.excludeDates?.includes(dateStr)) return false;

    // Check day of week (for weekly)
    if (rule.daysOfWeek && rule.daysOfWeek.length > 0) {
      if (!rule.daysOfWeek.includes(dayOfWeek)) return false;
    }

    // Check day of month (for monthly)
    if (rule.daysOfMonth && rule.daysOfMonth.length > 0) {
      if (!rule.daysOfMonth.includes(dayOfMonth)) return false;
    }

    // Check months (for yearly/seasonal)
    if (rule.months && rule.months.length > 0) {
      if (!rule.months.includes(month)) return false;
    }

    // Check time window
    if (schedule.windowStart && timeOfDay < schedule.windowStart) return false;
    if (schedule.windowEnd && timeOfDay >= schedule.windowEnd) return false;

    return true;
  }

  private calculateNextExecution(
    scheduleType: ScheduleType,
    publishAt: Date | null,
    _unpublishAt: Date | null,
    recurringRule: RecurringRule | null,
    windowStart: string | null,
    windowEnd: string | null,
    timezone: string
  ): Date | null {
    const now = new Date();

    switch (scheduleType) {
      case 'ONE_TIME':
      case 'EMBARGO':
        return publishAt && publishAt > now ? publishAt : null;

      case 'RECURRING':
        if (!recurringRule) return null;
        // Calculate next window start
        return this.calculateNextWindowStartFromRule(
          recurringRule,
          windowStart,
          windowEnd,
          timezone,
          now
        );

      default:
        return null;
    }
  }

  private calculateNextWindowStart(
    schedule: Prisma.ContentScheduleGetPayload<object>,
    now: Date
  ): Date | null {
    const rule = schedule.recurringRule as RecurringRule | null;
    if (!rule) return null;

    return this.calculateNextWindowStartFromRule(
      rule,
      schedule.windowStart,
      schedule.windowEnd,
      schedule.timezone,
      now
    );
  }

  private calculateNextWindowEnd(
    schedule: Prisma.ContentScheduleGetPayload<object>,
    now: Date
  ): Date | null {
    if (!schedule.windowEnd) return null;

    const timezone = schedule.timezone || 'UTC';
    const localTime = this.toTimezone(now, timezone);

    // Parse window end time
    // NaN defaults mirror what Number() yields for a missing part
    const [hours = NaN, minutes = NaN] = schedule.windowEnd.split(':').map(Number);
    const endTime = new Date(localTime);
    endTime.setHours(hours, minutes, 0, 0);

    // If end time is before now, it's tomorrow
    if (endTime <= localTime) {
      endTime.setDate(endTime.getDate() + 1);
    }

    return endTime;
  }

  private calculateNextWindowStartFromRule(
    rule: RecurringRule,
    windowStart: string | null,
    _windowEnd: string | null,
    timezone: string,
    now: Date
  ): Date | null {
    const localTime = this.toTimezone(now, timezone);

    // Simple implementation: calculate next valid day
    for (let i = 0; i < 365; i++) {
      const checkDate = new Date(localTime);
      checkDate.setDate(checkDate.getDate() + i);

      const dayOfWeek = checkDate.getDay();
      const dayOfMonth = checkDate.getDate();
      const month = checkDate.getMonth() + 1;
      const dateStr = this.formatDate(checkDate);

      // Check date range
      if (rule.startDate && dateStr < rule.startDate) continue;
      if (rule.endDate && dateStr > rule.endDate) return null;

      // Check excluded dates
      if (rule.excludeDates?.includes(dateStr)) continue;

      // Check day of week
      if (rule.daysOfWeek && rule.daysOfWeek.length > 0) {
        if (!rule.daysOfWeek.includes(dayOfWeek)) continue;
      }

      // Check day of month
      if (rule.daysOfMonth && rule.daysOfMonth.length > 0) {
        if (!rule.daysOfMonth.includes(dayOfMonth)) continue;
      }

      // Check months
      if (rule.months && rule.months.length > 0) {
        if (!rule.months.includes(month)) continue;
      }

      // Found a valid day
      if (windowStart) {
        // NaN defaults mirror what Number() yields for a missing part
        const [hours = NaN, minutes = NaN] = windowStart.split(':').map(Number);
        checkDate.setHours(hours, minutes, 0, 0);
      } else {
        checkDate.setHours(0, 0, 0, 0);
      }

      // Make sure it's in the future
      if (checkDate > now) {
        return checkDate;
      }
    }

    return null;
  }

  /**
   * The content a schedule points at, looked up by id AND organization. ContentSchedule.contentId
   * has no foreign key, so this is the only thing tying a schedule to its tenant's content.
   */
  private contentWhere(organizationId: string, contentId: string) {
    return { id: contentId, organizationId, deletedAt: null };
  }

  private async assertOwnedContent(
    organizationId: string,
    contentType: ContentType,
    contentId: string
  ): Promise<boolean> {
    const where = this.contentWhere(organizationId, contentId);
    const select = { id: true, status: true };
    let owned: { id: string; status: string } | null = null;

    switch (contentType) {
      case 'PAGE':
        owned = await prisma.page.findFirst({ where, select });
        break;
      case 'POST':
        owned = await prisma.post.findFirst({ where, select });
        break;
      case 'COLLECTION_ITEM':
        owned = await prisma.collectionItem.findFirst({ where, select });
        break;
    }

    if (!owned) {
      throw ApiError.notFound(fromContentType(contentType), contentId);
    }
    return owned.status === 'PUBLISHED';
  }

  /**
   * Spec 083: a schedule would publish an item past the people who are reviewing it (spec 051). The review is
   * finished first; then the item is scheduled, or published by the review itself.
   */
  private async assertNoOpenReview(organizationId: string, contentType: ContentType, contentId: string): Promise<void> {
    const open = await prisma.workflowInstance.findFirst({ where: { organizationId, contentType, contentId, status: 'IN_PROGRESS' }, select: { id: true } });
    if (open) throw new ApiError({ status: 409, code: 'REVIEW_OPEN', message: 'This item is in review. Finish the review first: a schedule would publish it past the reviewers.' });
  }

  /**
   * Publish, as the editor's Publish does at that moment (spec 083): the newest saved version of every language
   * goes on the site, through the content services, so with their checks (the content fits its type, in every
   * language), the hooks before and after, a version, and the event for webhooks. Whoever has the item open is
   * told. Who may read the item (spec 073) is not touched. An item that is on the site already, with nothing
   * newer saved, stays as it is.
   */
  private async publishContent(organizationId: string, contentType: ContentType, contentId: string): Promise<void> {
    // A review opened after the schedule was made (or a schedule that arrived by sync or a backup): the same rule
    await this.assertNoOpenReview(organizationId, contentType, contentId);
    const item = await this.asScheduler(() => publishById(organizationId, contentType, contentId));
    await Promise.all(
      item.locales.map(async (locale) => {
        const facts = await versionFacts(item.kind, item.id, locale);
        if (facts.version) announceSaved({ organizationId, kind: item.kind, id: item.id, locale, version: facts.version, saved_by: facts.version_saved_by });
      })
    );
  }

  /** Take off the site, as the editor's Unpublish does: the hooks, the row, and the event for webhooks */
  private async unpublishContent(organizationId: string, contentType: ContentType, contentId: string): Promise<void> {
    await this.asScheduler(() => unpublishById(organizationId, contentType, contentId));
  }

  /** As the system (versions say "Loomwork" saved them). An item that is gone is a reason that lasts. */
  private async asScheduler<T>(work: () => Promise<T>): Promise<T> {
    try {
      return await runWithHookActor(SYSTEM_ACTOR, work);
    } catch (error) {
      if (error instanceof ApiError && error.status === 404) throw new ScheduledContentMissingError();
      throw error;
    }
  }

  /** An item's title, where it is and whether it is on the site: for the list. Small reads, inside the organization. */
  private async describeContent(organizationId: string, contentType: ContentType, contentId: string): Promise<{ title: string; content: ScheduledContent | null } | null> {
    // Scoped by organization: a schedule row must never surface another tenant's title
    const where = { id: contentId, organizationId };
    const newest = { orderBy: { createdAt: 'desc' as const }, take: 1 };
    const status = (s: string) => (s === 'PUBLISHED' ? ('published' as const) : ('draft' as const));

    switch (contentType) {
      case 'PAGE': {
        const page = await prisma.page.findFirst({ where, select: { slug: true, status: true, deletedAt: true, pageType: { select: { slug: true } }, versions: { ...newest, select: { title: true } } } });
        if (!page) return null;
        return { title: page.versions[0]?.title || page.slug || 'Untitled', content: page.deletedAt ? null : { status: status(page.status), slug: page.slug, page_type: page.pageType?.slug ?? '*' } };
      }
      case 'POST': {
        const post = await prisma.post.findFirst({ where, select: { slug: true, status: true, deletedAt: true, versions: { ...newest, select: { title: true } } } });
        if (!post) return null;
        return { title: post.versions[0]?.title || post.slug || 'Untitled', content: post.deletedAt ? null : { status: status(post.status), slug: post.slug } };
      }
      case 'COLLECTION_ITEM': {
        const item = await prisma.collectionItem.findFirst({ where, select: { numericId: true, status: true, deletedAt: true, collection: { select: { key: true } }, versions: { ...newest, select: { fields: true } } } });
        if (!item) return null;
        const fields = (item.versions[0]?.fields ?? {}) as Record<string, unknown>;
        const title = ['title', 'name', 'question', 'headline', 'label'].map((key) => fields[key]).find((v): v is string => typeof v === 'string' && v.trim().length > 0);
        return { title: title ?? `Item ${item.numericId}`, content: item.deletedAt ? null : { status: status(item.status), collection: item.collection.key, item: item.numericId } };
      }
    }
  }

  private validateScheduleInput(scheduleType: ScheduleType, input: CreateScheduleInput): void {
    // An unknown zone would throw every time the schedule is evaluated
    if (input.timezone !== undefined && !isValidTimeZone(input.timezone)) {
      throw ApiError.badRequest('timezone must be an IANA time zone, for example Europe/London');
    }
    // Spec 083: a time that has passed would run at once, without anyone meaning it; and an end that is not
    // after its start would take the item down as it goes up
    const publishAt = input.publish_at ? Date.parse(input.publish_at) : null;
    const unpublishAt = input.unpublish_at ? Date.parse(input.unpublish_at) : null;
    const now = Date.now();
    if (publishAt !== null && publishAt < now - PAST_GRACE_MS) throw ApiError.badRequest('publish_at is in the past. Choose a time that is still to come, or publish now.', { errors: { publish_at: ['in the past'] } });
    if (unpublishAt !== null && unpublishAt < now - PAST_GRACE_MS) throw ApiError.badRequest('unpublish_at is in the past.', { errors: { unpublish_at: ['in the past'] } });
    if (publishAt !== null && unpublishAt !== null && unpublishAt <= publishAt) throw ApiError.badRequest('unpublish_at must be after publish_at.', { errors: { unpublish_at: ['not after publish_at'] } });
    for (const [name, at] of [['publish_at', publishAt], ['unpublish_at', unpublishAt]] as const) {
      if (at !== null && at > now + MAX_AHEAD_MS) throw ApiError.badRequest(`${name} is more than ten years ahead.`, { errors: { [name]: ['too far ahead'] } });
    }

    switch (scheduleType) {
      case 'ONE_TIME':
        // (With only an unpublish_at it is a take-down, for an item that is on the site: checked with the item)
        if (!input.publish_at && !input.unpublish_at) {
          throw ApiError.badRequest('publish_at is required for one_time schedule (or unpublish_at alone, to take down an item that is on the site)');
        }
        break;
      case 'EMBARGO':
        if (!input.publish_at) {
          throw ApiError.badRequest('publish_at is required for embargo schedule');
        }
        break;
      case 'RECURRING':
        if (!input.recurring_rule) {
          throw ApiError.badRequest('recurring_rule is required for recurring schedule');
        }
        if (!input.recurring_rule.start_date) {
          throw ApiError.badRequest('start_date is required in recurring_rule');
        }
        if (!windowInOrder(input.window_start, input.window_end)) {
          throw ApiError.badRequest('window_end must be later in the day than window_start: a window that runs past midnight never opens.', { errors: { window_end: ['not after window_start'] } });
        }
        break;
    }
  }

  private toScheduleResponse(
    schedule: Prisma.ContentScheduleGetPayload<object>
  ): ScheduleResponse {
    return {
      id: schedule.id,
      schedule_type: toSnakeCase(schedule.scheduleType),
      publish_at: schedule.publishAt?.toISOString() ?? null,
      unpublish_at: schedule.unpublishAt?.toISOString() ?? null,
      recurring_rule: schedule.recurringRule as RecurringRule | null,
      window_start: schedule.windowStart,
      window_end: schedule.windowEnd,
      timezone: schedule.timezone,
      status: schedule.status.toLowerCase(),
      next_execution_at: schedule.nextExecutionAt?.toISOString() ?? null,
      last_executed_at: schedule.lastExecutedAt?.toISOString() ?? null,
      execution_count: schedule.executionCount,
      created_by: savedByView(schedule.createdBy),
      created_at: schedule.createdAt.toISOString(),
      failure: this.failureOf(schedule),
    };
  }

  private toScheduleListItem(
    schedule: Prisma.ContentScheduleGetPayload<object>,
    title: string,
    content: ScheduledContent | null = null
  ): ScheduleListItem {
    return {
      id: schedule.id,
      content_type: fromContentType(schedule.contentType),
      content_id: schedule.contentId,
      content_title: title,
      schedule_type: toSnakeCase(schedule.scheduleType),
      publish_at: schedule.publishAt?.toISOString() ?? null,
      unpublish_at: schedule.unpublishAt?.toISOString() ?? null,
      window_start: schedule.windowStart,
      window_end: schedule.windowEnd,
      timezone: schedule.timezone,
      status: schedule.status.toLowerCase(),
      next_execution_at: schedule.nextExecutionAt?.toISOString() ?? null,
      last_executed_at: schedule.lastExecutedAt?.toISOString() ?? null,
      updated_at: schedule.updatedAt.toISOString(),
      content,
      created_by: savedByView(schedule.createdBy),
      created_at: schedule.createdAt.toISOString(),
      failure: this.failureOf(schedule),
    };
  }

  /** Why a run could not be done, as it was kept; nothing for a schedule that did not fail */
  private failureOf(schedule: Row): ScheduleFailure | null {
    const f = schedule.failure as { reason?: unknown; message?: unknown; at?: unknown; step?: unknown; published_locales?: unknown } | null;
    if (schedule.status !== 'FAILED' || !f || typeof f.reason !== 'string') return null;
    return {
      reason: f.reason,
      message: typeof f.message === 'string' ? f.message : '',
      at: typeof f.at === 'string' ? f.at : schedule.updatedAt.toISOString(),
      ...((f.step === 'publish' || f.step === 'unpublish') && { step: f.step }),
      ...(Array.isArray(f.published_locales) && { published_locales: f.published_locales.filter((l): l is string => typeof l === 'string').slice(0, 50) }),
    };
  }

  // Timezone utilities
  private toTimezone(date: Date, timezone: string): Date {
    // Simple timezone conversion using Intl
    const options: Intl.DateTimeFormatOptions = {
      timeZone: timezone,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
      hour12: false,
    };

    const formatted = new Intl.DateTimeFormat('en-CA', options).format(date);
    const [datePart, timePart] = formatted.split(', ');
    if (datePart === undefined || timePart === undefined) {
      throw new TypeError(`Unexpected date format: ${formatted}`);
    }
    // NaN defaults mirror what Number() yields for a missing part
    const [year = NaN, month = NaN, day = NaN] = datePart.split('-').map(Number);
    const [hour = NaN, minute = NaN, second = NaN] = timePart.split(':').map(Number);

    return new Date(year, month - 1, day, hour, minute, second);
  }

  private formatTime(date: Date): string {
    return `${String(date.getHours()).padStart(2, '0')}:${String(date.getMinutes()).padStart(2, '0')}`;
  }

  private formatDate(date: Date): string {
    return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
  }
}

export const schedulingService = new SchedulingService();
