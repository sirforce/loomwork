import { syncRoutes } from '../sync/sync.routes.js';
import type { FastifyInstance } from 'fastify';
import { getConfig } from '../../config/index.js';
import { adminAuthRoutes } from './auth.routes.js';
import { adminTokenRoutes } from './tokens.routes.js';
import { organizationRoutes } from './organization.routes.js';
import { usersRoutes } from './users.routes.js';
import { pageTypesRoutes } from './page-types.routes.js';
import { adminCollectionsRoutes } from './collections.routes.js';
import { authorsRoutes } from './authors.routes.js';
import { adminLocalesRoutes } from './locales.routes.js';
import { webhooksRoutes } from '../webhooks/webhooks.routes.js';
import { overviewRoutes } from './overview.routes.js';
import { contentItemsRoutes } from './content-items.routes.js';
import { componentsRoutes } from '../content-model/components.routes.js';
import { contentReportRoutes } from '../content-model/validate.routes.js';
import { hooksRoutes } from '../hooks/hooks.routes.js';
import { transferRoutes } from '../transfer/index.js';
import { adminSeoRoutes, adminRedirectsRoutes } from '../seo/index.js';
import { shareCardRoutes } from '../share-cards/share-cards.routes.js';
import { visitorAccessRoutes } from '../visitor-access/visitor-access.routes.js';
import { importsRoutes } from '../blog-import/imports.routes.js';
import { docsAdminRoutes } from '../docs/docs.routes.js';
import { adminContentNotesRoutes } from '../notes/notes.routes.js';
import { requestShareCards } from '../share-cards/request.js';
import { adminFormsRoutes } from '../forms/index.js';
import { adminCommerceRoutes } from '../commerce/index.js';
import { auditRoutes } from '../audit/index.js';

/**
 * Admin module. JWT-only routes (auth, users, tokens, organization, locales, authors)
 * register only when LEGACY_ADMIN_AUTH=true. The Admin UI and clients use API keys
 * through adminAuth on the remaining routes.
 */
export async function adminModule(fastify: FastifyInstance): Promise<void> {
  if (getConfig().legacyAdminAuth) {
    await fastify.register(adminAuthRoutes, { prefix: '/auth' });
    await fastify.register(adminTokenRoutes, { prefix: '/tokens' });
    await fastify.register(organizationRoutes, { prefix: '/organization' });
    await fastify.register(adminLocalesRoutes, { prefix: '/locales' });
    await fastify.register(usersRoutes, { prefix: '/users' });
    await fastify.register(authorsRoutes, { prefix: '/authors' });
  }

  // Spec 070: a type's SEO settings (URL pattern, image field, description field) decide which items get a share
  // card and what it says, so a change to the content model asks for the cards to be brought up to date
  fastify.addHook('onResponse', async (request, reply) => {
    if (request.method === 'GET' || reply.statusCode >= 300) return;
    const route = request.routeOptions.url ?? '';
    if (!/^\/v2\/admin\/(page-types|collections|components)(\/|$)/.test(route)) return;
    // Who has a type open (spec 079 §6) changes no type: a heartbeat every ten seconds is not a reason to redraw
    if (/\/presence\//.test(route)) return;
    const organizationId = (request as { user?: { organizationId?: string } }).user?.organizationId;
    if (organizationId) void requestShareCards(organizationId);
  });

  // Content model: read keys may GET (clients and codegen); mutations need a write key
  await fastify.register(pageTypesRoutes, { prefix: '/page-types' });
  await fastify.register(adminCollectionsRoutes, { prefix: '/collections' });
  await fastify.register(componentsRoutes, { prefix: '/components' });

  // Everything else under /v2/admin needs a write key (or a JWT when legacy auth is on)
  await fastify.register(webhooksRoutes, { prefix: '/webhooks' });
  await fastify.register(adminFormsRoutes, { prefix: '/forms' });
  await fastify.register(adminCommerceRoutes, { prefix: '/commerce' });
  await fastify.register(overviewRoutes, { prefix: '/overview' });
  await fastify.register(contentItemsRoutes, { prefix: '/content-items' });
  await fastify.register(contentReportRoutes, { prefix: '/content-model' });
  await fastify.register(hooksRoutes, { prefix: '/hooks' });
  await fastify.register(transferRoutes);
  await fastify.register(syncRoutes); // Spec 078: copy and sync between environments
  await fastify.register(adminSeoRoutes, { prefix: '/seo' });
  await fastify.register(shareCardRoutes, { prefix: '/seo/share-cards' });
  await fastify.register(visitorAccessRoutes, { prefix: '/visitor-access' });
  await fastify.register(importsRoutes, { prefix: '/imports' });
  await fastify.register(docsAdminRoutes, { prefix: '/docs' });
  await fastify.register(adminContentNotesRoutes, { prefix: '/content-notes' });
  await fastify.register(adminRedirectsRoutes, { prefix: '/redirects' });
  await fastify.register(auditRoutes, { prefix: '/audit' });
}
