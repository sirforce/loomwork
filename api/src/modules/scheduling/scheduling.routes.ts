import type { FastifyInstance, FastifyRequest } from 'fastify';
import { z } from 'zod';
import { apiAuth } from '../../shared/middleware/api-auth.js';
import { ApiError } from '../../shared/errors/api-error.js';
import { actorWith } from '../../shared/actor/route.js';
import { requestActor } from '../../shared/actor/index.js';
import '../../shared/audit/request-augment.js';
import { schedulingService } from './scheduling.service.js';
import { toContentType } from './scheduling.types.js';
import { ContentType, ScheduleStatus } from '@prisma/client';

/** A moment: an ISO date and time that says where it is, with `Z` or an offset (`2027-01-05T09:00:00+01:00`) */
const moment = z.string().max(40).datetime({ offset: true });
const timeOfDay = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/);
const day = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);

// Validation schemas
const createScheduleSchema = z
  .object({
    schedule_type: z.enum(['one_time', 'recurring', 'embargo']),
    publish_at: moment.optional(),
    unpublish_at: moment.optional(),
    recurring_rule: z
      .object({
        frequency: z.enum(['daily', 'weekly', 'monthly', 'yearly']),
        days_of_week: z.array(z.number().int().min(0).max(6)).max(7).optional(),
        days_of_month: z.array(z.number().int().min(1).max(31)).max(31).optional(),
        months: z.array(z.number().int().min(1).max(12)).max(12).optional(),
        start_date: day,
        end_date: day.nullable().optional(),
        exclude_dates: z.array(day).max(366).optional(),
      })
      .strict()
      .optional(),
    window_start: timeOfDay.optional(),
    window_end: timeOfDay.optional(),
    timezone: z.string().min(1).max(64).optional(),
  })
  .strict();

const listSchedulesQuerySchema = z.object({
  content_type: z.enum(['page', 'post', 'collection_item']).optional(),
  status: z.enum(['upcoming', 'pending', 'active', 'inactive', 'completed', 'cancelled', 'failed']).optional(),
  from: moment.optional(),
  to: moment.optional(),
  page: z.coerce.number().int().min(1).max(100_000).default(1),
  page_size: z.coerce.number().int().min(1).max(100).default(20),
});

const validContentTypes = ['page', 'post', 'collection_item'] as const;
const MAX_ID = 64;

function validateContentType(type: string): ContentType {
  if (!validContentTypes.includes(type as (typeof validContentTypes)[number])) {
    throw ApiError.badRequest(
      `Invalid content type: ${type}. Must be one of: ${validContentTypes.join(', ')}`
    );
  }
  return toContentType(type);
}

/** The item's id as it can be: anything longer is not looked up */
function validateContentId(id: string): string {
  if (typeof id !== 'string' || id.length === 0 || id.length > MAX_ID) throw ApiError.badRequest('Invalid content id');
  return id;
}

type ItemParams = { Params: { contentType: string; contentId: string } };
const itemParams = {
  type: 'object',
  required: ['contentType', 'contentId'],
  properties: {
    contentType: { type: 'string', enum: ['page', 'post', 'collection_item'] },
    contentId: { type: 'string', description: 'The item\'s id (find it with `GET /v2/admin/content-items/`)' },
  },
} as const;

