import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { apiAuth } from '../../shared/middleware/api-auth.js';
import { ApiError } from '../../shared/errors/api-error.js';
import { versionsService } from './versions.service.js';
import { announceSaved, baseVersionSchema } from './stale.js';
import { actorWith } from '../../shared/actor/route.js';
import { LOCALE } from '../content/by-id.js';
import { emitContentEvent } from '../webhooks/content-events.js';
import type { ContentType } from './versions.types.js';

/** A language code. Left out: `en`, as for every content route (not the environment's default language) */
const localeSchema = z.string().regex(LOCALE).default('en');
/** A version number: as large as a `base_version` may be, never more than the database can hold */
const versionSchema = z.coerce.number().int().min(1).max(1_000_000);
const MAX_ID = 64;

// Query schemas
const listVersionsQuerySchema = z.object({
  locale: localeSchema,
  status: z.enum(['draft', 'published', 'restored', 'superseded']).optional(),
  page: z.coerce.number().int().positive().default(1),
  page_size: z.coerce.number().int().min(1).max(100).default(20),
});

const getVersionQuerySchema = z.object({
  locale: localeSchema,
});

const compareVersionsQuerySchema = z.object({
  from: versionSchema,
  to: versionSchema,
  locale: localeSchema,
});

const restoreVersionBodySchema = z.object({
  restore_as: z.enum(['draft', 'published']),
  change_summary: z.string().max(500).optional(),
  // Spec 083: the newest version the caller has seen; a newer one refuses the restore (409 STALE_DRAFT)
  base_version: baseVersionSchema.optional(),
});

// Content type validation
const validContentTypes = ['page', 'post', 'collection_item'] as const;

function validateContentType(type: string): ContentType {
  if (!validContentTypes.includes(type as ContentType)) {
    throw ApiError.badRequest(
      `Invalid content type: ${type}. Must be one of: ${validContentTypes.join(', ')}`,
      { code: 'INVALID_CONTENT_TYPE' }
    );
  }
  return type as ContentType;
}

/** The item's id as it can be: anything longer is not looked up */
function validateContentId(id: string): string {
  if (typeof id !== 'string' || id.length === 0 || id.length > MAX_ID) throw ApiError.badRequest('Invalid content id');
  return id;
}

function validateVersionNumber(value: string): number {
  const parsed = versionSchema.safeParse(value);
  if (!parsed.success) throw ApiError.badRequest('Invalid version number');
  return parsed.data;
}

/**
 * Version history. Every route needs a write key: versions include drafts and unpublished
 * changes, and read keys are published-only. The service checks that the content belongs to
 * the key's organization before it touches a version.
 */
