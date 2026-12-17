import type { FastifyInstance } from 'fastify';
import { adminAuth } from '../../shared/middleware/admin-auth.js';
import { getOverview } from './overview.service.js';

/** GET /v2/admin/overview/: content counts and recent changes for the dashboard */
export async function overviewRoutes(fastify: FastifyInstance): Promise<void> {
  fastify.get(
    '/',
    {
      preHandler: adminAuth(),
      schema: { tags: ['Admin'], summary: 'Environment overview: content counts and recent changes' },
    },
    async (request) => ({ data: await getOverview(request.user!.organizationId) })
  );
}
