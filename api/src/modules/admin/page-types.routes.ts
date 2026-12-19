import { countableBy } from '../visitor-access/access.js';
import type { FastifyInstance, FastifyRequest, FastifyReply } from 'fastify';
import type { Prisma } from '@prisma/client';
import { z } from 'zod';
import { prisma } from '../../shared/database/client.js';
import { adminAuth } from '../../shared/middleware/admin-auth.js';
import { ApiError } from '../../shared/errors/api-error.js';
import { changedTemplateProblems, fieldKeysOf, typeSeoConfigSchema } from '../seo/seo.schemas.js';

const fieldDefinitionSchema = z.object({
  key: z.string().min(1).max(100).regex(/^[a-z][a-z0-9_]*$/),
  /** What editors see above the field. Left out: the key, made readable. */
  name: z.string().trim().max(200).optional(),
  description: z.string().max(1000).optional(),
  placeholder: z.string().max(200).optional(),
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
    'component',
    'component_picker',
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
});

const schemaDefinitionSchema = z.object({
  fields: z.array(fieldDefinitionSchema),
  /** SEO defaults for this type (spec 039) */
  seo: typeSeoConfigSchema.optional(),
});

const createPageTypeSchema = z.object({
  name: z.string().min(1).max(255),
  slug: z.string().min(1).max(255).regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/),
  schema: schemaDefinitionSchema,
});

const updatePageTypeSchema = z.object({
  name: z.string().min(1).max(255).optional(),
  schema: schemaDefinitionSchema.optional(),
});

interface PageTypeWithCount {
  id: string;
  name: string;
  slug: string;
  schema: unknown;
  createdAt: Date;
  updatedAt: Date;
  _count?: { pages: number };
}

function formatPageType(pageType: PageTypeWithCount) {
  return {
    id: pageType.id,
    name: pageType.name,
    slug: pageType.slug,
    schema: pageType.schema,
    page_count: pageType._count?.pages ?? 0,
    created_at: pageType.createdAt.toISOString(),
    updated_at: pageType.updatedAt.toISOString(),
  };
}

