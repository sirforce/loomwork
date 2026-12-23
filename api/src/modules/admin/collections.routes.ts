import { recordModel } from '../content-model/history-store.js';
import { assertSignedRole } from '../../shared/actor/route.js';
import { LIMITS, lockModel } from '../content-model/library-store.js';
import { historyRoutes } from '../content-model/history.routes.js';
import { modelPresenceRoutes } from '../presence/presence.routes.js';
import { updateType } from '../content-model/change-type.js';
import { changesMeta, renamesSchema, typeChangeRoutes } from '../content-model/change-type.routes.js';
import type { Schema } from '../content-model/groups.js';
import { countableBy } from '../visitor-access/access.js';
import type { FastifyInstance, FastifyRequest, FastifyReply } from 'fastify';
import type { Prisma } from '@prisma/client';
import { z } from 'zod';
import { prisma } from '../../shared/database/client.js';
import { adminAuth } from '../../shared/middleware/admin-auth.js';
import { ApiError } from '../../shared/errors/api-error.js';
import { assertReferencesExist, collectionSchemaDefinition, problemsByPath } from '../content-model/schema.js';
import { changedTemplateProblems, fieldKeysOf } from '../seo/seo.schemas.js';

const createCollectionSchema = z.object({
  name: z.string().min(1).max(255),
  key: z.string().min(1).max(255).regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/),
  schema: collectionSchemaDefinition,
});

const updateCollectionSchema = z.object({
  name: z.string().min(1).max(255).optional(),
  schema: collectionSchemaDefinition.optional(),
  renames: renamesSchema.optional(),
  base_version: z.number().int().min(0).max(1_000_000).optional(),
});

/** For `version` */
const NEWEST = { versions: { select: { number: true }, orderBy: { number: 'desc' }, take: 1 } } as const;

interface CollectionWithCount {
  id: string;
  name: string;
  key: string;
  schema: unknown;
  createdAt: Date;
  updatedAt: Date;
  _count?: { items: number };
  versions?: Array<{ number: number }>;
}

function formatCollection(collection: CollectionWithCount) {
  return {
    id: collection.id,
    name: collection.name,
    key: collection.key,
    schema: collection.schema,
    item_count: collection._count?.items ?? 0,
    version: collection.versions?.[0]?.number ?? 1,
    created_at: collection.createdAt.toISOString(),
    updated_at: collection.updatedAt.toISOString(),
  };
}

/** One of them, as every route answers it */
const TYPE_DOC = {
  id: { type: 'string', description: 'Use this in the paths below, not the key' },
  name: { type: 'string' },
  key: { type: 'string', description: 'Lowercase letters and digits with hyphens. It cannot be changed later' },
  schema: { type: 'object', additionalProperties: true },
  item_count: { type: 'integer', description: 'How many items it has, trash left out' },
  version: { type: 'integer', description: 'The number of its newest version: send it as `base_version` when changing it' },
  created_at: { type: 'string', format: 'date-time' },
  updated_at: { type: 'string', format: 'date-time' },
} as const;

export async function adminCollectionsRoutes(fastify: FastifyInstance): Promise<void> {
  typeChangeRoutes(fastify, 'collection');
  historyRoutes(fastify, 'collection');
  modelPresenceRoutes(fastify, 'collection');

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
                properties: TYPE_DOC,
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
        ...NEWEST,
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
              properties: TYPE_DOC,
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
        ...NEWEST,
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
              properties: TYPE_DOC,
            },
          },
        },
      },
    },
  }, async (request: FastifyRequest, reply: FastifyReply) => {
    assertSignedRole(request, 'ADMIN', 'creating a collection');
    const organizationId = request.user.organizationId;
    const validation = createCollectionSchema.safeParse(request.body);

    if (!validation.success) {
      throw ApiError.badRequest('Invalid request body', {
        errors: problemsByPath(validation.error),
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

    await assertReferencesExist(organizationId, { kind: 'collection', name: key }, schema);

    // Spec 072: a template this save sets or changes names only variables that exist, and only fields of the type
    const templateErrors = schema ? changedTemplateProblems((schema as { seo?: object }).seo, null, { fields: fieldKeysOf((schema as { fields?: unknown }).fields), oldTitleNames: true }) : {};
    if (Object.keys(templateErrors).length) {
      throw ApiError.validationError(Object.fromEntries(Object.entries(templateErrors).map(([k, v]) => [`schema.seo.${k}`, v])));
    }

    const collection = await prisma.$transaction(async (tx) => {
      await lockModel(tx, organizationId);
      const created = await tx.collection.create({ data: { name, key, schema: schema as Prisma.InputJsonValue, organizationId } });
      await recordModel(tx, organizationId);
      return created;
    }, LIMITS);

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
      description: 'Send only what changes. With `schema`, the content follows: see `renames`, and ask `/preview/` first. Refused with 409 `STALE_MODEL` when `base_version` is not the newest version, and with 409 `RETIRED_FIELDS_INSIDE` when a list that has retired fields inside it would be removed. Answered with or without the trailing slash. Admin role.',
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
          schema: { type: 'object', description: 'Replaces the whole schema: fields and seo. An unknown property is refused (400) with its path, and so is a reference to a collection or page type that does not exist (422)' },
          base_version: { type: 'integer', description: 'The `version` this change was made to. When there is a newer one, nothing is saved (409 `STALE_MODEL`)' },
          renames: { type: 'object', additionalProperties: { type: 'string' }, description: 'With `schema`: fields whose key changes, by their path in the type as it is (`price`, `days.place`, `components.hero.headline`) and their new key. Their values move with them in every version. Without this, a field with a new key is a field removed and another added' },
        },
      },
      response: {
        200: {
          type: 'object',
          properties: {
            changes: { type: 'object', additionalProperties: true, description: 'With `schema`: what changed in the content: `renamed`, `retired`, `converted`, `added`, and how many items and versions' },
            data: {
              type: 'object',
              properties: TYPE_DOC,
            },
          },
        },
      },
    },
  }, async (request: FastifyRequest<{ Params: { id: string } }>, _reply: FastifyReply) => {
    assertSignedRole(request, 'ADMIN', 'changing a collection');
    const organizationId = request.user.organizationId;
    const { id } = request.params;

    const validation = updateCollectionSchema.safeParse(request.body);
    if (!validation.success) {
      throw ApiError.badRequest('Invalid request body', {
        errors: problemsByPath(validation.error),
      });
    }

    const { name, schema, renames, base_version } = validation.data;

    if (!(await prisma.collection.findFirst({ where: { id, organizationId }, select: { id: true } }))) throw ApiError.notFound('Collection');
    // Spec 079: the content changes with it, all of it or nothing
    const changes = await updateType('collection', organizationId, id, { name, schema: schema as Schema | undefined, renames, base_version });
    if (changes) request.auditContext = { ...request.auditContext, metadata: changesMeta(changes) };
    const collection = await prisma.collection.findUniqueOrThrow({ where: { id }, include: { ...NEWEST, _count: { select: { items: true } } } });

    return {
      data: formatCollection(collection),
      ...(changes && { changes }),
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
      description: 'Refused (400) while it still has items, trash included: delete those first. Its versions and retired fields go with it. Admin role.',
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
    assertSignedRole(request, 'ADMIN', 'deleting a collection');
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