const failure = { type: 'object', nullable: true, description: 'Why its run could not be done, when `status` is `failed`. Names of fields and hooks and what a hook said, never content. `kept_failing`: it was tried for about half an hour and could not be done. `arrived_late`: it came with a backup after its time, and was not run.', properties: { reason: { type: 'string', enum: ['content_not_found', 'content_invalid', 'hook_refused', 'review_open', 'kept_failing', 'arrived_late'] }, message: { type: 'string' }, at: { type: 'string' }, step: { type: 'string', enum: ['publish', 'unpublish'], description: 'What could not be done' }, published_locales: { type: 'array', items: { type: 'string' }, description: 'Languages that had gone on the site before the run stopped' } } } as const;
const createdBy = { type: 'object', nullable: true, description: 'Who made or last replaced it: a person by their address, an API key by its prefix. Null for schedules made before this was kept.', properties: { type: { type: 'string' }, name: { type: 'string' } } } as const;
const scheduleProperties = {
  id: { type: 'string' },
  schedule_type: { type: 'string', enum: ['one_time', 'recurring', 'embargo'] },
  publish_at: { type: 'string', nullable: true, description: 'UTC' },
  unpublish_at: { type: 'string', nullable: true, description: 'UTC' },
  recurring_rule: { type: 'object', nullable: true, additionalProperties: true },
  window_start: { type: 'string', nullable: true },
  window_end: { type: 'string', nullable: true },
  timezone: { type: 'string', description: 'The zone its maker thought in. For one-time schedules a label: the times are moments.' },
  status: { type: 'string', enum: ['pending', 'active', 'inactive', 'completed', 'cancelled', 'failed'], description: '`pending`: to come. `active`: published, with an unpublish time to come. `completed`: done. `cancelled`: by a person, or because the item went to the trash. `failed`: its run could not be done (see `failure`).' },
  next_execution_at: { type: 'string', nullable: true },
  last_executed_at: { type: 'string', nullable: true },
  execution_count: { type: 'integer' },
  created_by: createdBy,
  created_at: { type: 'string' },
  failure,
} as const;

const RUN = 'When its time comes the worker publishes the item as **Publish** in the editor would at that moment: the newest saved version of every language goes on the site, after the same checks (the content fits its type, the publish hooks agree), as a new version, with the webhook event. Who may read the item does not change. The worker (`pnpm --filter api worker`, or the `worker` service) must be running; it looks every minute.';

/**
 * Scheduling (specs 014 and 083). Every route needs a write key: a schedule names content that is not public.
 * Through the Admin UI the signed-in person's role decides: Viewers read, Editors make and cancel.
 */