export async function pageTypesRoutes(fastify: FastifyInstance): Promise<void> {
  /**
   * GET /v2/admin/page-types
   * List all page types
   */
  fastify.get('/', {
    preHandler: adminAuth(undefined, { allowReadKey: true }),
    schema: {
      tags: ['Admin Page Types'],
      summary: 'List all page types',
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
                  slug: { type: 'string' },
                  schema: { type: 'object', additionalProperties: true },
                  page_count: { type: 'integer' },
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

    const pageTypes = await prisma.pageType.findMany({
      where: { organizationId },
      include: {
        // Spec 073: a read key is told how many it could list
        _count: {
          select: { pages: countableBy(request.tokenType) },
        },
      },
      orderBy: { name: 'asc' },
    });

    return {
      data: pageTypes.map(formatPageType),
    };
  });

  /**
   * GET /v2/admin/page-types/:id
   * Get a single page type
   */
  fastify.get<{ Params: { id: string } }>('/:id', {
    preHandler: adminAuth(undefined, { allowReadKey: true }),
    schema: {
      tags: ['Admin Page Types'],
      summary: 'Get page type by ID',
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
                slug: { type: 'string' },
                schema: { type: 'object', additionalProperties: true },
                page_count: { type: 'integer' },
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

    const pageType = await prisma.pageType.findFirst({
      where: { id, organizationId },
      include: {
        // Spec 073: a read key is told how many it could list
        _count: {
          select: { pages: countableBy(request.tokenType) },
        },
      },
    });

    if (!pageType) {
      throw ApiError.notFound('Page type');
    }

    return {
      data: formatPageType(pageType),
    };
  });

  /**
   * POST /v2/admin/page-types
   * Create a new page type
   */
  fastify.post('/', {
    preHandler: adminAuth(['OWNER', 'ADMIN']),
    schema: {
      tags: ['Admin Page Types'],
      summary: 'Create a new page type',
      security: [{ bearerAuth: [] }],
      body: {
        type: 'object',
        required: ['name', 'slug', 'schema'],
        properties: {
          name: { type: 'string', minLength: 1, maxLength: 255 },
          slug: { type: 'string', minLength: 1, maxLength: 255 },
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
                slug: { type: 'string' },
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
    const validation = createPageTypeSchema.safeParse(request.body);

    if (!validation.success) {
      throw ApiError.badRequest('Invalid request body', {
        errors: validation.error.flatten().fieldErrors,
      });
    }

    const { name, slug, schema } = validation.data;

    // Check if slug already exists
    const existing = await prisma.pageType.findFirst({
      where: { slug, organizationId },
    });

    if (existing) {
      throw ApiError.alreadyExists('Page type', 'slug', slug);
    }

    // Spec 072: a template this save sets or changes names only variables that exist, and only fields of the type
    const templateErrors = schema ? changedTemplateProblems((schema as { seo?: object }).seo, null, { fields: fieldKeysOf((schema as { fields?: unknown }).fields), oldTitleNames: true }) : {};
    if (Object.keys(templateErrors).length) {
      throw ApiError.validationError(Object.fromEntries(Object.entries(templateErrors).map(([k, v]) => [`schema.seo.${k}`, v])));
    }

    const pageType = await prisma.pageType.create({
      data: {
        name,
        slug,
        schema: schema as Prisma.InputJsonValue,
        organizationId,
      },
    });

    reply.status(201);
    return {
      data: formatPageType({ ...pageType, _count: { pages: 0 } }),
    };
  });

  /**
   * PATCH /v2/admin/page-types/:id
   * Update a page type
   */
  fastify.patch<{ Params: { id: string } }>('/:id', {
    preHandler: adminAuth(['OWNER', 'ADMIN']),
    schema: {
      tags: ['Admin Page Types'],
      summary: 'Update page type',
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
                slug: { type: 'string' },
                schema: { type: 'object', additionalProperties: true },
                page_count: { type: 'integer' },
              },
            },
          },
        },
      },
    },
  }, async (request: FastifyRequest<{ Params: { id: string } }>, _reply: FastifyReply) => {
    const organizationId = request.user.organizationId;
    const { id } = request.params;

    const validation = updatePageTypeSchema.safeParse(request.body);
    if (!validation.success) {
      throw ApiError.badRequest('Invalid request body', {
        errors: validation.error.flatten().fieldErrors,
      });
    }

    const { name, schema } = validation.data;

    // Find existing page type
    const existing = await prisma.pageType.findFirst({
      where: { id, organizationId },
      include: {
        _count: {
          select: { pages: true },
        },
      },
    });

    if (!existing) {
      throw ApiError.notFound('Page type');
    }

    // Spec 072: a template this save sets or changes names only variables that exist, and only fields of the type
    const templateErrors = schema ? changedTemplateProblems((schema as { seo?: object }).seo, ((existing.schema as { seo?: object } | null)?.seo ?? null), { fields: fieldKeysOf((schema as { fields?: unknown }).fields), oldTitleNames: true }) : {};
    if (Object.keys(templateErrors).length) {
      throw ApiError.validationError(Object.fromEntries(Object.entries(templateErrors).map(([k, v]) => [`schema.seo.${k}`, v])));
    }

    const updateData: Record<string, unknown> = {};
    if (name !== undefined) updateData.name = name;
    if (schema !== undefined) updateData.schema = schema;

    const pageType = await prisma.pageType.update({
      where: { id },
      data: updateData,
      include: {
        _count: {
          select: { pages: true },
        },
      },
    });

    return {
      data: formatPageType(pageType),
    };
  });

  /**
   * DELETE /v2/admin/page-types/:id
   * Delete a page type
   */
  fastify.delete<{ Params: { id: string } }>('/:id', {
    preHandler: adminAuth(['OWNER', 'ADMIN']),
    schema: {
      tags: ['Admin Page Types'],
      summary: 'Delete page type',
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

    // Find existing page type with page count
    const existing = await prisma.pageType.findFirst({
      where: { id, organizationId },
      include: {
        _count: {
          select: { pages: true },
        },
      },
    });

    if (!existing) {
      throw ApiError.notFound('Page type');
    }

    // Cannot delete if pages exist
    if (existing._count.pages > 0) {
      throw ApiError.badRequest(
        `Cannot delete page type with existing pages. Please delete or move ${existing._count.pages} page(s) first.`
      );
    }

    await prisma.pageType.delete({
      where: { id },
    });

    reply.status(204);
    return null;
  });
}
