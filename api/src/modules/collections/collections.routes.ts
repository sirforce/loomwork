import { savedVersion } from '../versions/stale.js';
import type { FastifyInstance, FastifyRequest, FastifyReply } from 'fastify';
import { z } from 'zod';
import { createItemSchema, updateItemSchema } from './collections.schemas.js';
import { apiAuth } from '../../shared/middleware/api-auth.js';
import { ApiError } from '../../shared/errors/api-error.js';
import { CollectionsService } from './collections.service.js';
import { emitContentEvent, currentStatus } from '../webhooks/content-events.js';
import { parseFieldFilters, parseCollectionKeys } from './collections.types.js';

const collectionsService = new CollectionsService();

// Query schemas
const listQuerySchema = z.object({
  page: z.coerce.number().int().positive().default(1),
  page_size: z.coerce.number().int().min(1).max(100).default(10),
  locale: z.string().default('en'),
  levels: z.coerce.number().int().min(1).max(5).default(2),
  preview: z.coerce.number().optional().transform((val) => val === 1),
  keys: z.string().optional(),
  order: z.string().optional(),
  /** ?seo=0 omits meta.seo and meta.seo_fields (spec 039) */
  seo: z.string().optional().transform((v) => v !== '0' && v !== 'false'),
});

// Body schemas


