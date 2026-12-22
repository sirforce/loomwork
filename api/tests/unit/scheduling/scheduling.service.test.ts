import { describe, it, expect, vi, beforeEach } from 'vitest';
import { SchedulingService } from '../../../src/modules/scheduling/scheduling.service.js';

// Mock prisma
vi.mock('../../../src/shared/database/client.js', () => ({
  prisma: {
    contentSchedule: {
      findUnique: vi.fn(),
      findMany: vi.fn(),
      count: vi.fn(),
      upsert: vi.fn(),
      update: vi.fn(),
      updateMany: vi.fn(),
    },
    page: {
      findFirst: vi.fn(),
      updateMany: vi.fn(),
    },
    post: {
      findFirst: vi.fn(),
      updateMany: vi.fn(),
    },
    collectionItem: {
      findFirst: vi.fn(),
      updateMany: vi.fn(),
    },
  },
}));

import { prisma } from '../../../src/shared/database/client.js';
import * as auditWriter from '../../../src/shared/audit/writer.js';

describe('SchedulingService', () => {
  let service: SchedulingService;

  beforeEach(() => {
    vi.clearAllMocks();
    service = new SchedulingService();
    // The content belongs to the schedule's organization unless a test says otherwise
    vi.mocked(prisma.page.findFirst).mockResolvedValue({ id: 'page-1', status: 'DRAFT', pageType: null, versions: [] } as never);
    vi.mocked(prisma.post.findFirst).mockResolvedValue({ id: 'post-1', versions: [] } as never);
    vi.mocked(prisma.collectionItem.findFirst).mockResolvedValue({ id: 'item-1', status: 'DRAFT', collection: { schema: { fields: [] } }, versions: [] } as never);
    vi.mocked(prisma.page.updateMany).mockResolvedValue({ count: 1 } as never);
    vi.mocked(prisma.post.updateMany).mockResolvedValue({ count: 1 } as never);
    vi.mocked(prisma.collectionItem.updateMany).mockResolvedValue({ count: 1 } as never);
    vi.mocked(prisma.contentSchedule.updateMany).mockResolvedValue({ count: 1 } as never);
  });

  describe('createOrUpdateSchedule', () => {
    it('creates a one-time schedule', async () => {
      const futureDate = new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString();

      vi.mocked(prisma.contentSchedule.upsert).mockResolvedValue({
        id: 'sched-1',
        organizationId: 'org-1',
        contentType: 'PAGE',
        contentId: 'page-1',
        scheduleType: 'ONE_TIME',
        publishAt: new Date(futureDate),
        unpublishAt: null,
        recurringRule: null,
        windowStart: null,
        windowEnd: null,
        timezone: 'UTC',
        status: 'PENDING',
        nextExecutionAt: new Date(futureDate),
        lastExecutedAt: null,
        executionCount: 0,
        createdAt: new Date(),
        updatedAt: new Date(),
      } as never);

      const result = await service.createOrUpdateSchedule(
        'org-1',
        'PAGE',
        'page-1',
        {
          schedule_type: 'one_time',
          publish_at: futureDate,
          timezone: 'UTC',
        }
      );

      expect(result.id).toBe('sched-1');
      expect(result.schedule_type).toBe('one_time');
      expect(result.status).toBe('pending');
      expect(prisma.contentSchedule.upsert).toHaveBeenCalled();
    });

    it('creates an embargo schedule', async () => {
      const releaseDate = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000).toISOString();

      vi.mocked(prisma.contentSchedule.upsert).mockResolvedValue({
        id: 'sched-2',
        organizationId: 'org-1',
        contentType: 'POST',
        contentId: 'post-1',
        scheduleType: 'EMBARGO',
        publishAt: new Date(releaseDate),
        unpublishAt: null,
        recurringRule: null,
        windowStart: null,
        windowEnd: null,
        timezone: 'UTC',
        status: 'PENDING',
        nextExecutionAt: new Date(releaseDate),
        lastExecutedAt: null,
        executionCount: 0,
        createdAt: new Date(),
        updatedAt: new Date(),
      } as never);

      const result = await service.createOrUpdateSchedule(
        'org-1',
        'POST',
        'post-1',
        {
          schedule_type: 'embargo',
          publish_at: releaseDate,
          timezone: 'UTC',
        }
      );

      expect(result.schedule_type).toBe('embargo');
    });

    it('creates a recurring schedule', async () => {
      vi.mocked(prisma.contentSchedule.upsert).mockResolvedValue({
        id: 'sched-3',
        organizationId: 'org-1',
        contentType: 'PAGE',
        contentId: 'page-2',
        scheduleType: 'RECURRING',
        publishAt: null,
        unpublishAt: null,
        recurringRule: {
          frequency: 'weekly',
          daysOfWeek: [1, 2, 3, 4, 5],
          startDate: '2024-01-01',
        },
        windowStart: '09:00',
        windowEnd: '17:00',
        timezone: 'America/New_York',
        status: 'PENDING',
        nextExecutionAt: new Date(),
        lastExecutedAt: null,
        executionCount: 0,
        createdAt: new Date(),
        updatedAt: new Date(),
      } as never);

      const result = await service.createOrUpdateSchedule(
        'org-1',
        'PAGE',
        'page-2',
        {
          schedule_type: 'recurring',
          recurring_rule: {
            frequency: 'weekly',
            days_of_week: [1, 2, 3, 4, 5],
            start_date: '2024-01-01',
          },
          window_start: '09:00',
          window_end: '17:00',
          timezone: 'America/New_York',
        }
      );

      expect(result.schedule_type).toBe('recurring');
      expect(result.window_start).toBe('09:00');
      expect(result.window_end).toBe('17:00');
    });

    it('throws error for one_time without publish_at', async () => {
      await expect(
        service.createOrUpdateSchedule('org-1', 'PAGE', 'page-1', {
          schedule_type: 'one_time',
        })
      ).rejects.toThrow('publish_at is required');
    });

    it('throws error for embargo without publish_at', async () => {
      await expect(
        service.createOrUpdateSchedule('org-1', 'POST', 'post-1', {
          schedule_type: 'embargo',
        })
      ).rejects.toThrow('publish_at is required');
    });

    it('throws error for recurring without recurring_rule', async () => {
      await expect(
        service.createOrUpdateSchedule('org-1', 'PAGE', 'page-1', {
          schedule_type: 'recurring',
        })
      ).rejects.toThrow('recurring_rule is required');
    });
  });

  describe('ownership', () => {
    it('refuses a schedule for content outside the organization', async () => {
      vi.mocked(prisma.page.findFirst).mockResolvedValue(null);

      await expect(
        service.createOrUpdateSchedule('org-2', 'PAGE', 'page-1', {
          schedule_type: 'one_time',
          publish_at: new Date(Date.now() + 60_000).toISOString(),
        })
      ).rejects.toThrow('not found');

      expect(prisma.page.findFirst).toHaveBeenCalledWith(
        expect.objectContaining({ where: { id: 'page-1', organizationId: 'org-2', deletedAt: null } })
      );
      expect(prisma.contentSchedule.upsert).not.toHaveBeenCalled();
    });

    it('rejects an unknown time zone', async () => {
      await expect(
        service.createOrUpdateSchedule('org-1', 'PAGE', 'page-1', {
          schedule_type: 'one_time',
          publish_at: new Date(Date.now() + 60_000).toISOString(),
          timezone: 'Mars/Olympus',
        })
      ).rejects.toThrow('IANA');
      expect(prisma.contentSchedule.upsert).not.toHaveBeenCalled();
    });
  });

  describe('getSchedule', () => {
    it('returns a schedule when found', async () => {
      vi.mocked(prisma.contentSchedule.findUnique).mockResolvedValue({
        id: 'sched-1',
        organizationId: 'org-1',
        contentType: 'PAGE',
        contentId: 'page-1',
        scheduleType: 'ONE_TIME',
        publishAt: new Date('2024-02-01'),
        unpublishAt: null,
        recurringRule: null,
        windowStart: null,
        windowEnd: null,
        timezone: 'UTC',
        status: 'PENDING',
        nextExecutionAt: new Date('2024-02-01'),
        lastExecutedAt: null,
        executionCount: 0,
        createdAt: new Date(),
        updatedAt: new Date(),
      } as never);

      const result = await service.getSchedule('org-1', 'PAGE', 'page-1');

      expect(result).not.toBeNull();
      expect(result!.id).toBe('sched-1');
    });

    it('returns null when schedule not found', async () => {
      vi.mocked(prisma.contentSchedule.findUnique).mockResolvedValue(null);

      const result = await service.getSchedule('org-1', 'PAGE', 'page-1');

      expect(result).toBeNull();
    });
  });

  describe('deleteSchedule', () => {
    it('cancels a schedule', async () => {
      vi.mocked(prisma.contentSchedule.findUnique).mockResolvedValue({
        id: 'sched-1',
        status: 'PENDING',
      } as never);

      vi.mocked(prisma.contentSchedule.update).mockResolvedValue({} as never);

      await service.deleteSchedule('org-1', 'PAGE', 'page-1');

      expect(prisma.contentSchedule.update).toHaveBeenCalledWith({
        where: { id: 'sched-1' },
        data: { status: 'CANCELLED' },
      });
    });

    it('throws error when schedule not found', async () => {
      vi.mocked(prisma.contentSchedule.findUnique).mockResolvedValue(null);

      await expect(
        service.deleteSchedule('org-1', 'PAGE', 'page-1')
      ).rejects.toThrow('not found');
    });
  });

  describe('isContentVisible', () => {
    it('returns true when no schedule exists', async () => {
      vi.mocked(prisma.contentSchedule.findUnique).mockResolvedValue(null);

      const result = await service.isContentVisible('org-1', 'PAGE', 'page-1');

      expect(result).toBe(true);
    });

    it('returns true in preview mode regardless of schedule', async () => {
      vi.mocked(prisma.contentSchedule.findUnique).mockResolvedValue({
        id: 'sched-1',
        scheduleType: 'EMBARGO',
        status: 'PENDING',
      } as never);

      const result = await service.isContentVisible('org-1', 'PAGE', 'page-1', true);

      expect(result).toBe(true);
    });

    it('returns false for pending embargo', async () => {
      vi.mocked(prisma.contentSchedule.findUnique).mockResolvedValue({
        id: 'sched-1',
        scheduleType: 'EMBARGO',
        status: 'PENDING',
      } as never);

      const result = await service.isContentVisible('org-1', 'PAGE', 'page-1');

      expect(result).toBe(false);
    });

    it('returns true for completed embargo', async () => {
      vi.mocked(prisma.contentSchedule.findUnique).mockResolvedValue({
        id: 'sched-1',
        scheduleType: 'EMBARGO',
        status: 'COMPLETED',
      } as never);

      const result = await service.isContentVisible('org-1', 'PAGE', 'page-1');

      expect(result).toBe(true);
    });

    it('returns false for inactive recurring', async () => {
      vi.mocked(prisma.contentSchedule.findUnique).mockResolvedValue({
        id: 'sched-1',
        scheduleType: 'RECURRING',
        status: 'INACTIVE',
      } as never);

      const result = await service.isContentVisible('org-1', 'PAGE', 'page-1');

      expect(result).toBe(false);
    });

    it('returns true for active recurring', async () => {
      vi.mocked(prisma.contentSchedule.findUnique).mockResolvedValue({
        id: 'sched-1',
        scheduleType: 'RECURRING',
        status: 'ACTIVE',
      } as never);

      const result = await service.isContentVisible('org-1', 'PAGE', 'page-1');

      expect(result).toBe(true);
    });

    it('returns false for pending one_time', async () => {
      vi.mocked(prisma.contentSchedule.findUnique).mockResolvedValue({
        id: 'sched-1',
        scheduleType: 'ONE_TIME',
        status: 'PENDING',
      } as never);

      const result = await service.isContentVisible('org-1', 'PAGE', 'page-1');

      expect(result).toBe(false);
    });

    it('returns false for completed one_time with unpublishAt', async () => {
      vi.mocked(prisma.contentSchedule.findUnique).mockResolvedValue({
        id: 'sched-1',
        scheduleType: 'ONE_TIME',
        status: 'COMPLETED',
        unpublishAt: new Date('2024-01-15'),
      } as never);

      const result = await service.isContentVisible('org-1', 'PAGE', 'page-1');

      expect(result).toBe(false);
    });
  });

  describe('processPendingSchedules', () => {
    it('processes one-time schedule and publishes content', async () => {
      const pastDate = new Date(Date.now() - 1000);

      vi.mocked(prisma.contentSchedule.findMany).mockResolvedValue([
        {
          id: 'sched-1',
          organizationId: 'org-1',
          contentType: 'PAGE',
          contentId: 'page-1',
          scheduleType: 'ONE_TIME',
          publishAt: pastDate,
          unpublishAt: null,
          status: 'PENDING',
          executionCount: 0,
        },
      ] as never);


      const record = vi.spyOn(auditWriter, 'recordAuditEvent');
      const result = await service.processPendingSchedules();

      expect(result.processed).toBe(1);
      expect(result.published).toBe(1);
      // Spec 056: scheduled publishing is audited as the system
      expect(record).toHaveBeenCalledWith(
        expect.objectContaining({
          organizationId: 'org-1',
          actorType: 'system',
          actorLabel: 'scheduler',
          action: 'content.page.published',
          resourceType: 'page',
          resourceId: 'page-1',
          metadata: { scheduleId: 'sched-1', scheduleType: 'ONE_TIME' },
        })
      );
      record.mockRestore();
      expect(prisma.page.updateMany).toHaveBeenCalledWith({
        where: { id: 'page-1', organizationId: 'org-1', deletedAt: null },
        data: expect.objectContaining({ status: 'PUBLISHED' }),
      });
      // The schedule only advances from the state this run read
      expect(prisma.contentSchedule.updateMany).toHaveBeenCalledWith({
        where: { id: 'sched-1', status: 'PENDING' },
        data: expect.objectContaining({ status: 'COMPLETED' }),
      });
    });

    it('processes embargo and releases content', async () => {
      const pastDate = new Date(Date.now() - 1000);

      vi.mocked(prisma.contentSchedule.findMany).mockResolvedValue([
        {
          id: 'sched-2',
          organizationId: 'org-1',
          contentType: 'POST',
          contentId: 'post-1',
          scheduleType: 'EMBARGO',
          publishAt: pastDate,
          status: 'PENDING',
          executionCount: 0,
        },
      ] as never);


      const result = await service.processPendingSchedules();

      expect(result.published).toBe(1);
      expect(prisma.post.updateMany).toHaveBeenCalledWith({
        where: { id: 'post-1', organizationId: 'org-1', deletedAt: null },
        data: expect.objectContaining({ status: 'PUBLISHED' }),
      });
    });

    it('processes one-time unpublish', async () => {
      const pastDate = new Date(Date.now() - 1000);

      vi.mocked(prisma.contentSchedule.findMany).mockResolvedValue([
        {
          id: 'sched-3',
          organizationId: 'org-1',
          contentType: 'PAGE',
          contentId: 'page-2',
          scheduleType: 'ONE_TIME',
          publishAt: new Date(Date.now() - 10000),
          unpublishAt: pastDate,
          status: 'ACTIVE',
          executionCount: 1,
        },
      ] as never);


      const result = await service.processPendingSchedules();

      expect(result.unpublished).toBe(1);
      expect(prisma.page.updateMany).toHaveBeenCalledWith({
        where: { id: 'page-2', organizationId: 'org-1', deletedAt: null },
        data: { status: 'DRAFT' },
      });
    });

    const due = (id: string, contentId: string) => ({
      id,
      organizationId: 'org-1',
      contentType: 'PAGE',
      contentId,
      scheduleType: 'ONE_TIME',
      publishAt: new Date(Date.now() - 1000),
      unpublishAt: null,
      status: 'PENDING',
      executionCount: 0,
    });

    it('cancels a schedule whose content is not in its organization and runs the next one', async () => {
      vi.mocked(prisma.contentSchedule.findMany).mockResolvedValue([due('bad', 'gone'), due('good', 'page-1')] as never);
      vi.mocked(prisma.page.updateMany)
        .mockResolvedValueOnce({ count: 0 } as never)
        .mockResolvedValueOnce({ count: 1 } as never);

      const record = vi.spyOn(auditWriter, 'recordAuditEvent');
      const result = await service.processPendingSchedules();

      expect(result).toEqual({ processed: 2, published: 1, unpublished: 0, failed: 1 });
      expect(prisma.contentSchedule.updateMany).toHaveBeenCalledWith({
        where: { id: 'bad' },
        data: { status: 'CANCELLED', nextExecutionAt: null },
      });
      expect(record).toHaveBeenCalledWith(
        expect.objectContaining({
          organizationId: 'org-1',
          action: 'content.schedule.failed',
          outcome: 'failure',
          resourceId: 'gone',
          metadata: expect.objectContaining({ scheduleId: 'bad', reason: 'content_not_found' }),
        })
      );
      record.mockRestore();
    });

    it('keeps a schedule for the next run after an unexpected error, and still runs the others', async () => {
      vi.mocked(prisma.contentSchedule.findMany).mockResolvedValue([due('flaky', 'page-9'), due('good', 'page-1')] as never);
      vi.mocked(prisma.page.updateMany)
        .mockRejectedValueOnce(new Error('connection reset'))
        .mockResolvedValueOnce({ count: 1 } as never);
      const log = vi.spyOn(console, 'error').mockImplementation(() => {});

      const result = await service.processPendingSchedules();

      expect(result).toEqual({ processed: 2, published: 1, unpublished: 0, failed: 1 });
      expect(prisma.contentSchedule.updateMany).not.toHaveBeenCalledWith(
        expect.objectContaining({ data: expect.objectContaining({ status: 'CANCELLED' }) })
      );
      log.mockRestore();
    });

    it('does not count or audit a schedule another worker already advanced', async () => {
      vi.mocked(prisma.contentSchedule.findMany).mockResolvedValue([due('raced', 'page-1')] as never);
      vi.mocked(prisma.contentSchedule.updateMany).mockResolvedValue({ count: 0 } as never);

      const record = vi.spyOn(auditWriter, 'recordAuditEvent');
      const result = await service.processPendingSchedules();

      expect(result).toMatchObject({ processed: 1, published: 0 });
      expect(record).not.toHaveBeenCalled();
      record.mockRestore();
    });

    it('returns zero counts when no schedules need processing', async () => {
      vi.mocked(prisma.contentSchedule.findMany).mockResolvedValue([]);

      const result = await service.processPendingSchedules();

      expect(result.processed).toBe(0);
      expect(result.published).toBe(0);
      expect(result.unpublished).toBe(0);
    });
  });

  describe('listSchedules', () => {
    it('lists schedules with pagination', async () => {
      vi.mocked(prisma.contentSchedule.findMany).mockResolvedValue([
        {
          id: 'sched-1',
          contentType: 'PAGE',
          contentId: 'page-1',
          scheduleType: 'ONE_TIME',
          publishAt: new Date('2024-02-01'),
          unpublishAt: null,
          windowStart: null,
          windowEnd: null,
          status: 'PENDING',
          nextExecutionAt: new Date('2024-02-01'),
        },
      ] as never);

      vi.mocked(prisma.contentSchedule.count).mockResolvedValue(1);

      vi.mocked(prisma.page.findFirst).mockResolvedValue({
        id: 'page-1',
        slug: 'homepage',
        versions: [{ title: 'Homepage' }],
      } as never);

      const { schedules, total } = await service.listSchedules('org-1', {
        page: 1,
        pageSize: 20,
      });

      expect(schedules).toHaveLength(1);
      expect(schedules[0].content_title).toBe('Homepage');
      expect(total).toBe(1);
      // Titles are looked up inside the caller's organization only
      expect(prisma.page.findFirst).toHaveBeenCalledWith(
        expect.objectContaining({ where: { id: 'page-1', organizationId: 'org-1' } })
      );
    });

    it('filters by content type', async () => {
      vi.mocked(prisma.contentSchedule.findMany).mockResolvedValue([]);
      vi.mocked(prisma.contentSchedule.count).mockResolvedValue(0);

      await service.listSchedules('org-1', {
        contentType: 'PAGE',
      });

      expect(prisma.contentSchedule.findMany).toHaveBeenCalledWith(
        expect.objectContaining({
          where: expect.objectContaining({
            contentType: 'PAGE',
          }),
        })
      );
    });

    it('filters by status', async () => {
      vi.mocked(prisma.contentSchedule.findMany).mockResolvedValue([]);
      vi.mocked(prisma.contentSchedule.count).mockResolvedValue(0);

      await service.listSchedules('org-1', {
        status: 'PENDING',
      });

      expect(prisma.contentSchedule.findMany).toHaveBeenCalledWith(
        expect.objectContaining({
          where: expect.objectContaining({
            status: 'PENDING',
          }),
        })
      );
    });
  });
});
