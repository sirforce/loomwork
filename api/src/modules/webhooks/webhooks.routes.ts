import type { FastifyInstance, FastifyRequest, FastifyReply } from 'fastify';
import { z } from 'zod';
import { adminAuth } from '../../shared/middleware/admin-auth.js';
import { ApiError } from '../../shared/errors/api-error.js';
import { WebhooksService } from './webhooks.service.js';
import { VALID_EVENTS, areValidEvents, type WebhookEventString } from './webhooks.types.js';

const webhooksService = new WebhooksService();

// Validation schemas
const createWebhookSchema = z.object({
  name: z.string().min(1).max(255),
  url: z.string().url(),
  events: z.array(z.string()).min(1),
  secret: z.string().min(16).optional(),
  include_answers: z.boolean().optional(),
});

const updateWebhookSchema = z.object({
  name: z.string().min(1).max(255).optional(),
  url: z.string().url().optional(),
  events: z.array(z.string()).min(1).optional(),
  secret: z.string().min(16).optional().nullable(),
  is_active: z.boolean().optional(),
  include_answers: z.boolean().optional(),
});

const testWebhookSchema = z.object({
  event: z.string(),
});

const deliveriesQuerySchema = z.object({
  page: z.coerce.number().int().positive().default(1),
  page_size: z.coerce.number().int().min(1).max(100).default(20),
});

