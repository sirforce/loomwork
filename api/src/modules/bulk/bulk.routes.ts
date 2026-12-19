/**
 * Bulk operation routes (spec 017; authentication and roles from spec 051). All need a write key; the Admin UI
 * proxy names the signed-in person. Editors run operations; a bulk delete, and cancelling someone else's
 * operation, need the Admin role.
 */
import './bulk.docs.js';
import type { FastifyInstance } from 'fastify';
import { adminAuth } from '../../shared/middleware/admin-auth.js';
import { actorWith, parsed } from '../../shared/actor/route.js';
import { bulkService } from './bulk.service.js';
import { BULK_OPERATIONS, createBulkSchema, listBulkQuery } from './bulk.types.js';
import type { BulkOperationStatus, BulkOperationType, ContentType } from '@prisma/client';

const security = [{ bearerAuth: [] }];
const tags = ['Bulk operations'];
const idParams = { type: 'object', required: ['bulkId'], properties: { bulkId: { type: 'string' } } } as const;
const CONTENT_TO_DB: Record<string, ContentType> = { page: 'PAGE', post: 'POST', collection_item: 'COLLECTION_ITEM' };

export async function bulkRoutes(fastify: FastifyInstance): Promise<void> {
  const preHandler = adminAuth();

  fastify.post('/', {
    preHandler,
    schema: {
      tags, summary: 'Start a bulk operation',
      description: `One action on many items, run in the background: ${BULK_OPERATIONS.join(', ')}. Editor role; \`delete\`, \`hard_delete\` and \`export\` need Admin. \`update_fields\` saves a draft unless \`parameters.publish\` is true; \`hard_delete\` needs \`parameters.confirm: true\` and removes only items already in the trash; \`move_locale\` copies \`from_locale\` into \`to_locale\` and keeps the source; an \`export\` is fetched from \`…/download/\` when it has finished. Poll the operation for progress and per-item results.`,
      security, body: { type: 'object', additionalProperties: true },
    },
  }, async (request, reply) => {
    const actor = actorWith(request, 'EDITOR', 'bulk operations');
    const operation = await bulkService.createBulkOperation(request.organization!.id, actor, parsed(createBulkSchema, request.body));
    return reply.status(202).send({ data: operation });
  });

  fastify.get('/', {
    preHandler,
    schema: {
      tags, summary: 'List bulk operations', security,
      querystring: { type: 'object', properties: { status: { type: 'string' }, operation: { type: 'string' }, content_type: { type: 'string' }, page: { type: 'integer', minimum: 1 }, page_size: { type: 'integer', minimum: 1, maximum: 100 } } },
    },
  }, async (request) => {
    actorWith(request, 'VIEWER', 'reading bulk operations');
    const query = parsed(listBulkQuery, request.query, 'query');
    const { operations, total } = await bulkService.listBulkOperations(request.organization!.id, {
      status: query.status?.toUpperCase() as BulkOperationStatus | undefined,
      operation: query.operation?.toUpperCase() as BulkOperationType | undefined,
      contentType: query.content_type ? CONTENT_TO_DB[query.content_type] : undefined,
      page: query.page,
      pageSize: query.page_size,
    });
    const pages = Math.ceil(total / query.page_size);
    return { data: operations, meta: { count: total, previous_page: query.page > 1 ? query.page - 1 : null, next_page: query.page < pages ? query.page + 1 : null } };
  });

  fastify.get<{ Params: { bulkId: string } }>('/:bulkId/', { preHandler, schema: { tags, summary: 'Get a bulk operation, with per-item results', security, params: idParams } }, async (request) => {
    actorWith(request, 'VIEWER', 'reading bulk operations');
    return { data: await bulkService.getBulkOperation(request.organization!.id, request.params.bulkId) };
  });

  fastify.get<{ Params: { bulkId: string } }>('/:bulkId/download/', {
    preHandler,
    schema: { tags, summary: 'Download the package of an export operation', description: 'Admin role. The items the operation found, as a Loomwork package (JSON; media referenced, not embedded). 409 until the operation has finished.', security, params: idParams },
  }, async (request, reply) => {
    actorWith(request, 'ADMIN', 'exporting content');
    const pkg = await bulkService.exportDownload(request.organization!.id, request.params.bulkId);
    return reply.header('Content-Disposition', `attachment; filename="bulk-export-${request.params.bulkId}.json"`).send(pkg);
  });

  fastify.post<{ Params: { bulkId: string } }>('/:bulkId/cancel/', {
    preHandler,
    schema: { tags, summary: 'Cancel a bulk operation', description: 'Stops before the next item; items already processed stay as they are. The person who started it, or an Admin. 409 when it has finished.', security, params: idParams },
  }, async (request) => {
    const actor = actorWith(request, 'EDITOR', 'bulk operations');
    return { data: await bulkService.cancelBulkOperation(request.organization!.id, request.params.bulkId, actor) };
  });
}