export async function schedulingRoutes(fastify: FastifyInstance): Promise<void> {
  /**
   * POST /v2/content/:contentType/:contentId/schedule/
   * Create or replace the schedule of an item
   */
  fastify.post<ItemParams>('/:contentType/:contentId/schedule/', {
    preHandler: apiAuth('WRITE'),
    schema: {
      tags: ['Scheduling'],
      summary: 'Schedule an item, or replace its schedule',
      description:
        `Editor role. An item has one schedule; this makes it or takes the place of the one there is (\`replaced\` in the answer says which). ${RUN}\n\n` +
        '`one_time`: publish at `publish_at`, and take down at `unpublish_at` when given. With `unpublish_at` alone, for an item that is on the site, it only takes the item down (its `status` is `active` from the start). 409 `SCHEDULE_RUNNING` while a run has the schedule there is. Times are moments with `Z` or an offset; `timezone` (an IANA name, default `UTC`) is kept as the zone the maker thought in. Refused with 400: a `publish_at` more than a minute in the past or more than ten years ahead, an `unpublish_at` that is not after it, a `timezone` that is not an IANA zone, a field that is not known. Refused with 409 `REVIEW_OPEN` while the item is in review.\n\n' +
        '`embargo` runs exactly as `one_time` without an unpublish time: it hides nothing by itself (an item that is on the site stays there until then). `recurring` publishes and unpublishes in repeating windows; its windows are compared in server time, and it is not offered in the Admin UI.',
      security: [{ bearerAuth: [] }],
      params: itemParams,
      body: {
        type: 'object',
        required: ['schedule_type'],
        properties: {
          schedule_type: { type: 'string', enum: ['one_time', 'recurring', 'embargo'] },
          publish_at: { type: 'string', description: 'A moment with `Z` or an offset, for example `2027-01-05T09:00:00+01:00`' },
          unpublish_at: { type: 'string', description: 'A moment after `publish_at`' },
          recurring_rule: {
            type: 'object',
            properties: {
              frequency: { type: 'string', enum: ['daily', 'weekly', 'monthly', 'yearly'] },
              days_of_week: { type: 'array', items: { type: 'integer' } },
              days_of_month: { type: 'array', items: { type: 'integer' } },
              months: { type: 'array', items: { type: 'integer' } },
              start_date: { type: 'string' },
              end_date: { type: 'string', nullable: true },
              exclude_dates: { type: 'array', items: { type: 'string' } },
            },
          },
          window_start: { type: 'string', description: '`HH:MM`' },
          window_end: { type: 'string', description: '`HH:MM`' },
          timezone: { type: 'string', maxLength: 64, description: 'An IANA zone such as `Europe/London`, or `UTC`' },
        },
      },
      response: { 202: { type: 'object', properties: { data: { type: 'object', properties: { ...scheduleProperties, replaced: { type: 'boolean', description: 'A schedule was waiting, and this took its place' } } } } } },
    },
  }, async (request, reply) => {
    // Spec 083: a person the Admin UI signed for must be an Editor here; a bare write key is an Admin
    actorWith(request, 'EDITOR', 'scheduling content');
    const contentType = validateContentType(request.params.contentType);
    const contentId = validateContentId(request.params.contentId);
    const validation = createScheduleSchema.safeParse(request.body);
    if (!validation.success) {
      throw ApiError.badRequest('Invalid request body', {
        errors: validation.error.flatten().fieldErrors,
      });
    }
    const organizationId = request.organization!.id;

    const schedule = await schedulingService.createOrUpdateSchedule(organizationId, contentType, contentId, validation.data, requestActor(request));
    // When, in which zone, and whether it took the place of another: never what the item says
    request.auditContext = {
      ...request.auditContext,
      metadata: { schedule_type: schedule.schedule_type, publish_at: schedule.publish_at, unpublish_at: schedule.unpublish_at, timezone: schedule.timezone, replaced: schedule.replaced === true },
    };

    reply.status(202);
    return { data: schedule };
  });

  /**
   * GET /v2/content/:contentType/:contentId/schedule/
   * The schedule of an item
   */
  fastify.get<ItemParams>('/:contentType/:contentId/schedule/', {
    preHandler: apiAuth('WRITE'),
    schema: {
      tags: ['Scheduling'],
      summary: 'The schedule of an item',
      description: 'Its schedule in whatever state it is: to come, done, cancelled or failed (with the reason). 404 when the item never had one, or is not in this environment.',
      security: [{ bearerAuth: [] }],
      params: itemParams,
      response: { 200: { type: 'object', properties: { data: { type: 'object', properties: scheduleProperties } } } },
    },
  }, async (request) => {
    const contentType = validateContentType(request.params.contentType);
    const contentId = validateContentId(request.params.contentId);
    const organizationId = request.organization!.id;

    const schedule = await schedulingService.getSchedule(organizationId, contentType, contentId);
    if (!schedule) {
      throw ApiError.notFound('Schedule');
    }
    return { data: schedule };
  });

  /**
   * DELETE /v2/content/:contentType/:contentId/schedule/
   * Cancel the schedule of an item
   */
  fastify.delete<ItemParams>('/:contentType/:contentId/schedule/', {
    preHandler: apiAuth('WRITE'),
    schema: {
      tags: ['Scheduling'],
      summary: 'Cancel the schedule of an item',
      description: 'Editor role. Cancels a schedule that still has something to do; the item itself does not change (one that was published by the schedule and waits to be taken down stays on the site). A schedule that could not run (`failed`) is dismissed instead: it becomes `cancelled` and stops counting among the failed. 409 `NOT_SCHEDULED` when it has already run or was cancelled; 409 `SCHEDULE_RUNNING` while a run has it (try again in a minute); 404 when the item never had one.',
      security: [{ bearerAuth: [] }],
      params: itemParams,
      response: { 202: { type: 'object', properties: { status: { type: 'string' }, message: { type: 'string' } } } },
    },
  }, async (request, reply) => {
    actorWith(request, 'EDITOR', 'cancelling a schedule');
    const contentType = validateContentType(request.params.contentType);
    const contentId = validateContentId(request.params.contentId);
    const organizationId = request.organization!.id;

    const done = await schedulingService.deleteSchedule(organizationId, contentType, contentId);
    if (done === 'dismissed') request.auditContext = { ...request.auditContext, metadata: { dismissed: true } };

    reply.status(202);
    return {
      status: 'accepted',
      message: done === 'dismissed' ? 'Dismissed' : 'Schedule cancelled',
    };
  });
}

