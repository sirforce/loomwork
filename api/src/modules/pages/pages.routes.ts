import { savedVersion } from '../versions/stale.js';
import type { FastifyInstance, FastifyRequest, FastifyReply } from 'fastify';
import { z } from 'zod';
import { createPageSchema, updatePageSchema } from './pages.schemas.js';
import { apiAuth } from '../../shared/middleware/api-auth.js';
import { ApiError } from '../../shared/errors/api-error.js';
import { PagesService } from './pages.service.js';
import { emitContentEvent, currentStatus } from '../webhooks/content-events.js';
import { parseFieldFilters } from './pages.types.js';

/** ?seo=0 omits the seo blocks (spec 039); they are included by default. */
const seoFlag = z.string().optional().transform((v) => v !== '0' && v !== 'false');

const pagesService = new PagesService();

// Query schemas
const listQuerySchema = z.object({
  page: z.coerce.number().int().positive().default(1),
  page_size: z.coerce.number().int().min(1).max(100).default(10),
  locale: z.string().default('en'),
  levels: z.coerce.number().int().min(1).max(5).default(2),
  preview: z.coerce.number().optional().transform((val) => val === 1),
  order: z.string().optional(),
  seo: seoFlag,
});

const getQuerySchema = z.object({
  locale: z.string().default('en'),
  levels: z.coerce.number().int().min(1).max(5).default(2),
  preview: z.coerce.number().optional().transform((val) => val === 1),
  seo: seoFlag,
  format: z.enum(['json', 'md']).default('json'),
  /** Spec 072: the page of a paged view the site is showing, for `{page_number}` in SEO text */
  page_number: z.coerce.number().int().min(1).max(100_000).optional(),
});

const searchQuerySchema = z.object({
  query: z.string().min(1).max(200),
  page: z.coerce.number().int().positive().default(1),
  page_size: z.coerce.number().int().min(1).max(100).default(10),
  locale: z.string().default('en'),
  page_type: z.string().optional(),
  preview: z.coerce.number().optional().transform((val) => val === 1),
});

// Body schemas


