import type { FastifyInstance } from 'fastify';
import { requestShareCards } from '../share-cards/request.js';
import { z } from 'zod';
import { apiAuth } from '../../shared/middleware/api-auth.js';
import { ApiError } from '../../shared/errors/api-error.js';
import { versionsService } from './versions.service.js';
import type { ContentType } from './versions.types.js';

// Query schemas
const listVersionsQuerySchema = z.object({
  locale: z.string().default('en'),
  status: z.enum(['draft', 'published', 'restored', 'superseded']).optional(),
  page: z.coerce.number().int().positive().default(1),
  page_size: z.coerce.number().int().min(1).max(100).default(20),
});

const getVersionQuerySchema = z.object({
  locale: z.string().default('en'),
});

const compareVersionsQuerySchema = z.object({
  from: z.coerce.number().int().positive(),
  to: z.coerce.number().int().positive(),
  locale: z.string().default('en'),
});

const restoreVersionBodySchema = z.object({
  restore_as: z.enum(['draft', 'published']),
  change_summary: z.string().optional(),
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
    const { contentId } = request.params;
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
    const { contentId } = request.params;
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
    const { contentId } = request.params;
    const versionNumber = parseInt(request.params.versionNumber, 10);
    const organizationId = request.organization!.id;

    if (isNaN(versionNumber) || versionNumber < 1) {
      throw ApiError.badRequest('Invalid version number');
    }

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
          change_summary: { type: 'string' },
        },
      },
      response: {
        202: {
          type: 'object',
          properties: {
            status: { type: 'string' },
            message: { type: 'string' },
            new_version_number: { type: 'integer' },
          },
        },
      },
    },
  }, async (
    request,
    reply
  ) => {
    const bodyValidation = restoreVersionBodySchema.safeParse(request.body);
    if (!bodyValidation.success) {
      throw ApiError.badRequest('Invalid request body', {
        errors: bodyValidation.error.flatten().fieldErrors,
      });
    }

    const localeValidation = getVersionQuerySchema.safeParse(request.query);
    const locale = localeValidation.success ? localeValidation.data.locale : 'en';

    const contentType = validateContentType(request.params.contentType);
    const { contentId } = request.params;
    const versionNumber = parseInt(request.params.versionNumber, 10);
    const organizationId = request.organization!.id;

    if (isNaN(versionNumber) || versionNumber < 1) {
      throw ApiError.badRequest('Invalid version number');
    }

    const result = await versionsService.restoreVersion(
      organizationId,
      contentType,
      contentId,
      versionNumber,
      locale,
      bodyValidation.data
    );
    // Spec 070: a version restored as published changes what the item's share card says
    void requestShareCards(organizationId);

    reply.status(202);
    return {
      status: 'accepted',
      message: `Version ${versionNumber} restored as ${bodyValidation.data.restore_as}`,
      new_version_number: result.newVersionNumber,
    };
  });
}
