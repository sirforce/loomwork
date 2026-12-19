import { savedVersion } from '../versions/stale.js';
import type { FastifyInstance, FastifyRequest, FastifyReply } from 'fastify';
import { z } from 'zod';
import { createPostSchema, updatePostSchema } from './posts.schemas.js';
import { apiAuth } from '../../shared/middleware/api-auth.js';
import { ApiError } from '../../shared/errors/api-error.js';
import { PostsService } from './posts.service.js';
import { emitContentEvent, currentStatus } from '../webhooks/content-events.js';
import { AuthorsService, CategoriesService, TagsService } from './metadata.service.js';

const postsService = new PostsService();

/** ?seo=0 omits the seo blocks (spec 039); they are included by default. */
const seoFlag = z.string().optional().transform((v) => v !== '0' && v !== 'false');
const getQuerySchema = z.object({
  locale: z.string().default('en'),
  seo: seoFlag,
  format: z.enum(['json', 'md']).default('json'),
  preview: z.coerce.number().optional().transform((val) => val === 1),
  /** Spec 072: the page of a paged view the site is showing, for `{page_number}` in SEO text */
  page_number: z.coerce.number().int().min(1).max(100_000).optional(),
});
const authorsService = new AuthorsService();
const categoriesService = new CategoriesService();
const tagsService = new TagsService();

// Query schemas
const listQuerySchema = z.object({
  page: z.coerce.number().int().positive().default(1),
  page_size: z.coerce.number().int().min(1).max(100).default(10),
  exclude_body: z.coerce.boolean().optional().default(false),
  author_slug: z.string().optional(),
  category_slug: z.string().optional(),
  tag_slug: z.string().optional(),
  locale: z.string().default('en'),
  preview: z.coerce.number().optional().transform((val) => val === 1),
  seo: seoFlag,
});

const searchQuerySchema = z.object({
  query: z.string().min(1),
  page: z.coerce.number().int().positive().default(1),
  page_size: z.coerce.number().int().min(1).max(100).default(10),
  locale: z.string().default('en'),
});

const metadataQuerySchema = z.object({
  include: z.string().optional(),
});

// Body schemas


