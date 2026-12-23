import { assertSignedRole } from '../../shared/actor/route.js';
import { historyRoutes } from '../content-model/history.routes.js';
import { createPageType, updateType } from '../content-model/change-type.js';
import { separateRoute } from '../content-model/components.routes.js';
import { changesMeta, renamesSchema, typeChangeRoutes } from '../content-model/change-type.routes.js';
import type { Schema } from '../content-model/groups.js';
import { countableBy } from '../visitor-access/access.js';
import { modelPresenceRoutes } from '../presence/presence.routes.js';
import type { FastifyInstance, FastifyRequest, FastifyReply } from 'fastify';
import { z } from 'zod';
import { prisma } from '../../shared/database/client.js';
import { adminAuth } from '../../shared/middleware/admin-auth.js';
import { ApiError } from '../../shared/errors/api-error.js';
import { componentVersionsSchema, pageTypeSchemaDefinition, problemsByPath } from '../content-model/schema.js';
import { componentVersions } from '../content-model/history-store.js';
import { componentsOf } from '../content-model/library.js';
import { changedTemplateProblems, fieldKeysOf } from '../seo/seo.schemas.js';

const createPageTypeSchema = z.object({
  name: z.string().min(1).max(255),
  slug: z.string().min(1).max(255).regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/),
  schema: pageTypeSchemaDefinition,
});

const updatePageTypeSchema = z.object({
  name: z.string().min(1).max(255).optional(),
  schema: pageTypeSchemaDefinition.optional(),
  renames: renamesSchema.optional(),
  base_version: z.number().int().min(0).max(1_000_000).optional(),
  component_versions: componentVersionsSchema.optional(),
});

/** For `version` */
const NEWEST = { versions: { select: { number: true }, orderBy: { number: 'desc' }, take: 1 } } as const;

interface PageTypeWithCount {
  id: string;
  name: string;
  slug: string;
  schema: unknown;
  createdAt: Date;
  updatedAt: Date;
  _count?: { pages: number };
  versions?: Array<{ number: number }>;
}

function formatPageType(pageType: PageTypeWithCount) {
  return {
    id: pageType.id,
    name: pageType.name,
    slug: pageType.slug,
    schema: pageType.schema,
    page_count: pageType._count?.pages ?? 0,
    version: pageType.versions?.[0]?.number ?? 1,
    created_at: pageType.createdAt.toISOString(),
    updated_at: pageType.updatedAt.toISOString(),
  };
}

/** One of them, as every route answers it */
const TYPE_DOC = {
  id: { type: 'string', description: 'Use this in the paths below, not the slug' },
  name: { type: 'string' },
  slug: { type: 'string', description: 'Lowercase letters and digits with hyphens. It cannot be changed later' },
  schema: { type: 'object', additionalProperties: true },
  page_count: { type: 'integer', description: 'How many pages it has, trash left out' },
  version: { type: 'integer', description: 'The number of its newest version: send it as `base_version` when changing it' },
  created_at: { type: 'string', format: 'date-time' },
  updated_at: { type: 'string', format: 'date-time' },
  component_versions: { type: 'object', additionalProperties: { type: 'integer' }, description: 'The newest version of each library component in `schema.components`. Send it back with a change that edits one of those copies, so that an old copy is never taken for a change' },
} as const;

/** Each answer says which version of the library its component copies are (see `assertFreshComponents`) */
const withVersions = <T extends { schema: unknown }>(data: T, versions: Record<string, number>) => ({ ...data, component_versions: Object.fromEntries(Object.keys(componentsOf(data.schema)).filter((key) => Object.hasOwn(versions, key)).map((key) => [key, versions[key]!])) });
const answer = async <T extends { schema: unknown }>(organizationId: string, data: T) => withVersions(data, await componentVersions(prisma, organizationId, Object.keys(componentsOf(data.schema))));