export async function webhooksRoutes(fastify: FastifyInstance): Promise<void> {
  /**
   * POST /v2/admin/webhooks
   * Create a new webhook
   */
  fastify.post('/', {
    preHandler: adminAuth(['OWNER', 'ADMIN']),
    schema: {
      tags: ['Admin Webhooks'],
      summary: 'Create webhook',
      security: [{ bearerAuth: [] }],
      body: {
        type: 'object',
        required: ['name', 'url', 'events'],
        properties: {
          name: { type: 'string' },
          url: { type: 'string', format: 'uri' },
          events: { type: 'array', items: { type: 'string' } },
          secret: { type: 'string', minLength: 16 },
          include_answers: { type: 'boolean', description: 'Form events: include respondents\' answers (personal data). Default false.' },
        },
      },
      response: {
        201: {
          type: 'object',
          properties: {
            data: {
              type: 'object',
              properties: {
                id: { type: 'string' },
                name: { type: 'string' },
                url: { type: 'string' },
                events: { type: 'array', items: { type: 'string' } },
                is_active: { type: 'boolean' },
                include_answers: { type: 'boolean' },
                created_at: { type: 'string' },
              },
            },
          },
        },
      },
    },
  }, async (request: FastifyRequest, reply: FastifyReply) => {
    const validation = createWebhookSchema.safeParse(request.body);
    if (!validation.success) {
      throw ApiError.badRequest('Invalid request body', {
        errors: validation.error.flatten().fieldErrors,
      });
    }

    const { name, url, events, secret, include_answers } = validation.data;

    // Validate events
    if (!areValidEvents(events)) {
      throw ApiError.badRequest('Invalid events', {
        valid_events: VALID_EVENTS,
      });
    }

    const organizationId = request.user!.organizationId;
    const webhook = await webhooksService.create(organizationId, {
      name,
      url,
      events: events as WebhookEventString[],
      secret,
      include_answers,
    });

    reply.status(201);
    return { data: webhook };
  });

  /**
   * GET /v2/admin/webhooks
   * List all webhooks
   */
  fastify.get('/', {
    preHandler: adminAuth(['OWNER', 'ADMIN']),
    schema: {
      tags: ['Admin Webhooks'],
      summary: 'List webhooks',
      security: [{ bearerAuth: [] }],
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
                  name: { type: 'string' },
                  url: { type: 'string' },
                  events: { type: 'array', items: { type: 'string' } },
                  is_active: { type: 'boolean' },
                  include_answers: { type: 'boolean' },
                  last_delivery_at: { type: 'string', nullable: true },
                  created_at: { type: 'string' },
                },
              },
            },
          },
        },
      },
    },
  }, async (request: FastifyRequest, _reply: FastifyReply) => {
    const organizationId = request.user!.organizationId;
    const webhooks = await webhooksService.list(organizationId);
    return { data: webhooks };
  });

  /**
   * GET /v2/admin/webhooks/:id
   * Get a single webhook
   */
  fastify.get<{ Params: { id: string } }>('/:id', {
    preHandler: adminAuth(['OWNER', 'ADMIN']),
    schema: {
      tags: ['Admin Webhooks'],
      summary: 'Get webhook',
      security: [{ bearerAuth: [] }],
      params: {
        type: 'object',
        required: ['id'],
        properties: {
          id: { type: 'string' },
        },
      },
    },
  }, async (request, _reply) => {
    const { id } = request.params;
    const organizationId = request.user!.organizationId;
    const webhook = await webhooksService.get(organizationId, id);
    return { data: webhook };
  });

  /**
   * PATCH /v2/admin/webhooks/:id
   * Update a webhook
   */
  fastify.patch<{ Params: { id: string } }>('/:id', {
    preHandler: adminAuth(['OWNER', 'ADMIN']),
    schema: {
      tags: ['Admin Webhooks'],
      summary: 'Update webhook',
      security: [{ bearerAuth: [] }],
      params: {
        type: 'object',
        required: ['id'],
        properties: {
          id: { type: 'string' },
        },
      },
      body: {
        type: 'object',
        properties: {
          name: { type: 'string' },
          url: { type: 'string', format: 'uri' },
          events: { type: 'array', items: { type: 'string' } },
          secret: { type: 'string', minLength: 16, nullable: true },
          is_active: { type: 'boolean' },
          include_answers: { type: 'boolean', description: 'Form events: include respondents\' answers (personal data). Default false.' },
        },
      },
    },
  }, async (request, _reply) => {
    const validation = updateWebhookSchema.safeParse(request.body);
    if (!validation.success) {
      throw ApiError.badRequest('Invalid request body', {
        errors: validation.error.flatten().fieldErrors,
      });
    }

    const { id } = request.params;
    const { name, url, events, secret, is_active, include_answers } = validation.data;

    // Validate events if provided
    if (events && !areValidEvents(events)) {
      throw ApiError.badRequest('Invalid events', {
        valid_events: VALID_EVENTS,
      });
    }

    const organizationId = request.user!.organizationId;
    const webhook = await webhooksService.update(organizationId, id, {
      name,
      url,
      events: events as WebhookEventString[] | undefined,
      secret: secret === null ? undefined : secret,
      is_active,
      include_answers,
    });

    return { data: webhook };
  });

  /**
   * DELETE /v2/admin/webhooks/:id
   * Delete a webhook
   */
  fastify.delete<{ Params: { id: string } }>('/:id', {
    preHandler: adminAuth(['OWNER', 'ADMIN']),
    schema: {
      tags: ['Admin Webhooks'],
      summary: 'Delete webhook',
      security: [{ bearerAuth: [] }],
      params: {
        type: 'object',
        required: ['id'],
        properties: {
          id: { type: 'string' },
        },
      },
      response: {
        204: {
          type: 'null',
        },
      },
    },
  }, async (request, reply) => {
    const { id } = request.params;
    const organizationId = request.user!.organizationId;
    await webhooksService.delete(organizationId, id);
    reply.status(204).send();
  });

  /**
   * GET /v2/admin/webhooks/:id/deliveries
   * Get delivery history for a webhook
   */
  fastify.get<{ Params: { id: string } }>('/:id/deliveries', {
    preHandler: adminAuth(['OWNER', 'ADMIN']),
    schema: {
      tags: ['Admin Webhooks'],
      summary: 'Get webhook delivery history',
      security: [{ bearerAuth: [] }],
      params: {
        type: 'object',
        required: ['id'],
        properties: {
          id: { type: 'string' },
        },
      },
      querystring: {
        type: 'object',
        properties: {
          page: { type: 'integer', default: 1 },
          page_size: { type: 'integer', default: 20, maximum: 100 },
        },
      },
    },
  }, async (request, _reply) => {
    const validation = deliveriesQuerySchema.safeParse(request.query);
    if (!validation.success) {
      throw ApiError.badRequest('Invalid query parameters');
    }

    const { id } = request.params;
    const { page, page_size } = validation.data;
    const organizationId = request.user!.organizationId;

    return webhooksService.getDeliveries(organizationId, id, page, page_size);
  });

  /**
   * POST /v2/admin/webhooks/:id/test
   * Send a test webhook
   */
  fastify.post<{ Params: { id: string } }>('/:id/test', {
    preHandler: adminAuth(['OWNER', 'ADMIN']),
    schema: {
      tags: ['Admin Webhooks'],
      summary: 'Send test webhook',
      security: [{ bearerAuth: [] }],
      params: {
        type: 'object',
        required: ['id'],
        properties: {
          id: { type: 'string' },
        },
      },
      body: {
        type: 'object',
        required: ['event'],
        properties: {
          event: { type: 'string' },
        },
      },
    },
  }, async (request, _reply) => {
    const validation = testWebhookSchema.safeParse(request.body);
    if (!validation.success) {
      throw ApiError.badRequest('Invalid request body');
    }

    const { event } = validation.data;
    if (!areValidEvents([event])) {
      throw ApiError.badRequest('Invalid event', {
        valid_events: VALID_EVENTS,
      });
    }

    const { id } = request.params;
    const organizationId = request.user!.organizationId;

    return webhooksService.test(organizationId, id, event as WebhookEventString);
  });
}
