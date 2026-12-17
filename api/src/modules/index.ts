export * from './base.types.js';

// Module routes
import { internalRoutes } from './internal/index.js';
import { pagesRoutes } from './pages/index.js';
import { collectionsRoutes } from './collections/index.js';
import { postsRoutes, authorsRoutes, categoriesRoutes, tagsRoutes } from './posts/index.js';
import { mediaRoutes } from './media/index.js';
import { feedsRoutes } from './feeds/index.js';
import { versionsRoutes } from './versions/index.js';
import { schedulingRoutes, schedulesListRoutes } from './scheduling/index.js';
import { workflowRoutes } from './workflow/index.js';
import { previewRoutes } from './preview/index.js';
import { bulkRoutes } from './bulk/index.js';
import { adminModule } from './admin/index.js';
import { seoPublicRoutes } from './seo/index.js';
import { formsPublicRoutes } from './forms/index.js';
import { commercePublicRoutes } from './commerce/index.js';

import type { FastifyPluginAsync } from 'fastify';
import { API_PREFIX } from '../config/constants.js';

/**
 * Register all API modules
 */
export const registerModules: FastifyPluginAsync = async (fastify) => {
  // Workflow routes (registered at root because they have full /v2/ paths)
  await fastify.register(workflowRoutes);

  // Preview routes (registered at root because they have both /v2/ and /preview/ paths)
  await fastify.register(previewRoutes);

  // Bulk operations routes (registered at root because they have full /v2/ paths)
  await fastify.register(bulkRoutes);

  // Register v2 API routes
  await fastify.register(async (api) => {
    // Admin module (auth, token management)
    await api.register(adminModule, { prefix: '/admin' });

    // Internal provisioning for the Admin UI (spec 049; shared-secret auth)
    await api.register(internalRoutes, { prefix: '/internal' });

    // Content modules
    await api.register(pagesRoutes, { prefix: '/pages' });
    await api.register(versionsRoutes, { prefix: '/content' }); // Version history for all content types
    await api.register(schedulingRoutes, { prefix: '/content' }); // Content scheduling
    await api.register(collectionsRoutes, { prefix: '/content' });
    await api.register(schedulesListRoutes, { prefix: '/schedules' }); // List all schedules
    await api.register(postsRoutes, { prefix: '/posts' });
    await api.register(authorsRoutes, { prefix: '/authors' });
    await api.register(categoriesRoutes, { prefix: '/categories' });
    await api.register(tagsRoutes, { prefix: '/tags' });
    await api.register(mediaRoutes, { prefix: '/media' });
    await api.register(feedsRoutes, { prefix: '/feeds' });
    await api.register(seoPublicRoutes, { prefix: '/seo' }); // Spec 039: robots, llms, sitemaps, redirects
    await api.register(formsPublicRoutes, { prefix: '/forms' }); // Spec 052: contact and other forms
    await api.register(commercePublicRoutes, { prefix: '/commerce' }); // Spec 057: catalog, quote, checkout, orders

    // Placeholder route
    api.get('/', {
      schema: {
        tags: ['Health'],
        summary: 'API v2 root',
        description: 'Returns API v2 information',
        response: {
          200: {
            type: 'object',
            properties: {
              version: { type: 'string' },
              status: { type: 'string' },
            },
          },
        },
      },
    }, async () => {
      return {
        version: 'v2',
        status: 'ok',
      };
    });
  }, { prefix: API_PREFIX });
};
