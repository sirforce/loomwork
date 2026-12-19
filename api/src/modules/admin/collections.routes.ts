import { countableBy } from '../visitor-access/access.js';
import type { FastifyInstance, FastifyRequest, FastifyReply } from 'fastify';
import type { Prisma } from '@prisma/client';
import { z } from 'zod';
import { prisma } from '../../shared/database/client.js';
import { adminAuth } from '../../shared/middleware/admin-auth.js';
import { ApiError } from '../../shared/errors/api-error.js';
import { changedTemplateProblems, fieldKeysOf, typeSeoConfigSchema } from '../seo/seo.schemas.js';

// Collections don't support component or component_picker fields. Repeaters (with nested fields, such as a product's
// variants, spec 057) are allowed. Extra field properties (e.g. `format: "money"`, `name`) are kept.
const collectionFieldBase = z
  .object({
    key: z.string().min(1).max(100).regex(/^[a-z][a-z0-9_]*$/),
    type: z.enum([
      'short_text',
      'long_text',
      'wysiwyg',
      'number',
      'date',
      'dropdown',
      'boolean',
      'media',
      'reference',
      'repeater',
    ]),
    required: z.boolean().optional().default(false),
    default: z.unknown().optional(),
    multiple: z.boolean().optional().default(false),
    reference_type: z.enum(['page', 'collection']).optional(),
    collection_key: z.string().optional(),
    page_type: z.string().optional(),
    options: z.array(z.string()).optional(),
    min: z.number().optional(),
    max: z.number().optional(),
    format: z.string().max(50).optional(),
  })
  .passthrough();

type CollectionField = z.infer<typeof collectionFieldBase> & { fields?: CollectionField[] };

const collectionFieldSchema: z.ZodType<CollectionField> = collectionFieldBase.extend({
  fields: z.lazy(() => z.array(collectionFieldSchema)).optional(),
}) as unknown as z.ZodType<CollectionField>;

export const collectionSchemaDefinition = z.object({
  fields: z.array(collectionFieldSchema),
  /** SEO defaults for this type (spec 039) */
  seo: typeSeoConfigSchema.optional(),
});

const createCollectionSchema = z.object({
  name: z.string().min(1).max(255),
  key: z.string().min(1).max(255).regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/),
  schema: collectionSchemaDefinition,
});

const updateCollectionSchema = z.object({
  name: z.string().min(1).max(255).optional(),
  schema: collectionSchemaDefinition.optional(),
});

interface CollectionWithCount {
  id: string;
  name: string;
  key: string;
  schema: unknown;
  createdAt: Date;
  updatedAt: Date;
  _count?: { items: number };
}

function formatCollection(collection: CollectionWithCount) {
  return {
    id: collection.id,
    name: collection.name,
    key: collection.key,
    schema: collection.schema,
    item_count: collection._count?.items ?? 0,
    created_at: collection.createdAt.toISOString(),
    updated_at: collection.updatedAt.toISOString(),
  };
}

