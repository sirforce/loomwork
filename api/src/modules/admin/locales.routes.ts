import type { FastifyInstance, FastifyRequest, FastifyReply } from 'fastify';
import { z } from 'zod';
import { prisma } from '../../shared/database/client.js';
import { jwtAuth } from '../../shared/middleware/jwt-auth.js';
import { ApiError } from '../../shared/errors/api-error.js';
import { localizationService } from '../localization/localization.service.js';

const addLocaleSchema = z.object({
  locale: z.string().min(2).max(10).regex(/^[a-z]{2}(-[A-Z]{2})?$/, {
    message: 'Invalid locale code format. Use ISO format (e.g., en, es, fr-CA)',
  }),
});

const setDefaultLocaleSchema = z.object({
  locale: z.string().min(2).max(10),
});

export async function adminLocalesRoutes(fastify: FastifyInstance): Promise<void> {
  /**
   * GET /v2/admin/locales
   * Get configured locales for the organization
   */
  fastify.get('/', {
    preHandler: jwtAuth(),
    schema: {
      tags: ['Admin Locales'],
      summary: 'Get organization locales',
      security: [{ bearerAuth: [] }],
      response: {
        200: {
          type: 'object',
          properties: {
            data: {
              type: 'object',
              properties: {
                locales: {
                  type: 'array',
                  items: { type: 'string' },
                },
                default_locale: { type: 'string' },
              },
            },
          },
        },
      },
    },
  }, async (request: FastifyRequest, _reply: FastifyReply) => {
    const organizationId = request.user!.organizationId;
    const locales = await localizationService.getLocales(organizationId);
    return { data: locales };
  });

  /**
   * POST /v2/admin/locales
   * Add a new locale to the organization
   */
  fastify.post('/', {
    preHandler: jwtAuth(['OWNER', 'ADMIN']),
    schema: {
      tags: ['Admin Locales'],
      summary: 'Add locale to organization',
      security: [{ bearerAuth: [] }],
      body: {
        type: 'object',
        required: ['locale'],
        properties: {
          locale: {
            type: 'string',
            minLength: 2,
            maxLength: 10,
            description: 'ISO locale code (e.g., en, es, fr-CA)',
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
                locales: {
                  type: 'array',
                  items: { type: 'string' },
                },
                default_locale: { type: 'string' },
              },
            },
          },
        },
      },
    },
  }, async (request: FastifyRequest, reply: FastifyReply) => {
    const organizationId = request.user!.organizationId;

    const validation = addLocaleSchema.safeParse(request.body);
    if (!validation.success) {
      throw ApiError.badRequest('Invalid request body', {
        errors: validation.error.flatten().fieldErrors,
      });
    }

    const { locale } = validation.data;
    const settings = await localizationService.addLocale(organizationId, locale);

    reply.status(201);
    return { data: settings };
  });

  /**
   * PATCH /v2/admin/locales/default
   * Set the default locale
   */
  fastify.patch('/default', {
    preHandler: jwtAuth(['OWNER', 'ADMIN']),
    schema: {
      tags: ['Admin Locales'],
      summary: 'Set default locale',
      security: [{ bearerAuth: [] }],
      body: {
        type: 'object',
        required: ['locale'],
        properties: {
          locale: {
            type: 'string',
            description: 'Locale code to set as default (must already be configured)',
          },
        },
      },
      response: {
        200: {
          type: 'object',
          properties: {
            data: {
              type: 'object',
              properties: {
                locales: {
                  type: 'array',
                  items: { type: 'string' },
                },
                default_locale: { type: 'string' },
              },
            },
          },
        },
      },
    },
  }, async (request: FastifyRequest, _reply: FastifyReply) => {
    const organizationId = request.user!.organizationId;

    const validation = setDefaultLocaleSchema.safeParse(request.body);
    if (!validation.success) {
      throw ApiError.badRequest('Invalid request body', {
        errors: validation.error.flatten().fieldErrors,
      });
    }

    const { locale } = validation.data;
    const settings = await localizationService.setDefaultLocale(organizationId, locale);

    return { data: settings };
  });

  /**
   * GET /v2/admin/pages/:slug/locales
   * Get translation status for a page
   */
  fastify.get('/pages/:slug', {
    preHandler: jwtAuth(),
    schema: {
      tags: ['Admin Locales'],
      summary: 'Get page translation status',
      security: [{ bearerAuth: [] }],
      params: {
        type: 'object',
        required: ['slug'],
        properties: {
          slug: { type: 'string' },
        },
      },
      response: {
        200: {
          type: 'object',
          properties: {
            data: {
              type: 'object',
              properties: {
                slug: { type: 'string' },
                locales: {
                  type: 'object',
                  additionalProperties: {
                    type: 'object',
                    properties: {
                      status: { type: 'string', enum: ['published', 'draft', 'missing'] },
                      updated_at: { type: 'string', format: 'date-time' },
                    },
                  },
                },
              },
            },
          },
        },
      },
    },
  }, async (request, _reply) => {
    const organizationId = request.user!.organizationId;
    const { slug } = request.params as { slug: string };

    const page = await prisma.page.findFirst({
      where: { slug, organizationId, deletedAt: null },
      select: { id: true, slug: true },
    });

    if (!page) {
      throw ApiError.notFound('Page', slug);
    }

    const status = await localizationService.getPageTranslationStatus(organizationId, page.id);

    return {
      data: {
        slug: page.slug,
        ...status,
      },
    };
  });

  /**
   * GET /v2/admin/posts/:slug/locales
   * Get translation status for a post
   */
  fastify.get('/posts/:slug', {
    preHandler: jwtAuth(),
    schema: {
      tags: ['Admin Locales'],
      summary: 'Get post translation status',
      security: [{ bearerAuth: [] }],
      params: {
        type: 'object',
        required: ['slug'],
        properties: {
          slug: { type: 'string' },
        },
      },
      response: {
        200: {
          type: 'object',
          properties: {
            data: {
              type: 'object',
              properties: {
                slug: { type: 'string' },
                locales: {
                  type: 'object',
                  additionalProperties: {
                    type: 'object',
                    properties: {
                      status: { type: 'string', enum: ['published', 'draft', 'missing'] },
                      updated_at: { type: 'string', format: 'date-time' },
                    },
                  },
                },
              },
            },
          },
        },
      },
    },
  }, async (request, _reply) => {
    const organizationId = request.user!.organizationId;
    const { slug } = request.params as { slug: string };

    const post = await prisma.post.findFirst({
      where: { slug, organizationId, deletedAt: null },
      select: { id: true, slug: true },
    });

    if (!post) {
      throw ApiError.notFound('Post', slug);
    }

    const status = await localizationService.getPostTranslationStatus(organizationId, post.id);

    return {
      data: {
        slug: post.slug,
        ...status,
      },
    };
  });

  /**
   * GET /v2/admin/collections/:collectionKey/items/:id/locales
   * Get translation status for a collection item
   */
  fastify.get('/collections/:collectionKey/items/:id', {
    preHandler: jwtAuth(),
    schema: {
      tags: ['Admin Locales'],
      summary: 'Get collection item translation status',
      security: [{ bearerAuth: [] }],
      params: {
        type: 'object',
        required: ['collectionKey', 'id'],
        properties: {
          collectionKey: { type: 'string' },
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
                collection: { type: 'string' },
                id: { type: 'integer' },
                locales: {
                  type: 'object',
                  additionalProperties: {
                    type: 'object',
                    properties: {
                      status: { type: 'string', enum: ['published', 'draft', 'missing'] },
                      updated_at: { type: 'string', format: 'date-time' },
                    },
                  },
                },
              },
            },
          },
        },
      },
    },
  }, async (request, _reply) => {
    const organizationId = request.user!.organizationId;
    const { collectionKey, id } = request.params as { collectionKey: string; id: string };

    // Find collection
    const collection = await prisma.collection.findFirst({
      where: { key: collectionKey, organizationId },
    });

    if (!collection) {
      throw ApiError.notFound('Collection', collectionKey);
    }

    // Find item by numeric ID
    const numericId = parseInt(id, 10);
    if (isNaN(numericId)) {
      throw ApiError.badRequest('Invalid item ID');
    }

    const item = await prisma.collectionItem.findFirst({
      where: { numericId, collectionId: collection.id, deletedAt: null },
      select: { id: true, numericId: true },
    });

    if (!item) {
      throw ApiError.notFound('Collection item', id);
    }

    const status = await localizationService.getCollectionItemTranslationStatus(organizationId, item.id);

    return {
      data: {
        collection: collectionKey,
        id: item.numericId,
        ...status,
      },
    };
  });
}
