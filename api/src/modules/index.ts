export * from './base.types.js';

// Module routes
import { docsRoutes } from './docs/docs.routes.js';
import { internalRoutes } from './internal/index.js';
import { pagesRoutes } from './pages/index.js';
import { collectionsRoutes } from './collections/index.js';
import { postsRoutes, authorsRoutes, categoriesRoutes, tagsRoutes } from './posts/index.js';
import { mediaRoutes } from './media/index.js';
import { feedsRoutes } from './feeds/index.js';
import { versionsRoutes } from './versions/index.js';
import { schedulingRoutes, schedulesListRoutes } from './scheduling/index.js';
import { workflowDefinitionRoutes, contentWorkflowRoutes } from './workflow/index.js';
import { contentNotesRoutes } from './notes/notes.routes.js';
import { contentPresenceRoutes } from './presence/presence.routes.js';
import { contentDraftRoutes } from './versions/discard-draft.js';
import { contentValidateRoutes } from './content-model/validate.routes.js';
import { bulkRoutes } from './bulk/index.js';
import { contentPreviewRoutes, previewLinkRoutes, previewPublicRoutes } from './preview/index.js';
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
  // Spec 051: the public half of preview links (`/preview/:token…`); reviewers have no account
  await fastify.register(previewPublicRoutes);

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
    await api.register(contentWorkflowRoutes, { prefix: '/content' }); // Spec 051: an item's review workflow
    await api.register(contentPreviewRoutes, { prefix: '/content' }); // Spec 051: an item's preview links
  await api.register(contentNotesRoutes, { prefix: '/content' }); // Spec 071: an item's review notes
    await api.register(contentPresenceRoutes, { prefix: '/content' }); // Spec 076: who is editing, and the edit lock
    await api.register(contentValidateRoutes, { prefix: '/content' }); // Spec 079: check an item against its type
    await api.register(contentDraftRoutes, { prefix: '/content' }); // Discard the draft that waits over a live item
    await api.register(collectionsRoutes, { prefix: '/content' });
    await api.register(workflowDefinitionRoutes, { prefix: '/workflows' });
    await api.register(bulkRoutes, { prefix: '/bulk' });
    await api.register(previewLinkRoutes, { prefix: '/preview' });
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
    await api.register(docsRoutes, { prefix: '/docs' }); // Spec 075: versioned documentation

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