export async function postsRoutes(fastify: FastifyInstance): Promise<void> {
  // ========================================
  // Posts endpoints
  // ========================================

  /**
   * GET /v2/posts/search/
   * Search posts
   */
  fastify.get('/search/', {
    preHandler: apiAuth('READ'),
    schema: {
      tags: ['Posts'],
      summary: 'Search posts',
      security: [{ apiKeyQuery: [] }, { bearerAuth: [] }],
      querystring: {
        type: 'object',
        required: ['query'],
        properties: {
          query: { type: 'string' },
          page: { type: 'integer', default: 1 },
          page_size: { type: 'integer', default: 10, maximum: 100 },
          locale: { type: 'string', default: 'en' },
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

    const { query, page, page_size, locale } = validation.data;
    const organizationId = request.organization!.id;

    return postsService.search(organizationId, query, {
      page,
      pageSize: page_size,
      locale,
    });
  });

  /**
   * GET /v2/posts/
   * List all posts
   */
  fastify.get('/', {
    preHandler: apiAuth('READ'),
    schema: {
      tags: ['Posts'],
      summary: 'List posts',
      security: [{ apiKeyQuery: [] }, { bearerAuth: [] }],
      querystring: {
        type: 'object',
        properties: {
          page: { type: 'integer', default: 1 },
          page_size: { type: 'integer', default: 10, maximum: 100 },
          exclude_body: { type: 'boolean', default: false },
          author_slug: { type: 'string' },
          category_slug: { type: 'string' },
          tag_slug: { type: 'string' },
          locale: { type: 'string', default: 'en' },
          preview: { type: 'integer', enum: [0, 1] },
          seo: { type: 'string', enum: ['0', '1', 'true', 'false'], description: 'seo=0 omits seo and seo_fields' },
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

    const { page, page_size, exclude_body, author_slug, category_slug, tag_slug, locale, preview, seo } =
      validation.data;
    const organizationId = request.organization!.id;

    return postsService.list(organizationId, {
      page,
      pageSize: page_size,
      excludeBody: exclude_body,
      authorSlug: author_slug,
      categorySlug: category_slug,
      tagSlug: tag_slug,
      locale,
      preview: preview ?? false,
      seo,
    });
  });

  /**
   * GET /v2/posts/:slug/
   * Get single post with navigation
   */
  fastify.get<{ Params: { slug: string } }>('/:slug/', {
    preHandler: apiAuth('READ'),
    schema: {
      tags: ['Posts'],
      summary: 'Get single post',
      security: [{ apiKeyQuery: [] }, { bearerAuth: [] }],
      params: {
        type: 'object',
        required: ['slug'],
        properties: {
          slug: { type: 'string' },
        },
      },
      querystring: {
        type: 'object',
        properties: {
          locale: { type: 'string', default: 'en' },
          seo: { type: 'string', enum: ['0', '1', 'true', 'false'], description: 'seo=0 omits seo and seo_fields' },
          page_number: { type: 'integer', minimum: 1, description: 'The page of a paged view the site is showing: fills {page_number} in SEO text (empty for page 1)' },
          format: { type: 'string', enum: ['json', 'md'], description: 'md returns the post as Markdown' },
          preview: { type: 'integer', enum: [0, 1], description: 'preview=1 returns drafts and unpublished edits (write key)' },
        },
      },
    },
  }, async (request, reply) => {
    const { slug } = request.params;
    const validation = getQuerySchema.safeParse(request.query);
    if (!validation.success) {
      throw ApiError.badRequest('Invalid query parameters', {
        errors: validation.error.flatten().fieldErrors,
      });
    }
    const { locale, seo, format, preview, page_number: pageNumber } = validation.data;
    const organizationId = request.organization!.id;

    const result = await postsService.get(organizationId, slug, locale, { seo: seo || format === 'md', preview, pageNumber });
    if (format === 'md') {
      return reply.type('text/markdown; charset=utf-8').send(postsService.markdown(result.data));
    }
    return result;
  });

  /**
   * POST /v2/posts/
   * Create a new post
   */
  fastify.post('/', {
    preHandler: apiAuth('WRITE'),
    schema: {
      tags: ['Posts'],
      summary: 'Create post',
      description: 'Creates the post before the response returns. Status is 202 Accepted for historical reasons; there is no job_id and nothing is queued.',
      security: [{ bearerAuth: [] }],
      body: {
        type: 'object',
        required: ['title', 'slug', 'author'],
        properties: {
          title: { type: 'string', minLength: 1, maxLength: 255 },
          slug: { type: 'string', minLength: 1, maxLength: 255 },
          body: { type: 'string' },
          status: { type: 'string', enum: ['draft', 'published'], default: 'draft' },
          summary: { type: 'string' },
          featured_image: { type: 'string', format: 'uri' },
          featured_image_alt: { type: 'string' },
          seo_title: { type: 'string' },
          meta_description: { type: 'string' },
          author: { type: 'string' },
          categories: { type: 'array', items: { type: 'string' } },
          tags: { type: 'array', items: { type: 'string' } },
          locale: { type: 'string', default: 'en' },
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
    const validation = createPostSchema.safeParse(request.body);
    if (!validation.success) {
      throw ApiError.badRequest('Invalid request body', {
        errors: validation.error.flatten().fieldErrors,
      });
    }

    const organizationId = request.organization!.id;

    await postsService.create(organizationId, validation.data);
    await emitContentEvent(organizationId, 'post', { action: 'created', status: validation.data.status ?? 'draft' }, {
      slug: validation.data.slug,
      locale: validation.data.locale,
    }, request.log);

    reply.status(202);
    return {
      status: 'accepted',
      message: 'Post created; the change is applied before this response returns',
    };
  });

  /**
   * PATCH /v2/posts/:slug/
   * Update a post (partial)
   */
  fastify.patch<{ Params: { slug: string } }>('/:slug/', {
    preHandler: apiAuth('WRITE'),
    schema: {
      tags: ['Posts'],
      summary: 'Update post (partial)',
      security: [{ bearerAuth: [] }],
      params: {
        type: 'object',
        required: ['slug'],
        properties: {
          slug: { type: 'string' },
        },
      },
      body: {
        type: 'object',
        properties: {
          title: { type: 'string', minLength: 1, maxLength: 255 },
          body: { type: 'string' },
          status: { type: 'string', enum: ['draft', 'published'] },
          summary: { type: 'string' },
          featured_image: { type: 'string', format: 'uri', nullable: true },
          featured_image_alt: { type: 'string', nullable: true },
          seo_title: { type: 'string', nullable: true },
          meta_description: { type: 'string', nullable: true },
          author: { type: 'string' },
          categories: { type: 'array', items: { type: 'string' } },
          tags: { type: 'array', items: { type: 'string' } },
          locale: { type: 'string', default: 'en' },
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
  }, async (request, reply) => {
    const validation = updatePostSchema.safeParse(request.body);
    if (!validation.success) {
      throw ApiError.badRequest('Invalid request body', {
        errors: validation.error.flatten().fieldErrors,
      });
    }

    const { slug } = request.params;
    const organizationId = request.organization!.id;

    const previousStatus = await currentStatus(organizationId, 'post', { slug });
    await postsService.update(organizationId, slug, validation.data);
    await emitContentEvent(organizationId, 'post', { action: 'updated', status: validation.data.status, previousStatus }, {
      slug: (validation.data as { slug?: string }).slug ?? slug,
      locale: validation.data.locale,
    }, request.log);

    reply.status(202);
    return {
      ...(await savedVersion(organizationId, 'post', { slug: (validation.data as { slug?: string }).slug ?? slug }, validation.data.locale)),
      status: 'accepted',
      message: 'Post updated; the change is applied before this response returns',
    };
  });

  /**
   * DELETE /v2/posts/:slug/
   * Soft delete a post
   */
  fastify.delete<{ Params: { slug: string } }>('/:slug/', {
    preHandler: apiAuth('WRITE'),
    schema: {
      tags: ['Posts'],
      summary: 'Delete post',
      security: [{ bearerAuth: [] }],
      params: {
        type: 'object',
        required: ['slug'],
        properties: {
          slug: { type: 'string' },
        },
      },
    },
  }, async (request, reply) => {
    const { slug } = request.params;
    const organizationId = request.organization!.id;

    await postsService.delete(organizationId, slug);
    await emitContentEvent(organizationId, 'post', { action: 'deleted' }, { slug }, request.log);

    reply.status(204).send();
  });
}

export async function authorsRoutes(fastify: FastifyInstance): Promise<void> {
  /**
   * GET /v2/authors/
   * List all authors
   */
  fastify.get('/', {
    preHandler: apiAuth('READ'),
    schema: {
      tags: ['Authors'],
      summary: 'List authors',
      security: [{ apiKeyQuery: [] }, { bearerAuth: [] }],
      querystring: {
        type: 'object',
        properties: {
          include: { type: 'string', description: 'Include related data (e.g., recent_posts)' },
        },
      },
    },
  }, async (request: FastifyRequest, _reply: FastifyReply) => {
    const validation = metadataQuerySchema.safeParse(request.query);
    if (!validation.success) {
      throw ApiError.badRequest('Invalid query parameters');
    }

    const { include } = validation.data;
    const organizationId = request.organization!.id;

    return authorsService.list(organizationId, {
      includeRecentPosts: include === 'recent_posts',
    });
  });

  /**
   * GET /v2/authors/:slug/
   * Get single author
   */
  fastify.get<{ Params: { slug: string } }>('/:slug/', {
    preHandler: apiAuth('READ'),
    schema: {
      tags: ['Authors'],
      summary: 'Get single author',
      security: [{ apiKeyQuery: [] }, { bearerAuth: [] }],
      params: {
        type: 'object',
        required: ['slug'],
        properties: {
          slug: { type: 'string' },
        },
      },
      querystring: {
        type: 'object',
        properties: {
          include: { type: 'string' },
        },
      },
    },
  }, async (request, _reply) => {
    const validation = metadataQuerySchema.safeParse(request.query);
    if (!validation.success) {
      throw ApiError.badRequest('Invalid query parameters');
    }

    const { slug } = request.params;
    const { include } = validation.data;
    const organizationId = request.organization!.id;

    return { data: await authorsService.get(organizationId, slug, {
      includeRecentPosts: include === 'recent_posts',
    }) };
  });
}

export async function categoriesRoutes(fastify: FastifyInstance): Promise<void> {
  /**
   * GET /v2/categories/
   * List all categories
   */
  fastify.get('/', {
    preHandler: apiAuth('READ'),
    schema: {
      tags: ['Categories'],
      summary: 'List categories',
      security: [{ apiKeyQuery: [] }, { bearerAuth: [] }],
      querystring: {
        type: 'object',
        properties: {
          include: { type: 'string' },
        },
      },
    },
  }, async (request: FastifyRequest, _reply: FastifyReply) => {
    const validation = metadataQuerySchema.safeParse(request.query);
    if (!validation.success) {
      throw ApiError.badRequest('Invalid query parameters');
    }

    const { include } = validation.data;
    const organizationId = request.organization!.id;

    return categoriesService.list(organizationId, {
      includeRecentPosts: include === 'recent_posts',
    });
  });

  /**
   * GET /v2/categories/:slug/
   * Get single category
   */
  fastify.get<{ Params: { slug: string } }>('/:slug/', {
    preHandler: apiAuth('READ'),
    schema: {
      tags: ['Categories'],
      summary: 'Get single category',
      security: [{ apiKeyQuery: [] }, { bearerAuth: [] }],
      params: {
        type: 'object',
        required: ['slug'],
        properties: {
          slug: { type: 'string' },
        },
      },
      querystring: {
        type: 'object',
        properties: {
          include: { type: 'string' },
        },
      },
    },
  }, async (request, _reply) => {
    const validation = metadataQuerySchema.safeParse(request.query);
    if (!validation.success) {
      throw ApiError.badRequest('Invalid query parameters');
    }

    const { slug } = request.params;
    const { include } = validation.data;
    const organizationId = request.organization!.id;

    return { data: await categoriesService.get(organizationId, slug, {
      includeRecentPosts: include === 'recent_posts',
    }) };
  });
}

export async function tagsRoutes(fastify: FastifyInstance): Promise<void> {
  /**
   * GET /v2/tags/
   * List all tags
   */
  fastify.get('/', {
    preHandler: apiAuth('READ'),
    schema: {
      tags: ['Tags'],
      summary: 'List tags',
      security: [{ apiKeyQuery: [] }, { bearerAuth: [] }],
      querystring: {
        type: 'object',
        properties: {
          include: { type: 'string' },
        },
      },
    },
  }, async (request: FastifyRequest, _reply: FastifyReply) => {
    const validation = metadataQuerySchema.safeParse(request.query);
    if (!validation.success) {
      throw ApiError.badRequest('Invalid query parameters');
    }

    const { include } = validation.data;
    const organizationId = request.organization!.id;

    return tagsService.list(organizationId, {
      includeRecentPosts: include === 'recent_posts',
    });
  });

  /**
   * GET /v2/tags/:slug/
   * Get single tag
   */
  fastify.get<{ Params: { slug: string } }>('/:slug/', {
    preHandler: apiAuth('READ'),
    schema: {
      tags: ['Tags'],
      summary: 'Get single tag',
      security: [{ apiKeyQuery: [] }, { bearerAuth: [] }],
      params: {
        type: 'object',
        required: ['slug'],
        properties: {
          slug: { type: 'string' },
        },
      },
      querystring: {
        type: 'object',
        properties: {
          include: { type: 'string' },
        },
      },
    },
  }, async (request, _reply) => {
    const validation = metadataQuerySchema.safeParse(request.query);
    if (!validation.success) {
      throw ApiError.badRequest('Invalid query parameters');
    }

    const { slug } = request.params;
    const { include } = validation.data;
    const organizationId = request.organization!.id;

    return { data: await tagsService.get(organizationId, slug, {
      includeRecentPosts: include === 'recent_posts',
    }) };
  });
}