export async function pageTypesRoutes(fastify: FastifyInstance): Promise<void> {
  typeChangeRoutes(fastify, 'page_type');
  historyRoutes(fastify, 'page_type');
  modelPresenceRoutes(fastify, 'page_type');
  separateRoute(fastify);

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
                properties: TYPE_DOC,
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
        ...NEWEST,
        // Spec 073: a read key is told how many it could list
        _count: {
          select: { pages: countableBy(request.tokenType) },
        },
      },
      orderBy: { name: 'asc' },
    });

    const versions = await componentVersions(prisma, organizationId, [...new Set(pageTypes.flatMap((t) => Object.keys(componentsOf(t.schema))))]);
    return {
      data: pageTypes.map((t) => withVersions(formatPageType(t), versions)),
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
              properties: TYPE_DOC,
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
        ...NEWEST,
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
      data: await answer(organizationId, formatPageType(pageType)),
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
            description: 'fields, components (the blocks its component fields and pickers use, by key) and seo. A component that is only named comes from the component library, and a new one is added to it; another definition of one the library has is refused (409 `COMPONENT_DIFFERS`). The rest is kept exactly as sent: an unknown property is refused (400) with its path, and so is a reference to a component, collection or page type that does not exist (422)',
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
    assertSignedRole(request, 'ADMIN', 'creating a page type');
    const organizationId = request.user.organizationId;
    const validation = createPageTypeSchema.safeParse(request.body);

    if (!validation.success) {
      throw ApiError.badRequest('Invalid request body', {
        errors: problemsByPath(validation.error),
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

    const pageType = await createPageType(organizationId, { name, slug, schema: schema as Schema });

    reply.status(201);
    return {
      data: await answer(organizationId, formatPageType({ ...pageType, _count: { pages: 0 } })),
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
      description: 'Send only what changes. With `schema`, the content follows: see `renames`, and ask `/preview/` first. Refused with 409 `STALE_MODEL` when `base_version` is not the newest version or a copy of a shared component is older than the library has, and with 409 `RETIRED_FIELDS_INSIDE` when a list that has retired fields inside it would be removed. Answered with or without the trailing slash. Admin role.',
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
          schema: { type: 'object', description: 'Replaces the whole schema: fields, components and seo. Same rules as on create. A component that other page types share is changed at `/v2/admin/components/` (409 `COMPONENT_SHARED` here). A field left out, or given a type that cannot hold its values, is retired: its values leave the content and can be restored. See `renames`, and `/preview/` for what a change would do' },
          base_version: { type: 'integer', description: 'The `version` this change was made to. When there is a newer one, nothing is saved (409 `STALE_MODEL`)' },
          component_versions: { type: 'object', additionalProperties: { type: 'integer' }, description: 'As read with the page type. Needed only when `schema.components` changes a component the library has (possible while no other page type shares it): without it, or when the component was changed since, nothing is saved (409 `STALE_MODEL`). Leaving the component out of `components` keeps it as it is' },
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
    assertSignedRole(request, 'ADMIN', 'changing a page type');
    const organizationId = request.user.organizationId;
    const { id } = request.params;

    const validation = updatePageTypeSchema.safeParse(request.body);
    if (!validation.success) {
      throw ApiError.badRequest('Invalid request body', {
        errors: problemsByPath(validation.error),
      });
    }

    const { name, schema, renames, base_version, component_versions } = validation.data;

    if (!(await prisma.pageType.findFirst({ where: { id, organizationId }, select: { id: true } }))) throw ApiError.notFound('Page type');
    // Spec 079: the content changes with it, all of it or nothing
    const changes = await updateType('page_type', organizationId, id, { name, schema: schema as Schema | undefined, renames, base_version, component_versions });
    if (changes) request.auditContext = { ...request.auditContext, metadata: changesMeta(changes) };
    const pageType = await prisma.pageType.findUniqueOrThrow({ where: { id }, include: { ...NEWEST, _count: { select: { pages: true } } } });

    return {
      data: await answer(organizationId, formatPageType(pageType)),
      ...(changes && { changes }),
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
      description: 'Refused (400) while it still has pages, trash included: delete those first. Its versions and retired fields go with it. Admin role.',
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
    assertSignedRole(request, 'ADMIN', 'deleting a page type');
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
