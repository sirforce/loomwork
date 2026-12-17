import type { FastifyInstance } from 'fastify';
import { bulkService } from './bulk.service.js';
import type { ContentType, BulkOperationType, BulkOperationStatus } from '@prisma/client';
import type { CreateBulkOperationInput } from './bulk.types.js';

// =============================================================================
// Request Types
// =============================================================================

interface BulkParams {
  bulkId: string;
}

interface ListQuery {
  status?: string;
  operation?: string;
  content_type?: string;
  page?: string;
  page_size?: string;
}

// =============================================================================
// Helper Functions
// =============================================================================

function parseStatus(status: string): BulkOperationStatus | undefined {
  const map: Record<string, BulkOperationStatus> = {
    pending: 'PENDING',
    in_progress: 'IN_PROGRESS',
    completed: 'COMPLETED',
    failed: 'FAILED',
    cancelled: 'CANCELLED',
    partially_completed: 'PARTIALLY_COMPLETED',
  };
  return map[status.toLowerCase()];
}

function parseOperation(operation: string): BulkOperationType | undefined {
  return operation.toUpperCase() as BulkOperationType;
}

function parseContentType(type: string): ContentType | undefined {
  const map: Record<string, ContentType> = {
    page: 'PAGE',
    post: 'POST',
    collection_item: 'COLLECTION_ITEM',
  };
  return map[type.toLowerCase()];
}

// =============================================================================
// Route Registration
// =============================================================================

export async function bulkRoutes(fastify: FastifyInstance): Promise<void> {
  /**
   * Create a new bulk operation
   */
  fastify.post<{ Body: CreateBulkOperationInput }>(
    '/v2/bulk/',
    async (
      request,
      reply
    ) => {
      const { organization, user } = request;

      if (!user) {
        return reply.status(401).send({ error: 'User authentication required' });
      }

      const operation = await bulkService.createBulkOperation(
        organization!.id,
        user.id,
        request.body
      );

      return reply.status(202).send({ data: operation });
    }
  );

  /**
   * Get a bulk operation by ID
   */
  fastify.get<{ Params: BulkParams }>(
    '/v2/bulk/:bulkId/',
    async (request, reply) => {
      const { organization } = request;
      const { bulkId } = request.params;

      const operation = await bulkService.getBulkOperation(organization!.id, bulkId);

      if (!operation) {
        return reply.status(404).send({ error: 'Bulk operation not found' });
      }

      return reply.send({ data: operation });
    }
  );

  /**
   * List bulk operations
   */
  fastify.get<{ Querystring: ListQuery }>(
    '/v2/bulk/',
    async (request, reply) => {
      const { organization } = request;
      const { status, operation, content_type, page, page_size } = request.query;

      const options: {
        status?: BulkOperationStatus | undefined;
        operation?: BulkOperationType | undefined;
        contentType?: ContentType | undefined;
        page?: number;
        pageSize?: number;
      } = {};

      if (status) {
        options.status = parseStatus(status);
      }
      if (operation) {
        options.operation = parseOperation(operation);
      }
      if (content_type) {
        options.contentType = parseContentType(content_type);
      }
      if (page) {
        options.page = parseInt(page, 10);
      }
      if (page_size) {
        options.pageSize = parseInt(page_size, 10);
      }

      const { operations, total } = await bulkService.listBulkOperations(
        organization!.id,
        options
      );

      return reply.send({
        data: operations,
        meta: { count: total },
      });
    }
  );

  /**
   * Cancel a bulk operation
   */
  fastify.post<{ Params: BulkParams }>(
    '/v2/bulk/:bulkId/cancel/',
    async (request, reply) => {
      const { organization, user } = request;
      const { bulkId } = request.params;

      if (!user) {
        return reply.status(401).send({ error: 'User authentication required' });
      }

      const result = await bulkService.cancelBulkOperation(organization!.id, bulkId);

      return reply.send({ data: result });
    }
  );

  /**
   * Download export file
   */
  fastify.get<{ Params: BulkParams }>(
    '/v2/bulk/:bulkId/download/',
    async (request, reply) => {
      const { organization } = request;
      const { bulkId } = request.params;

      const operation = await bulkService.getBulkOperation(organization!.id, bulkId);

      if (!operation) {
        return reply.status(404).send({ error: 'Bulk operation not found' });
      }

      if (operation.operation !== 'export') {
        return reply.status(400).send({ error: 'Not an export operation' });
      }

      if (operation.status !== 'completed') {
        return reply.status(400).send({ error: 'Export not yet complete' });
      }

      if (!operation.download_url) {
        return reply.status(404).send({ error: 'Export file not available' });
      }

      // Redirect to download URL
      return reply.redirect(operation.download_url);
    }
  );
}