export async function pagesRoutes(fastify: FastifyInstance): Promise<void> {
  /**
   * GET /v2/pages/search/
   * Search pages by query
   */
  fastify.get('/search/', {
    preHandler: apiAuth('READ'),
    schema: {
      tags: ['Pages'],
      summary: 'Search pages',
      security: [{ apiKeyQuery: [] }, { bearerAuth: [] }],
      querystring: {
        type: 'object',
        required: ['query'],
        properties: {
          query: { type: 'string', minLength: 1 },
          page: { type: 'integer', default: 1 },
          page_size: { type: 'integer', default: 10, maximum: 100 },
          locale: { type: 'string', default: 'en' },
          page_type: { type: 'string' },
          preview: { type: 'integer', enum: [0, 1] },
        },
      },
    },
  }, async (request: FastifyRequest, _reply: FastifyReply) => {
    const validation = searchQuerySchema.safeParse(request.query);
    if (!validation.success) {
      throw ApiError.badRequest('Invalid query parameters', {
        errors: validation.error.flatten().fieldErrors,
      });
    }

    const { query, page, page_size, locale, page_type, preview } = validation.data;
    const organizationId = request.organization!.id;

    return pagesService.search(organizationId, query, {
      page,
      pageSize: page_size,
      locale,
      pageType: page_type,
      preview,
    });
  });

  /**
   * GET /v2/pages/:pageType/
   * List pages by type
   */
  fastify.get<{ Params: { pageType: string } }>('/:pageType/', {
    preHandler: apiAuth('READ'),
    schema: {
      tags: ['Pages'],
      summary: 'List pages by type',
      description: 'Use * for single pages (pages without a type)',
      security: [{ apiKeyQuery: [] }, { bearerAuth: [] }],
      params: {
        type: 'object',
        required: ['pageType'],
        properties: {
          pageType: { type: 'string' },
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
          seo: { type: 'string', enum: ['0', '1', 'true', 'false'], description: 'seo=0 omits seo and seo_fields' },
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
    const { pageType } = request.params;
    const organizationId = request.organization!.id;

    // Parse field filters from query (fields.* parameters)
    const fieldFilters = parseFieldFilters(request.query as Record<string, unknown>);

    return pagesService.list(organizationId, pageType, {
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
   * GET /v2/pages/:pageType/:slug/
   * Get single page
   */
  fastify.get<{ Params: { pageType: string; slug: string } }>('/:pageType/:slug/', {
    preHandler: apiAuth('READ'),
    schema: {
      tags: ['Pages'],
      summary: 'Get single page',
      security: [{ apiKeyQuery: [] }, { bearerAuth: [] }],
      params: {
        type: 'object',
        required: ['pageType', 'slug'],
        properties: {
          pageType: { type: 'string' },
          slug: { type: 'string' },
        },
      },
      querystring: {
        type: 'object',
        properties: {
          locale: { type: 'string', default: 'en' },
          levels: { type: 'integer', default: 2, minimum: 1, maximum: 5 },
          preview: { type: 'integer', enum: [0, 1] },
          seo: { type: 'string', enum: ['0', '1', 'true', 'false'], description: 'seo=0 omits seo and seo_fields' },
          page_number: { type: 'integer', minimum: 1, description: 'The page of a paged view the site is showing: fills {page_number} in SEO text (empty for page 1)' },
          format: { type: 'string', enum: ['json', 'md'], description: 'md returns the page as Markdown' },
        },
      },
    },
  }, async (
    request,
    reply
  ) => {
    const validation = getQuerySchema.safeParse(request.query);
    if (!validation.success) {
      throw ApiError.badRequest('Invalid query parameters', {
        errors: validation.error.flatten().fieldErrors,
      });
    }

    const { locale, levels, preview, seo, format, page_number: pageNumber } = validation.data;
    const { pageType, slug } = request.params;
    const organizationId = request.organization!.id;

    const page = await pagesService.get(organizationId, pageType, slug, {
      locale,
      preview: preview ?? false,
      levels: format === 'md' ? 1 : levels,
      seo: seo || format === 'md',
      pageNumber,
    });

    if (!page) {
      throw ApiError.notFound('Page', slug);
    }

    if (format === 'md') {
      return reply.type('text/markdown; charset=utf-8').send(pagesService.markdown(page));
    }

    return { data: page };
  });

  /**
   * POST /v2/pages/
   * Create a new page
   */
  fastify.post('/', {
    preHandler: apiAuth('WRITE'),
    schema: {
      tags: ['Pages'],
      summary: 'Create page',
      description:
        'Creates the page before the response returns. Status is 202 Accepted for historical reasons; there is no job_id and nothing is queued.',
      security: [{ bearerAuth: [] }],
      body: {
        type: 'object',
        required: ['slug', 'fields'],
        properties: {
          page_type: { type: 'string', nullable: true },
          slug: { type: 'string', minLength: 1, maxLength: 255 },
          status: { type: 'string', enum: ['draft', 'published'], default: 'draft' },
          fields: { type: 'object' },
          locale: { type: 'string', default: 'en' },
          base_version: { description: 'The `version` this save started from (spec 076): a number, or one per locale. When the item has a newer version, nothing is written and the answer is 409 `STALE_DRAFT` with who saved and when. Left out: no check.' },
          seo: { type: 'object', description: 'SEO values (spec 039)' },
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
    const validation = createPageSchema.safeParse(request.body);
    if (!validation.success) {
      throw ApiError.badRequest('Invalid request body', {
        errors: validation.error.flatten().fieldErrors,
      });
    }

    const organizationId = request.organization!.id;

    // Applied before the 202 response returns (there is no job_id).
    await pagesService.create(organizationId, validation.data);
    await emitContentEvent(organizationId, 'page', { action: 'created', status: validation.data.status }, {
      slug: validation.data.slug,
      page_type: validation.data.page_type,
      locale: validation.data.locale,
    }, request.log);

    reply.status(202);
    return {
      status: 'accepted',
      message: 'Page created; the change is applied before this response returns',
    };
  });

  /**
   * PATCH /v2/pages/:pageType/:slug/
   * Update page (partial)
   */
  fastify.patch<{ Params: { pageType: string; slug: string } }>('/:pageType/:slug/', {
    preHandler: apiAuth('WRITE'),
    schema: {
      tags: ['Pages'],
      summary: 'Update page (partial)',
      security: [{ bearerAuth: [] }],
      params: {
        type: 'object',
        required: ['pageType', 'slug'],
        properties: {
          pageType: { type: 'string' },
          slug: { type: 'string' },
        },
      },
      body: {
        type: 'object',
        properties: {
          status: { type: 'string', enum: ['draft', 'published'] },
          fields: { type: 'object' },
          locale: { type: 'string', default: 'en' },
          base_version: { description: 'The `version` this save started from (spec 076): a number, or one per locale. When the item has a newer version, nothing is written and the answer is 409 `STALE_DRAFT` with who saved and when. Left out: no check.' },
          seo: { type: 'object', description: 'SEO values (spec 039)' },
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
    const validation = updatePageSchema.safeParse(request.body);
    if (!validation.success) {
      throw ApiError.badRequest('Invalid request body', {
        errors: validation.error.flatten().fieldErrors,
      });
    }

    const { pageType, slug } = request.params;
    const organizationId = request.organization!.id;

    const previousStatus = await currentStatus(organizationId, 'page', { slug });
    await pagesService.update(organizationId, pageType, slug, validation.data);
    await emitContentEvent(organizationId, 'page', { action: 'updated', status: validation.data.status, previousStatus }, {
      slug: (validation.data as { slug?: string }).slug ?? slug,
      page_type: pageType,
      locale: validation.data.locale,
    }, request.log);

    reply.status(202);
    return {
      ...(await savedVersion(organizationId, 'page', { slug: (validation.data as { slug?: string }).slug ?? slug }, validation.data.locale)),
      status: 'accepted',
      message: 'Page updated; the change is applied before this response returns',
    };
  });

  /**
   * PUT /v2/pages/:pageType/:slug/
   * Update page (also partial)
   */
  fastify.put<{ Params: { pageType: string; slug: string } }>('/:pageType/:slug/', {
    preHandler: apiAuth('WRITE'),
    schema: {
      tags: ['Pages'],
      summary: 'Update page',
      security: [{ bearerAuth: [] }],
      params: {
        type: 'object',
        required: ['pageType', 'slug'],
        properties: {
          pageType: { type: 'string' },
          slug: { type: 'string' },
        },
      },
      body: {
        type: 'object',
        properties: {
          status: { type: 'string', enum: ['draft', 'published'] },
          fields: { type: 'object' },
          locale: { type: 'string', default: 'en' },
          base_version: { description: 'The `version` this save started from (spec 076): a number, or one per locale. When the item has a newer version, nothing is written and the answer is 409 `STALE_DRAFT` with who saved and when. Left out: no check.' },
          seo: { type: 'object', description: 'SEO values (spec 039)' },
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
    const validation = updatePageSchema.safeParse(request.body);
    if (!validation.success) {
      throw ApiError.badRequest('Invalid request body', {
        errors: validation.error.flatten().fieldErrors,
      });
    }

    const { pageType, slug } = request.params;
    const organizationId = request.organization!.id;

    const previousStatus = await currentStatus(organizationId, 'page', { slug });
    await pagesService.update(organizationId, pageType, slug, validation.data);
    await emitContentEvent(organizationId, 'page', { action: 'updated', status: validation.data.status, previousStatus }, {
      slug: (validation.data as { slug?: string }).slug ?? slug,
      page_type: pageType,
      locale: validation.data.locale,
    }, request.log);

    reply.status(202);
    return {
      ...(await savedVersion(organizationId, 'page', { slug: (validation.data as { slug?: string }).slug ?? slug }, validation.data.locale)),
      status: 'accepted',
      message: 'Page updated; the change is applied before this response returns',
    };
  });

  /**
   * DELETE /v2/pages/:pageType/:slug/
   * Soft delete page
   */
  fastify.delete<{ Params: { pageType: string; slug: string } }>('/:pageType/:slug/', {
    preHandler: apiAuth('WRITE'),
    schema: {
      tags: ['Pages'],
      summary: 'Delete page',
      security: [{ bearerAuth: [] }],
      params: {
        type: 'object',
        required: ['pageType', 'slug'],
        properties: {
          pageType: { type: 'string' },
          slug: { type: 'string' },
        },
      },
    },
  }, async (
    request,
    reply
  ) => {
    const { pageType, slug } = request.params;
    const organizationId = request.organization!.id;

    await pagesService.delete(organizationId, pageType, slug);
    await emitContentEvent(organizationId, 'page', { action: 'deleted' }, { slug, page_type: pageType }, request.log);

    reply.status(204).send();
  });
}
