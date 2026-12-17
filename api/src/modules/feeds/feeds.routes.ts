import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { apiAuth } from '../../shared/middleware/api-auth.js';
import { FeedsService } from './feeds.service.js';

const feedQuerySchema = z.object({
  auth_token: z.string().optional(),
  category_slug: z.string().optional(),
  tag_slug: z.string().optional(),
  locale: z.string().optional(),
});

type FeedQuery = z.infer<typeof feedQuerySchema>;

export async function feedsRoutes(fastify: FastifyInstance): Promise<void> {
  const feedsService = new FeedsService();

  /**
   * GET /v2/feeds/rss/
   * RSS 2.0 feed
   */
  fastify.get<{ Querystring: FeedQuery }>('/rss/', {
    preHandler: apiAuth(),
    schema: {
      tags: ['Feeds'],
      summary: 'Get RSS 2.0 feed',
      description: 'Returns an RSS 2.0 feed of published blog posts',
      querystring: {
        type: 'object',
        properties: {
          auth_token: { type: 'string', description: 'API authentication token' },
          category_slug: { type: 'string', description: 'Filter by category slug' },
          tag_slug: { type: 'string', description: 'Filter by tag slug' },
          locale: { type: 'string', description: 'Locale code (e.g., en, es, fr-CA)' },
        },
      },
      response: {
        200: {
          type: 'string',
          description: 'RSS 2.0 XML feed',
        },
      },
    },
  }, async (request, reply) => {
    const query = feedQuerySchema.parse(request.query);
    const organizationId = request.organization!.id;

    const feed = await feedsService.getRssFeed(organizationId, {
      categorySlug: query.category_slug,
      tagSlug: query.tag_slug,
      locale: query.locale,
    });

    return reply
      .header('Content-Type', 'application/rss+xml; charset=utf-8')
      .header('Cache-Control', 'public, max-age=300')
      .send(feed);
  });

  /**
   * GET /v2/feeds/atom/
   * Atom 1.0 feed
   */
  fastify.get<{ Querystring: FeedQuery }>('/atom/', {
    preHandler: apiAuth(),
    schema: {
      tags: ['Feeds'],
      summary: 'Get Atom 1.0 feed',
      description: 'Returns an Atom 1.0 feed of published blog posts',
      querystring: {
        type: 'object',
        properties: {
          auth_token: { type: 'string', description: 'API authentication token' },
          category_slug: { type: 'string', description: 'Filter by category slug' },
          tag_slug: { type: 'string', description: 'Filter by tag slug' },
          locale: { type: 'string', description: 'Locale code (e.g., en, es, fr-CA)' },
        },
      },
      response: {
        200: {
          type: 'string',
          description: 'Atom 1.0 XML feed',
        },
      },
    },
  }, async (request, reply) => {
    const query = feedQuerySchema.parse(request.query);
    const organizationId = request.organization!.id;

    const feed = await feedsService.getAtomFeed(organizationId, {
      categorySlug: query.category_slug,
      tagSlug: query.tag_slug,
      locale: query.locale,
    });

    return reply
      .header('Content-Type', 'application/atom+xml; charset=utf-8')
      .header('Cache-Control', 'public, max-age=300')
      .send(feed);
  });

  /**
   * GET /v2/feeds/sitemap/
   * XML Sitemap
   */
  fastify.get<{ Querystring: FeedQuery }>('/sitemap/', {
    preHandler: apiAuth(),
    schema: {
      tags: ['Feeds'],
      summary: 'Get XML Sitemap',
      description: 'Returns an XML sitemap of published blog posts for search engine discovery',
      querystring: {
        type: 'object',
        properties: {
          auth_token: { type: 'string', description: 'API authentication token' },
          category_slug: { type: 'string', description: 'Filter by category slug' },
          tag_slug: { type: 'string', description: 'Filter by tag slug' },
          locale: { type: 'string', description: 'Locale code (e.g., en, es, fr-CA)' },
        },
      },
      response: {
        200: {
          type: 'string',
          description: 'XML Sitemap',
        },
      },
    },
  }, async (request, reply) => {
    const query = feedQuerySchema.parse(request.query);
    const organizationId = request.organization!.id;

    const sitemap = await feedsService.getSitemap(organizationId, {
      categorySlug: query.category_slug,
      tagSlug: query.tag_slug,
      locale: query.locale,
    });

    return reply
      .header('Content-Type', 'application/xml; charset=utf-8')
      .header('Cache-Control', 'public, max-age=300')
      .send(sitemap);
  });
}