export async function adminCollectionsRoutes(fastify: FastifyInstance): Promise<void> {
  /**
   * GET /v2/admin/collections
   * List all collections
   */
  fastify.get('/', {
    preHandler: adminAuth(undefined, { allowReadKey: true }),
    schema: {
      tags: ['Admin Collections'],
      summary: 'List all collections',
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
                  key: { type: 'string' },
                  schema: { type: 'object', additionalProperties: true },
                  item_count: { type: 'integer' },
                  created_at: { type: 'string', format: 'date-time' },
                },
              },
            },
          },
        },
      },
    },
  }, async (request: FastifyRequest, _reply: FastifyReply) => {
    const organizationId = request.user.organizationId;

    const collections = await prisma.collection.findMany({
      where: { organizationId },
      include: {
        // Spec 073: a read key is told how many it could list
        _count: {
          select: { items: countableBy(request.tokenType) },
        },
      },
      orderBy: { name: 'asc' },
    });

    return {
      data: collections.map(formatCollection),
    };
  });

  /**
   * GET /v2/admin/collections/:id
   * Get a single collection
   */
  fastify.get<{ Params: { id: string } }>('/:id', {
    preHandler: adminAuth(undefined, { allowReadKey: true }),
    schema: {
      tags: ['Admin Collections'],
      summary: 'Get collection by ID',
      security: [{ bearerAuth: [] }],
      params: {
        type: 'object',
        required: ['id'],
        properties: {
          id: { type: 'string' },
        },
      },
      response: {
        200: {
          type: 'object',
          properties: {
            data: {
              type: 'object',
              properties: {
                id: { type: 'string' },
                name: { type: 'string' },
                key: { type: 'string' },
                schema: { type: 'object', additionalProperties: true },
                item_count: { type: 'integer' },
                created_at: { type: 'string', format: 'date-time' },
              },
            },
          },
        },
      },
    },
  }, async (request: FastifyRequest<{ Params: { id: string } }>, _reply: FastifyReply) => {
    const organizationId = request.user.organizationId;
    const { id } = request.params;

    const collection = await prisma.collection.findFirst({
      where: { id, organizationId },
      include: {
        // Spec 073: a read key is told how many it could list
        _count: {
          select: { items: countableBy(request.tokenType) },
        },
      },
    });

    if (!collection) {
      throw ApiError.notFound('Collection');
    }

    return {
      data: formatCollection(collection),
    };
  });

  /**
   * POST /v2/admin/collections
   * Create a new collection
   */
  fastify.post('/', {
    preHandler: adminAuth(['OWNER', 'ADMIN']),
    schema: {
      tags: ['Admin Collections'],
      summary: 'Create a new collection',
      security: [{ bearerAuth: [] }],
      body: {
        type: 'object',
        required: ['name', 'key', 'schema'],
        properties: {
          name: { type: 'string', minLength: 1, maxLength: 255 },
          key: { type: 'string', minLength: 1, maxLength: 255 },
          schema: {
            type: 'object',
            properties: {
              fields: { type: 'array' },
            },
          },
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
                key: { type: 'string' },
                schema: { type: 'object', additionalProperties: true },
                created_at: { type: 'string', format: 'date-time' },
              },
            },
          },
        },
      },
    },
  }, async (request: FastifyRequest, reply: FastifyReply) => {
    const organizationId = request.user.organizationId;
    const validation = createCollectionSchema.safeParse(request.body);

    if (!validation.success) {
      throw ApiError.badRequest('Invalid request body', {
        errors: validation.error.flatten().fieldErrors,
      });
    }

    const { name, key, schema } = validation.data;

    // Check if key already exists
    const existing = await prisma.collection.findFirst({
      where: { key, organizationId },
    });

    if (existing) {
      throw ApiError.alreadyExists('Collection', 'key', key);
    }

    // Spec 072: a template this save sets or changes names only variables that exist, and only fields of the type
    const templateErrors = schema ? changedTemplateProblems((schema as { seo?: object }).seo, null, { fields: fieldKeysOf((schema as { fields?: unknown }).fields), oldTitleNames: true }) : {};
    if (Object.keys(templateErrors).length) {
      throw ApiError.validationError(Object.fromEntries(Object.entries(templateErrors).map(([k, v]) => [`schema.seo.${k}`, v])));
    }

    const collection = await prisma.collection.create({
      data: {
        name,
        key,
        schema: schema as Prisma.InputJsonValue,
        organizationId,
      },
    });

    reply.status(201);
    return {
      data: formatCollection({ ...collection, _count: { items: 0 } }),
    };
  });

  /**
   * PATCH /v2/admin/collections/:id
   * Update a collection
   */
  fastify.patch<{ Params: { id: string } }>('/:id', {
    preHandler: adminAuth(['OWNER', 'ADMIN']),
    schema: {
      tags: ['Admin Collections'],
      summary: 'Update collection',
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
          name: { type: 'string', minLength: 1, maxLength: 255 },
          schema: { type: 'object' },
        },
      },
      response: {
        200: {
          type: 'object',
          properties: {
            data: {
              type: 'object',
              properties: {
                id: { type: 'string' },
                name: { type: 'string' },
                key: { type: 'string' },
                schema: { type: 'object', additionalProperties: true },
                item_count: { type: 'integer' },
              },
            },
          },
        },
      },
    },
  }, async (request: FastifyRequest<{ Params: { id: string } }>, _reply: FastifyReply) => {
    const organizationId = request.user.organizationId;
    const { id } = request.params;

    const validation = updateCollectionSchema.safeParse(request.body);
    if (!validation.success) {
      throw ApiError.badRequest('Invalid request body', {
        errors: validation.error.flatten().fieldErrors,
      });
    }

    const { name, schema } = validation.data;

    // Find existing collection
    const existing = await prisma.collection.findFirst({
      where: { id, organizationId },
    });

    if (!existing) {
      throw ApiError.notFound('Collection');
    }

    // Spec 072: a template this save sets or changes names only variables that exist, and only fields of the type
    const templateErrors = schema ? changedTemplateProblems((schema as { seo?: object }).seo, ((existing.schema as { seo?: object } | null)?.seo ?? null), { fields: fieldKeysOf((schema as { fields?: unknown }).fields), oldTitleNames: true }) : {};
    if (Object.keys(templateErrors).length) {
      throw ApiError.validationError(Object.fromEntries(Object.entries(templateErrors).map(([k, v]) => [`schema.seo.${k}`, v])));
    }

    const updateData: Record<string, unknown> = {};
    if (name !== undefined) updateData.name = name;
    if (schema !== undefined) updateData.schema = schema;

    const collection = await prisma.collection.update({
      where: { id },
      data: updateData,
      include: {
        _count: {
          select: { items: true },
        },
      },
    });

    return {
      data: formatCollection(collection),
    };
  });

  /**
   * DELETE /v2/admin/collections/:id
   * Delete a collection
   */
  fastify.delete<{ Params: { id: string } }>('/:id', {
    preHandler: adminAuth(['OWNER', 'ADMIN']),
    schema: {
      tags: ['Admin Collections'],
      summary: 'Delete collection',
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
  }, async (request: FastifyRequest<{ Params: { id: string } }>, reply: FastifyReply) => {
    const organizationId = request.user.organizationId;
    const { id } = request.params;

    // Find existing collection with item count
    const existing = await prisma.collection.findFirst({
      where: { id, organizationId },
      include: {
        _count: {
          select: { items: true },
        },
      },
    });

    if (!existing) {
      throw ApiError.notFound('Collection');
    }

    // Cannot delete if items exist
    if (existing._count.items > 0) {
      throw ApiError.badRequest(
        `Cannot delete collection with existing items. Please delete ${existing._count.items} item(s) first.`
      );
    }

    await prisma.collection.delete({
      where: { id },
    });

    reply.status(204);
    return null;
  });
}
