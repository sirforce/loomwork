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
  toScheduleType,
  toSnakeCase,
  fromContentType,
} from './scheduling.types.js';

export class SchedulingService {
  /**
   * Create or update a schedule for content
   */
  async createOrUpdateSchedule(
    organizationId: string,
    contentType: ContentType,
    contentId: string,
    input: CreateScheduleInput
  ): Promise<ScheduleResponse> {
    const scheduleType = toScheduleType(input.schedule_type);

    // Validate input based on schedule type
    this.validateScheduleInput(scheduleType, input);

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
    const nextExecutionAt = this.calculateNextExecution(
      scheduleType,
      publishAt,
      unpublishAt,
      recurringRule,
      input.window_start ?? null,
      input.window_end ?? null,
      timezone
    );

    // Upsert the schedule
    const schedule = await prisma.contentSchedule.upsert({
      where: {
        contentType_contentId_organizationId: {
          contentType,
          contentId,
          organizationId,
        },
      },
      create: {
        organizationId,
        contentType,
        contentId,
        scheduleType,
        publishAt,
        unpublishAt,
        recurringRule: recurringRule as Prisma.InputJsonValue,
        windowStart: input.window_start ?? null,
        windowEnd: input.window_end ?? null,
        timezone,
        status: 'PENDING',
        nextExecutionAt,
      },
      update: {
        scheduleType,
        publishAt,
        unpublishAt,
        recurringRule: recurringRule as Prisma.InputJsonValue,
        windowStart: input.window_start ?? null,
        windowEnd: input.window_end ?? null,
        timezone,
        status: 'PENDING',
        nextExecutionAt,
        executionCount: 0,
        lastExecutedAt: null,
      },
    });

    return this.toScheduleResponse(schedule);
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
  ): Promise<void> {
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

    await prisma.contentSchedule.update({
      where: { id: schedule.id },
      data: { status: 'CANCELLED' },
    });
  }