export async function versionsRoutes(fastify: FastifyInstance): Promise<void> {
  /**
   * GET /v2/content/:contentType/:contentId/versions/
   * List all versions for a content item
   */
  fastify.get<{ Params: { contentType: string; contentId: string } }>('/:contentType/:contentId/versions/', {
    preHandler: apiAuth('WRITE'),
    schema: {
      tags: ['Versions'],
      summary: 'List versions',
      description: 'Needs a write key: version history includes drafts.',
      security: [{ bearerAuth: [] }],
      params: {
        type: 'object',
        required: ['contentType', 'contentId'],
        properties: {
          contentType: { type: 'string', enum: ['page', 'post', 'collection_item'] },
          contentId: { type: 'string' },
        },
      },
      querystring: {
        type: 'object',
        properties: {
          locale: { type: 'string', default: 'en' },
          status: { type: 'string', enum: ['draft', 'published', 'restored', 'superseded'] },
          page: { type: 'integer', default: 1 },
          page_size: { type: 'integer', default: 20, maximum: 100 },
        },
      },
    },
  }, async (
    request,
    _reply
  ) => {
    const validation = listVersionsQuerySchema.safeParse(request.query);
    if (!validation.success) {
      throw ApiError.badRequest('Invalid query parameters', {
        errors: validation.error.flatten().fieldErrors,
      });
    }

    const { locale, status, page, page_size } = validation.data;
    const contentType = validateContentType(request.params.contentType);
    const contentId = validateContentId(request.params.contentId);
    const organizationId = request.organization!.id;

    const statusMap: Record<string, 'DRAFT' | 'PUBLISHED' | 'RESTORED' | 'SUPERSEDED'> = {
      draft: 'DRAFT',
      published: 'PUBLISHED',
      restored: 'RESTORED',
      superseded: 'SUPERSEDED',
    };

    const { versions, total } = await versionsService.listVersions(
      organizationId,
      contentType,
      contentId,
      {
        locale,
        status: status ? statusMap[status] : undefined,
        page,
        page_size,
      }
    );

    return {
      data: versions,
      meta: {
        count: total,
        current_page: page,
        total_pages: Math.ceil(total / page_size),
      },
    };
  });

  /**
   * GET /v2/content/:contentType/:contentId/versions/compare/
   * Compare two versions
   */
  fastify.get<{ Params: { contentType: string; contentId: string } }>('/:contentType/:contentId/versions/compare/', {
    preHandler: apiAuth('WRITE'),
    schema: {
      tags: ['Versions'],
      summary: 'Compare versions',
      description: 'Needs a write key: version history includes drafts.',
      security: [{ bearerAuth: [] }],
      params: {
        type: 'object',
        required: ['contentType', 'contentId'],
        properties: {
          contentType: { type: 'string', enum: ['page', 'post', 'collection_item'] },
          contentId: { type: 'string' },
        },
      },
      querystring: {
        type: 'object',
        required: ['from', 'to'],
        properties: {
          from: { type: 'integer' },
          to: { type: 'integer' },
          locale: { type: 'string', default: 'en' },
        },
      },
    },
  }, async (
    request,
    _reply
  ) => {
    const validation = compareVersionsQuerySchema.safeParse(request.query);
    if (!validation.success) {
      throw ApiError.badRequest('Invalid query parameters', {
        errors: validation.error.flatten().fieldErrors,
      });
    }

    const { from, to, locale } = validation.data;
    const contentType = validateContentType(request.params.contentType);
    const contentId = validateContentId(request.params.contentId);
    const organizationId = request.organization!.id;

    const comparison = await versionsService.compareVersions(
      organizationId,
      contentType,
      contentId,
      from,
      to,
      locale
    );

    return { data: comparison };
  });

  /**
   * GET /v2/content/:contentType/:contentId/versions/:versionNumber/
   * Get a specific version
   */
  fastify.get<{
      Params: { contentType: string; contentId: string; versionNumber: string };
    }>('/:contentType/:contentId/versions/:versionNumber/', {
    preHandler: apiAuth('WRITE'),
    schema: {
      tags: ['Versions'],
      summary: 'Get specific version',
      description: 'Needs a write key: version history includes drafts.',
      security: [{ bearerAuth: [] }],
      params: {
        type: 'object',
        required: ['contentType', 'contentId', 'versionNumber'],
        properties: {
          contentType: { type: 'string', enum: ['page', 'post', 'collection_item'] },
          contentId: { type: 'string' },
          versionNumber: { type: 'integer' },
        },
      },
      querystring: {
        type: 'object',
        properties: {
          locale: { type: 'string', default: 'en' },
        },
      },
    },
  }, async (
    request,
    _reply
  ) => {
    const validation = getVersionQuerySchema.safeParse(request.query);
    if (!validation.success) {
      throw ApiError.badRequest('Invalid query parameters', {
        errors: validation.error.flatten().fieldErrors,
      });
    }

    const { locale } = validation.data;
    const contentType = validateContentType(request.params.contentType);
    const contentId = validateContentId(request.params.contentId);
    const versionNumber = validateVersionNumber(request.params.versionNumber);
    const organizationId = request.organization!.id;

    const version = await versionsService.getVersion(
      organizationId,
      contentType,
      contentId,
      versionNumber,
      locale
    );

    return { data: version };
  });

  /**
   * POST /v2/content/:contentType/:contentId/versions/:versionNumber/restore/
   * Restore a specific version
   */
  fastify.post<{
      Params: { contentType: string; contentId: string; versionNumber: string };
    }>('/:contentType/:contentId/versions/:versionNumber/restore/', {
    preHandler: apiAuth('WRITE'),
    schema: {
      tags: ['Versions'],
      summary: 'Restore version',
      description:
        'Editor role. Writes a new version on top of the newest one, with the content and SEO fields of the version named; nothing is deleted. `restore_as: "draft"` leaves the site as it is (on a published item the restored content waits as a draft); `"published"` puts it on the site, after the same checks as a publish from the editor. Send the newest version you have seen as `base_version`: when a newer one was saved meanwhile the answer is 409 `STALE_DRAFT` and nothing is written. `?locale=` names the language (default `en`); each language has its own history.',
      security: [{ bearerAuth: [] }],
      params: {
        type: 'object',
        required: ['contentType', 'contentId', 'versionNumber'],
        properties: {
          contentType: { type: 'string', enum: ['page', 'post', 'collection_item'] },
          contentId: { type: 'string' },
          versionNumber: { type: 'integer' },
        },
      },
      body: {
        type: 'object',
        required: ['restore_as'],
        properties: {
          restore_as: { type: 'string', enum: ['draft', 'published'] },
          change_summary: { type: 'string', maxLength: 500 },
          base_version: { description: 'The newest version seen: a number, or one per locale', anyOf: [{ type: 'integer', minimum: 0 }, { type: 'object', additionalProperties: { type: 'integer', minimum: 0 } }] },
        },
      },
      response: {
        202: {
          type: 'object',
          properties: {
            status: { type: 'string' },
            message: { type: 'string' },
            new_version_number: { type: 'integer' },
            version: { type: 'integer', description: 'The same number: the base of the next save (spec 076)' },
          },
        },
      },
    },
  }, async (
    request,
    reply
  ) => {
    // Spec 083: a person the Admin UI signed for must be an Editor here; a bare write key is an Admin
    actorWith(request, 'EDITOR', 'restoring a version');
    const bodyValidation = restoreVersionBodySchema.safeParse(request.body);
    if (!bodyValidation.success) {
      throw ApiError.badRequest('Invalid request body', {
        errors: bodyValidation.error.flatten().fieldErrors,
      });
    }

    const localeValidation = getVersionQuerySchema.safeParse(request.query);
    if (!localeValidation.success) throw ApiError.badRequest('Invalid query parameters', { errors: localeValidation.error.flatten().fieldErrors });
    const { locale } = localeValidation.data;

    const contentType = validateContentType(request.params.contentType);
    const contentId = validateContentId(request.params.contentId);
    const versionNumber = validateVersionNumber(request.params.versionNumber);
    const organizationId = request.organization!.id;

    // The item, in this organization, before anything is written: its address for the event, and whether it was live
    const before = await versionsService.addressOf(organizationId, contentType, contentId);
    if (!before) throw ApiError.notFound(contentType, contentId);

    const result = await versionsService.restoreVersion(
      organizationId,
      contentType,
      contentId,
      versionNumber,
      locale,
      bodyValidation.data
    );
    const publishes = bodyValidation.data.restore_as === 'published';
    // Names and numbers for the audit log, never content
    request.auditContext = {
      ...request.auditContext,
      metadata: { locale, restored_version: versionNumber, new_version: result.newVersionNumber, restore_as: bodyValidation.data.restore_as, changed_fields: result.changedFields.slice(0, 100) },
    };
    // Whoever has the item open learns of it, as of any save (spec 076)
    announceSaved({ organizationId, kind: contentType, id: contentId, locale, version: result.newVersionNumber, saved_by: result.savedBy });
    // A site is told as for a save from the editor: published content changed, or a draft was written. (The
    // event also asks for the share card, spec 070.)
    await emitContentEvent(
      organizationId,
      contentType,
      publishes ? { action: 'updated', status: 'published', previousStatus: before.status } : { action: 'updated', status: 'draft' },
      { ...before.data, locale },
      request.log
    );

    reply.status(202);
    return {
      status: 'accepted',
      message: `Version ${versionNumber} restored as ${bodyValidation.data.restore_as}`,
      new_version_number: result.newVersionNumber,
      version: result.newVersionNumber,
    };
  });
}