export async function collectionsRoutes(fastify: FastifyInstance): Promise<void> {
  /**
   * GET /v2/content/
   * List items from multiple collections (using keys param)
   */
  fastify.get('/', {
    preHandler: apiAuth('READ'),
    schema: {
      tags: ['Collections'],
      summary: 'List collection items from multiple collections',
      security: [{ apiKeyQuery: [] }, { bearerAuth: [] }],
      querystring: {
        type: 'object',
        required: ['keys'],
        properties: {
          keys: { type: 'string', description: 'Comma-separated collection keys' },
          page: { type: 'integer', default: 1 },
          page_size: { type: 'integer', default: 10, maximum: 100 },
          locale: { type: 'string', default: 'en' },
          levels: { type: 'integer', default: 2, minimum: 1, maximum: 5 },
          preview: { type: 'integer', enum: [0, 1] },
          order: { type: 'string' },
          seo: { type: 'string', enum: ['0', '1', 'true', 'false'] },
        },
      },
    },
  }, async (request: FastifyRequest, _reply: FastifyReply) => {
    const validation = listQuerySchema.safeParse(request.query);
    if (!validation.success) {
      throw ApiError.badRequest('Invalid query parameters', {
        errors: validation.error.flatten().fieldErrors,
      });
    }

    const { page, page_size, locale, levels, preview, keys, order, seo } = validation.data;
    const organizationId = request.organization!.id;

    const collectionKeys = parseCollectionKeys(keys);
    if (collectionKeys.length === 0) {
      throw ApiError.badRequest('At least one collection key is required');
    }

    const fieldFilters = parseFieldFilters(request.query as Record<string, unknown>);

    return collectionsService.list(organizationId, collectionKeys, {
      page,
      pageSize: page_size,
      locale,
      preview: preview ?? false,
      levels,
      fieldFilters: Object.keys(fieldFilters).length > 0 ? fieldFilters : undefined,
      order,
      seo,
    });
  });

  /**
   * GET /v2/content/:collectionKey/
   * List items from a single collection
   */
  fastify.get<{ Params: { collectionKey: string } }>('/:collectionKey/', {
    preHandler: apiAuth('READ'),
    schema: {
      tags: ['Collections'],
      summary: 'List collection items',
      security: [{ apiKeyQuery: [] }, { bearerAuth: [] }],
      params: {
        type: 'object',
        required: ['collectionKey'],
        properties: {
          collectionKey: { type: 'string' },
        },
      },
      querystring: {
        type: 'object',
        properties: {
          page: { type: 'integer', default: 1 },
          page_size: { type: 'integer', default: 10, maximum: 100 },
          locale: { type: 'string', default: 'en' },
          levels: { type: 'integer', default: 2, minimum: 1, maximum: 5 },
          preview: { type: 'integer', enum: [0, 1] },
          order: { type: 'string' },
          seo: { type: 'string', enum: ['0', '1', 'true', 'false'] },
        },
      },
    },
  }, async (request, _reply) => {
    const validation = listQuerySchema.safeParse(request.query);
    if (!validation.success) {
      throw ApiError.badRequest('Invalid query parameters', {
        errors: validation.error.flatten().fieldErrors,
      });
    }

    const { page, page_size, locale, levels, preview, order, seo } = validation.data;
    const { collectionKey } = request.params;
    const organizationId = request.organization!.id;

    const fieldFilters = parseFieldFilters(request.query as Record<string, unknown>);

    return collectionsService.list(organizationId, [collectionKey], {
      page,
      pageSize: page_size,
      locale,
      preview: preview ?? false,
      levels,
      fieldFilters: Object.keys(fieldFilters).length > 0 ? fieldFilters : undefined,
      order,
      seo,
    });
  });

  /**
   * POST /v2/content/
   * Create a new collection item
   */
  fastify.post('/', {
    preHandler: apiAuth('WRITE'),
    schema: {
      tags: ['Collections'],
      summary: 'Create collection item',
      description: 'Creates the item before the response returns. Status is 202 Accepted for historical reasons; there is no job_id and nothing is queued.',
      security: [{ bearerAuth: [] }],
      body: {
        type: 'object',
        required: ['key', 'fields'],
        properties: {
          key: { type: 'string', minLength: 1, maxLength: 255 },
          status: { type: 'string', enum: ['draft', 'published'], default: 'draft' },
          fields: { type: 'object' },
          locale: { type: 'string', default: 'en' },
          access: { type: 'object', description: 'Who among the site\'s visitors may read it (spec 073). In force as soon as it is saved, for every locale. Left out: unchanged (public on create)', properties: { mode: { type: 'string', enum: ['public', 'restricted'] }, tags: { type: 'array', items: { type: 'string' }, maxItems: 20, description: 'A visitor needs any one. Lower-case letters, digits, - and _' } }, required: ['mode'] },
        },
      },
      response: {
        202: {
          type: 'object',
          properties: {
            status: { type: 'string' },
            message: { type: 'string' },
            version: { type: 'integer', description: 'After an update: the newest version of the locale written. Send it as `base_version` with the next save (spec 076).' },
          },
        },
      },
    },
  }, async (request: FastifyRequest, reply: FastifyReply) => {
    const validation = createItemSchema.safeParse(request.body);
    if (!validation.success) {
      throw ApiError.badRequest('Invalid request body', {
        errors: validation.error.flatten().fieldErrors,
      });
    }

    const organizationId = request.organization!.id;

    await collectionsService.create(organizationId, validation.data);
    await emitContentEvent(organizationId, 'collection_item', { action: 'created', status: validation.data.status }, {
      collection: validation.data.key,
      locale: validation.data.locale,
    }, request.log);

    reply.status(202);
    return {
      status: 'accepted',
      message: 'Collection item created; the change is applied before this response returns',
    };
  });

  /**
   * PUT /v2/content/:collectionKey/:itemId/
   * Full update (replaces entire item)
   */
  fastify.put<{ Params: { collectionKey: string; itemId: string } }>('/:collectionKey/:itemId/', {
    preHandler: apiAuth('WRITE'),
    schema: {
      tags: ['Collections'],
      summary: 'Update collection item (full replace)',
      security: [{ bearerAuth: [] }],
      params: {
        type: 'object',
        required: ['collectionKey', 'itemId'],
        properties: {
          collectionKey: { type: 'string' },
          itemId: { type: 'integer' },
        },
      },
      body: {
        type: 'object',
        properties: {
          status: { type: 'string', enum: ['draft', 'published'] },
          fields: { type: 'object' },
          locale: { type: 'string', default: 'en' },
          access: { type: 'object', description: 'Who among the site\'s visitors may read it (spec 073). In force as soon as it is saved, for every locale. Left out: unchanged (public on create)', properties: { mode: { type: 'string', enum: ['public', 'restricted'] }, tags: { type: 'array', items: { type: 'string' }, maxItems: 20, description: 'A visitor needs any one. Lower-case letters, digits, - and _' } }, required: ['mode'] },
        },
      },
      response: {
        202: {
          type: 'object',
          properties: {
            status: { type: 'string' },
            message: { type: 'string' },
            version: { type: 'integer', description: 'After an update: the newest version of the locale written. Send it as `base_version` with the next save (spec 076).' },
          },
        },
      },
    },
  }, async (
    request,
    reply
  ) => {
    const validation = updateItemSchema.safeParse(request.body);
    if (!validation.success) {
      throw ApiError.badRequest('Invalid request body', {
        errors: validation.error.flatten().fieldErrors,
      });
    }

    const { collectionKey, itemId } = request.params;
    const organizationId = request.organization!.id;

    const previousStatus = await currentStatus(organizationId, 'collection_item', { collectionKey, numericId: parseInt(itemId, 10) });
    await collectionsService.update(
      organizationId,
      collectionKey,
      parseInt(itemId, 10),
      validation.data,
      'PUT'
    );
    await emitContentEvent(organizationId, 'collection_item', { action: 'updated', status: validation.data.status, previousStatus }, {
      collection: collectionKey,
      id: parseInt(itemId, 10),
    }, request.log);

    reply.status(202);
    return {
      ...(await savedVersion(organizationId, 'collection_item', { collection: collectionKey, item: parseInt(itemId, 10) }, validation.data.locale)),
      status: 'accepted',
      message: 'Collection item updated; the change is applied before this response returns',
    };
  });

  /**
   * PATCH /v2/content/:collectionKey/:itemId/
   * Partial update (only specified fields)
   */
  fastify.patch<{ Params: { collectionKey: string; itemId: string } }>('/:collectionKey/:itemId/', {
    preHandler: apiAuth('WRITE'),
    schema: {
      tags: ['Collections'],
      summary: 'Update collection item (partial)',
      security: [{ bearerAuth: [] }],
      params: {
        type: 'object',
        required: ['collectionKey', 'itemId'],
        properties: {
          collectionKey: { type: 'string' },
          itemId: { type: 'integer' },
        },
      },
      body: {
        type: 'object',
        properties: {
          status: { type: 'string', enum: ['draft', 'published'] },
          fields: { type: 'object' },
          locale: { type: 'string', default: 'en' },
          access: { type: 'object', description: 'Who among the site\'s visitors may read it (spec 073). In force as soon as it is saved, for every locale. Left out: unchanged (public on create)', properties: { mode: { type: 'string', enum: ['public', 'restricted'] }, tags: { type: 'array', items: { type: 'string' }, maxItems: 20, description: 'A visitor needs any one. Lower-case letters, digits, - and _' } }, required: ['mode'] },
        },
      },
      response: {
        202: {
          type: 'object',
          properties: {
            status: { type: 'string' },
            message: { type: 'string' },
            version: { type: 'integer', description: 'After an update: the newest version of the locale written. Send it as `base_version` with the next save (spec 076).' },
          },
        },
      },
    },
  }, async (
    request,
    reply
  ) => {
    const validation = updateItemSchema.safeParse(request.body);
    if (!validation.success) {
      throw ApiError.badRequest('Invalid request body', {
        errors: validation.error.flatten().fieldErrors,
      });
    }

    const { collectionKey, itemId } = request.params;
    const organizationId = request.organization!.id;

    const previousStatus = await currentStatus(organizationId, 'collection_item', { collectionKey, numericId: parseInt(itemId, 10) });
    await collectionsService.update(
      organizationId,
      collectionKey,
      parseInt(itemId, 10),
      validation.data,
      'PATCH'
    );
    await emitContentEvent(organizationId, 'collection_item', { action: 'updated', status: validation.data.status, previousStatus }, {
      collection: collectionKey,
      id: parseInt(itemId, 10),
    }, request.log);

    reply.status(202);
    return {
      ...(await savedVersion(organizationId, 'collection_item', { collection: collectionKey, item: parseInt(itemId, 10) }, validation.data.locale)),
      status: 'accepted',
      message: 'Collection item updated; the change is applied before this response returns',
    };
  });

  /**
   * DELETE /v2/content/:collectionKey/:itemId/
   * Soft delete collection item
   */
  fastify.delete<{ Params: { collectionKey: string; itemId: string } }>('/:collectionKey/:itemId/', {
    preHandler: apiAuth('WRITE'),
    schema: {
      tags: ['Collections'],
      summary: 'Delete collection item',
      security: [{ bearerAuth: [] }],
      params: {
        type: 'object',
        required: ['collectionKey', 'itemId'],
        properties: {
          collectionKey: { type: 'string' },
          itemId: { type: 'integer' },
        },
      },
    },
  }, async (
    request,
    reply
  ) => {
    const { collectionKey, itemId } = request.params;
    const organizationId = request.organization!.id;

    await collectionsService.delete(organizationId, collectionKey, parseInt(itemId, 10));
    await emitContentEvent(organizationId, 'collection_item', { action: 'deleted' }, { collection: collectionKey, id: parseInt(itemId, 10) }, request.log);

    reply.status(204).send();
  });
}