  /**
   * List all scheduled content
   */
  async listSchedules(
    organizationId: string,
    options: ScheduleListOptions = {}
  ): Promise<{ schedules: ScheduleListItem[]; total: number }> {
    const { contentType, status, from, to, page = 1, pageSize = 20 } = options;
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
        orderBy: { nextExecutionAt: 'asc' },
        skip,
        take: pageSize,
      }),
      prisma.contentSchedule.count({ where }),
    ]);

    // Get content titles
    const scheduleItems = await Promise.all(
      schedules.map(async (schedule) => {
        const title = await this.getContentTitle(
          schedule.contentType,
          schedule.contentId
        );
        return this.toScheduleListItem(schedule, title);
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
  }> {
    const now = new Date();
    let processed = 0;
    let published = 0;
    let unpublished = 0;

    // Find schedules that need action
    const schedules = await prisma.contentSchedule.findMany({
      where: {
        OR: [
          // One-time: publish time reached
          {
            scheduleType: 'ONE_TIME',
            status: 'PENDING',
            publishAt: { lte: now },
          },
          // One-time: unpublish time reached
          {
            scheduleType: 'ONE_TIME',
            status: 'ACTIVE',
            unpublishAt: { lte: now },
          },
          // Recurring: needs evaluation
          {
            scheduleType: 'RECURRING',
            status: { in: ['PENDING', 'ACTIVE', 'INACTIVE'] },
            nextExecutionAt: { lte: now },
          },
          // Embargo: release time reached
          {
            scheduleType: 'EMBARGO',
            status: 'PENDING',
            publishAt: { lte: now },
          },
        ],
      },
    });

    for (const schedule of schedules) {
      const result = await this.processSchedule(schedule, now);
      if (result !== 'none') {
        // Spec 056: scheduled publishing is audited as the system
        const kind = schedule.contentType.toLowerCase();
        recordAuditEvent({
          organizationId: schedule.organizationId,
          actorType: 'system',
          actorLabel: 'scheduler',
          action: `content.${kind}.${result}`,
          resourceType: kind,
          resourceId: schedule.contentId,
          metadata: { scheduleId: schedule.id, scheduleType: schedule.scheduleType },
        });
      }
      processed++;
      if (result === 'published') published++;
      if (result === 'unpublished') unpublished++;
    }

    return { processed, published, unpublished };
  }

  // Private methods

  private async processSchedule(
    schedule: Prisma.ContentScheduleGetPayload<object>,
    now: Date
  ): Promise<'published' | 'unpublished' | 'none'> {
    switch (schedule.scheduleType) {
      case 'ONE_TIME':
        return this.processOneTimeSchedule(schedule, now);
      case 'RECURRING':
        return this.processRecurringSchedule(schedule, now);
      case 'EMBARGO':
        return this.processEmbargoSchedule(schedule, now);
      default:
        return 'none';
    }
  }

  private async processOneTimeSchedule(
    schedule: Prisma.ContentScheduleGetPayload<object>,
    now: Date
  ): Promise<'published' | 'unpublished' | 'none'> {
    if (schedule.status === 'PENDING' && schedule.publishAt && schedule.publishAt <= now) {
      // Publish content
      await this.publishContent(schedule.contentType, schedule.contentId);

      await prisma.contentSchedule.update({
        where: { id: schedule.id },
        data: {
          status: schedule.unpublishAt ? 'ACTIVE' : 'COMPLETED',
          lastExecutedAt: now,
          nextExecutionAt: schedule.unpublishAt,
          executionCount: { increment: 1 },
        },
      });

      return 'published';
    }

    if (schedule.status === 'ACTIVE' && schedule.unpublishAt && schedule.unpublishAt <= now) {
      // Unpublish content
      await this.unpublishContent(schedule.contentType, schedule.contentId);

      await prisma.contentSchedule.update({
        where: { id: schedule.id },
        data: {
          status: 'COMPLETED',
          lastExecutedAt: now,
          nextExecutionAt: null,
          executionCount: { increment: 1 },
        },
      });

      return 'unpublished';
    }

    return 'none';
  }

  private async processRecurringSchedule(
    schedule: Prisma.ContentScheduleGetPayload<object>,
    now: Date
  ): Promise<'published' | 'unpublished' | 'none'> {
    const isInWindow = this.isWithinRecurringWindow(schedule, now);

    if (isInWindow && schedule.status !== 'ACTIVE') {
      // Enter window: publish
      await this.publishContent(schedule.contentType, schedule.contentId);

      await prisma.contentSchedule.update({
        where: { id: schedule.id },
        data: {
          status: 'ACTIVE',
          lastExecutedAt: now,
          nextExecutionAt: this.calculateNextWindowEnd(schedule, now),
          executionCount: { increment: 1 },
        },
      });

      return 'published';
    }

    if (!isInWindow && schedule.status === 'ACTIVE') {
      // Exit window: unpublish
      await this.unpublishContent(schedule.contentType, schedule.contentId);

      await prisma.contentSchedule.update({
        where: { id: schedule.id },
        data: {
          status: 'INACTIVE',
          lastExecutedAt: now,
          nextExecutionAt: this.calculateNextWindowStart(schedule, now),
          executionCount: { increment: 1 },
        },
      });

      return 'unpublished';
    }

    return 'none';
  }

  private async processEmbargoSchedule(
    schedule: Prisma.ContentScheduleGetPayload<object>,
    now: Date
  ): Promise<'published' | 'unpublished' | 'none'> {
    if (schedule.status === 'PENDING' && schedule.publishAt && schedule.publishAt <= now) {
      // Release embargo: publish content
      await this.publishContent(schedule.contentType, schedule.contentId);

      await prisma.contentSchedule.update({
        where: { id: schedule.id },
        data: {
          status: 'COMPLETED',
          lastExecutedAt: now,
          nextExecutionAt: null,
          executionCount: { increment: 1 },
        },
      });

      return 'published';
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

  private async publishContent(contentType: ContentType, contentId: string): Promise<void> {
    switch (contentType) {
      case 'PAGE':
        await prisma.page.update({
          where: { id: contentId },
          data: { status: 'PUBLISHED', publishedAt: new Date() },
        });
        break;
      case 'POST':
        await prisma.post.update({
          where: { id: contentId },
          data: { status: 'PUBLISHED', publishedAt: new Date() },
        });
        break;
      case 'COLLECTION_ITEM':
        await prisma.collectionItem.update({
          where: { id: contentId },
          data: { status: 'PUBLISHED', publishedAt: new Date() },
        });
        break;
    }
  }

  private async unpublishContent(contentType: ContentType, contentId: string): Promise<void> {
    switch (contentType) {
      case 'PAGE':
        await prisma.page.update({
          where: { id: contentId },
          data: { status: 'DRAFT' },
        });
        break;
      case 'POST':
        await prisma.post.update({
          where: { id: contentId },
          data: { status: 'DRAFT' },
        });
        break;
      case 'COLLECTION_ITEM':
        await prisma.collectionItem.update({
          where: { id: contentId },
          data: { status: 'DRAFT' },
        });
        break;
    }
  }

  private async getContentTitle(
    contentType: ContentType,
    contentId: string
  ): Promise<string> {
    switch (contentType) {
      case 'PAGE': {
        const page = await prisma.page.findUnique({
          where: { id: contentId },
          include: {
            versions: {
              orderBy: { createdAt: 'desc' },
              take: 1,
            },
          },
        });
        return page?.versions[0]?.title || page?.slug || 'Untitled';
      }
      case 'POST': {
        const post = await prisma.post.findUnique({
          where: { id: contentId },
          include: {
            versions: {
              orderBy: { createdAt: 'desc' },
              take: 1,
            },
          },
        });
        return post?.versions[0]?.title || post?.slug || 'Untitled';
      }
      case 'COLLECTION_ITEM': {
        const item = await prisma.collectionItem.findUnique({
          where: { id: contentId },
          include: {
            versions: {
              orderBy: { createdAt: 'desc' },
              take: 1,
            },
          },
        });
        const fields = item?.versions[0]?.fields as Record<string, unknown> | null;
        return (fields?.title as string) || (fields?.name as string) || `Item ${item?.numericId}`;
      }
    }
  }

  private validateScheduleInput(scheduleType: ScheduleType, input: CreateScheduleInput): void {
    switch (scheduleType) {
      case 'ONE_TIME':
        if (!input.publish_at) {
          throw ApiError.badRequest('publish_at is required for one_time schedule');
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
    };
  }

  private toScheduleListItem(
    schedule: Prisma.ContentScheduleGetPayload<object>,
    title: string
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
      status: schedule.status.toLowerCase(),
      next_execution_at: schedule.nextExecutionAt?.toISOString() ?? null,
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