/**
 * Standalone routes for listing schedules
 */
export async function schedulesListRoutes(fastify: FastifyInstance): Promise<void> {
  /**
   * GET /v2/schedules/
   * The schedules of the environment
   */
  fastify.get('/', {
    preHandler: apiAuth('WRITE'),
    schema: {
      tags: ['Scheduling'],
      summary: 'The schedules of the environment',
      description: 'Soonest first; schedules with nothing to come (done, failed) after those. Cancelled ones only with `status=cancelled`. Each says the item\'s title, where it is (`content`: its slug and page type, or its collection and number; null when it is in the trash) and whether it is on the site, never its text.',
      security: [{ bearerAuth: [] }],
      querystring: {
        type: 'object',
        properties: {
          content_type: { type: 'string', enum: ['page', 'post', 'collection_item'] },
          status: { type: 'string', enum: ['upcoming', 'pending', 'active', 'inactive', 'completed', 'cancelled', 'failed'], description: '`upcoming`: everything that still has something to do (`pending`, `active`, `inactive`)' },
          from: { type: 'string', description: 'Next action at or after this moment' },
          to: { type: 'string', description: 'Next action at or before this moment' },
          page: { type: 'integer', default: 1, minimum: 1 },
          page_size: { type: 'integer', default: 20, minimum: 1, maximum: 100 },
        },
      },
      response: {
        200: {
          type: 'object',
          properties: {
            data: {
              type: 'array',
              items: {
                type: 'object',
                properties: {
                  id: { type: 'string' },
                  content_type: { type: 'string' },
                  content_id: { type: 'string' },
                  content_title: { type: 'string' },
                  content: { type: 'object', nullable: true, properties: { status: { type: 'string', enum: ['draft', 'published'] }, slug: { type: 'string' }, page_type: { type: 'string' }, collection: { type: 'string' }, item: { type: 'integer' } } },
                  schedule_type: { type: 'string' },
                  publish_at: { type: 'string', nullable: true },
                  unpublish_at: { type: 'string', nullable: true },
                  window_start: { type: 'string', nullable: true },
                  window_end: { type: 'string', nullable: true },
                  timezone: { type: 'string' },
                  status: { type: 'string' },
                  next_execution_at: { type: 'string', nullable: true },
                  last_executed_at: { type: 'string', nullable: true },
                  updated_at: { type: 'string' },
                  created_by: createdBy,
                  created_at: { type: 'string' },
                  failure,
                },
              },
            },
            meta: { type: 'object', properties: { count: { type: 'integer' }, current_page: { type: 'integer' }, total_pages: { type: 'integer' } } },
          },
        },
      },
    },
  }, async (request: FastifyRequest) => {
    const validation = listSchedulesQuerySchema.safeParse(request.query);
    if (!validation.success) {
      throw ApiError.badRequest('Invalid query parameters', {
        errors: validation.error.flatten().fieldErrors,
      });
    }

    const organizationId = request.organization!.id;
    const { content_type, status, from, to, page, page_size } = validation.data;

    const { schedules, total } = await schedulingService.listSchedules(organizationId, {
      contentType: content_type ? toContentType(content_type) : undefined,
      status: status && status !== 'upcoming' ? (status.toUpperCase() as ScheduleStatus) : undefined,
      upcoming: status === 'upcoming',
      from: from ? new Date(from) : undefined,
      to: to ? new Date(to) : undefined,
      page,
      pageSize: page_size,
    });

    return {
      data: schedules,
      meta: {
        count: total,
        current_page: page,
        total_pages: Math.ceil(total / page_size),
      },
    };
  });
}
