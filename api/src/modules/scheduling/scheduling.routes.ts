import type { FastifyInstance, FastifyRequest, FastifyReply } from 'fastify';
import { z } from 'zod';
import { apiAuth } from '../../shared/middleware/api-auth.js';
import { ApiError } from '../../shared/errors/api-error.js';
import { schedulingService } from './scheduling.service.js';
import { toContentType } from './scheduling.types.js';
import { ContentType, ScheduleStatus } from '@prisma/client';

// Validation schemas
const createScheduleSchema = z.object({
  schedule_type: z.enum(['one_time', 'recurring', 'embargo']),
  publish_at: z.string().datetime().optional(),
  unpublish_at: z.string().datetime().optional(),
  recurring_rule: z
    .object({
      frequency: z.enum(['daily', 'weekly', 'monthly', 'yearly']),
      days_of_week: z.array(z.number().min(0).max(6)).optional(),
      days_of_month: z.array(z.number().min(1).max(31)).optional(),
      months: z.array(z.number().min(1).max(12)).optional(),
      start_date: z.string(),
      end_date: z.string().nullable().optional(),
      exclude_dates: z.array(z.string()).optional(),
    })
    .optional(),
  window_start: z
    .string()
    .regex(/^\d{2}:\d{2}$/)
    .optional(),
  window_end: z
    .string()
    .regex(/^\d{2}:\d{2}$/)
    .optional(),
  timezone: z.string().optional(),
});

const listSchedulesQuerySchema = z.object({
  content_type: z.enum(['page', 'post', 'collection_item']).optional(),
  status: z.enum(['pending', 'active', 'inactive', 'completed', 'cancelled']).optional(),
  from: z.string().datetime().optional(),
  to: z.string().datetime().optional(),
  page: z.coerce.number().int().positive().default(1),
  page_size: z.coerce.number().int().min(1).max(100).default(20),
});

const validContentTypes = ['page', 'post', 'collection_item'] as const;

function validateContentType(type: string): ContentType {
  if (!validContentTypes.includes(type as (typeof validContentTypes)[number])) {
    throw ApiError.badRequest(
      `Invalid content type: ${type}. Must be one of: ${validContentTypes.join(', ')}`
    );
  }
  return toContentType(type);
}

export async function schedulingRoutes(fastify: FastifyInstance): Promise<void> {
  /**
   * POST /v2/content/:contentType/:contentId/schedule/
   * Create or update a schedule for content
   */
  fastify.post<{ Params: { contentType: string; contentId: string } }>('/:contentType/:contentId/schedule/', {
    preHandler: apiAuth('WRITE'),
    schema: {
      tags: ['Scheduling'],
      summary: 'Create or update content schedule',
      security: [{ bearerAuth: [] }],
      params: {
        type: 'object',
        required: ['contentType', 'contentId'],
        properties: {
          contentType: { type: 'string', enum: ['page', 'post', 'collection_item'] },
          contentId: { type: 'string' },
        },
      },
      body: {
        type: 'object',
        required: ['schedule_type'],
        properties: {
          schedule_type: { type: 'string', enum: ['one_time', 'recurring', 'embargo'] },
          publish_at: { type: 'string', format: 'date-time' },
          unpublish_at: { type: 'string', format: 'date-time' },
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
          window_start: { type: 'string', pattern: '^\\d{2}:\\d{2}$' },
          window_end: { type: 'string', pattern: '^\\d{2}:\\d{2}$' },
          timezone: { type: 'string' },
        },
      },
      response: {
        202: {
          type: 'object',
          properties: {
            data: {
              type: 'object',
              properties: {
                id: { type: 'string' },
                schedule_type: { type: 'string' },
                publish_at: { type: 'string', nullable: true },
                unpublish_at: { type: 'string', nullable: true },
                timezone: { type: 'string' },
                status: { type: 'string' },
                next_execution_at: { type: 'string', nullable: true },
              },
            },
          },
        },
      },
    },
  }, async (
    request,
    reply
  ) => {
    const validation = createScheduleSchema.safeParse(request.body);
    if (!validation.success) {
      throw ApiError.badRequest('Invalid request body', {
        errors: validation.error.flatten().fieldErrors,
      });
    }

    const contentType = validateContentType(request.params.contentType);
    const { contentId } = request.params;
    const organizationId = request.organization!.id;

    const schedule = await schedulingService.createOrUpdateSchedule(
      organizationId,
      contentType,
      contentId,
      validation.data
    );

    reply.status(202);
    return { data: schedule };
  });

  /**
   * GET /v2/content/:contentType/:contentId/schedule/
   * Get schedule for content
   */
  fastify.get<{ Params: { contentType: string; contentId: string } }>('/:contentType/:contentId/schedule/', {
    preHandler: apiAuth('WRITE'),
    schema: {
      tags: ['Scheduling'],
      summary: 'Get content schedule',
      description: 'Needs a write key: schedules describe unpublished content.',
      security: [{ bearerAuth: [] }],
      params: {
        type: 'object',
        required: ['contentType', 'contentId'],
        properties: {
          contentType: { type: 'string', enum: ['page', 'post', 'collection_item'] },
          contentId: { type: 'string' },
        },
      },
    },
  }, async (
    request,
    _reply
  ) => {
    const contentType = validateContentType(request.params.contentType);
    const { contentId } = request.params;
    const organizationId = request.organization!.id;

    const schedule = await schedulingService.getSchedule(
      organizationId,
      contentType,
      contentId
    );

    if (!schedule) {
      throw ApiError.notFound('Schedule');
    }

    return { data: schedule };
  });

  /**
   * DELETE /v2/content/:contentType/:contentId/schedule/
   * Delete (cancel) schedule for content
   */
  fastify.delete<{ Params: { contentType: string; contentId: string } }>('/:contentType/:contentId/schedule/', {
    preHandler: apiAuth('WRITE'),
    schema: {
      tags: ['Scheduling'],
      summary: 'Delete content schedule',
      security: [{ bearerAuth: [] }],
      params: {
        type: 'object',
        required: ['contentType', 'contentId'],
        properties: {
          contentType: { type: 'string', enum: ['page', 'post', 'collection_item'] },
          contentId: { type: 'string' },
        },
      },
      response: {
        202: {
          type: 'object',
          properties: {
            status: { type: 'string' },
            message: { type: 'string' },
          },
        },
      },
    },
  }, async (
    request,
    reply
  ) => {
    const contentType = validateContentType(request.params.contentType);
    const { contentId } = request.params;
    const organizationId = request.organization!.id;

    await schedulingService.deleteSchedule(organizationId, contentType, contentId);

    reply.status(202);
    return {
      status: 'accepted',
      message: 'Schedule cancelled',
    };
  });
}

export async function schedulesListRoutes(fastify: FastifyInstance): Promise<void> {
  /**
   * GET /v2/schedules/
   * List all scheduled content
   */
  fastify.get('/', {
    preHandler: apiAuth('WRITE'),
    schema: {
      tags: ['Scheduling'],
      summary: 'List scheduled content',
      description: 'Needs a write key: the list includes titles of unpublished content.',
      security: [{ bearerAuth: [] }],
      querystring: {
        type: 'object',
        properties: {
          content_type: { type: 'string', enum: ['page', 'post', 'collection_item'] },
          status: { type: 'string', enum: ['pending', 'active', 'inactive', 'completed', 'cancelled'] },
          from: { type: 'string', format: 'date-time' },
          to: { type: 'string', format: 'date-time' },
          page: { type: 'integer', default: 1 },
          page_size: { type: 'integer', default: 20, maximum: 100 },
        },
      },
    },
  }, async (request: FastifyRequest, _reply: FastifyReply) => {
    const validation = listSchedulesQuerySchema.safeParse(request.query);
    if (!validation.success) {
      throw ApiError.badRequest('Invalid query parameters', {
        errors: validation.error.flatten().fieldErrors,
      });
    }

    const { content_type, status, from, to, page, page_size } = validation.data;
    const organizationId = request.organization!.id;

    const statusMap: Record<string, ScheduleStatus> = {
      pending: 'PENDING',
      active: 'ACTIVE',
      inactive: 'INACTIVE',
      completed: 'COMPLETED',
      cancelled: 'CANCELLED',
    };

    const { schedules, total } = await schedulingService.listSchedules(organizationId, {
      contentType: content_type ? toContentType(content_type) : undefined,
      status: status ? statusMap[status] : undefined,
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
