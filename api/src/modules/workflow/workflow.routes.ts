import type { FastifyInstance } from 'fastify';
import { workflowService } from './workflow.service.js';
import type { ContentType, WorkflowStatus } from '@prisma/client';
import type {
  CreateWorkflowInput,
  UpdateWorkflowInput,
  PerformActionInput,
  ReassignInput,
  StartWorkflowInput,
} from './workflow.types.js';

// =============================================================================
// Request Types
// =============================================================================

interface ContentParams {
  contentType: string;
  contentId: string;
}

interface WorkflowParams {
  workflowId: string;
}

interface ListWorkflowsQuery {
  content_type?: string;
  is_active?: string;
}

interface ListAssignmentsQuery {
  status?: string;
  content_type?: string;
  page?: string;
}

// =============================================================================
// Helper Functions
// =============================================================================

function parseContentType(type: string): ContentType {
  const map: Record<string, ContentType> = {
    page: 'PAGE',
    pages: 'PAGE',
    post: 'POST',
    posts: 'POST',
    collection_item: 'COLLECTION_ITEM',
    collection_items: 'COLLECTION_ITEM',
  };
  const result = map[type.toLowerCase()];
  if (!result) {
    throw new Error(`Invalid content type: ${type}`);
  }
  return result;
}

function parseWorkflowStatus(status: string): WorkflowStatus {
  const map: Record<string, WorkflowStatus> = {
    in_progress: 'IN_PROGRESS',
    approved: 'APPROVED',
    rejected: 'REJECTED',
    cancelled: 'CANCELLED',
  };
  const result = map[status.toLowerCase()];
  if (!result) {
    throw new Error(`Invalid workflow status: ${status}`);
  }
  return result;
}

// =============================================================================
// Route Registration
// =============================================================================

export async function workflowRoutes(fastify: FastifyInstance): Promise<void> {
  // =============================================================================
  // Workflow Definition Routes
  // =============================================================================

  /**
   * List workflow definitions
   */
  fastify.get<{ Querystring: ListWorkflowsQuery }>(
    '/v2/workflows/',
    async (
      request,
      reply
    ) => {
      const { organization } = request;
      const { content_type, is_active } = request.query;

      const options: { contentType?: ContentType; isActive?: boolean } = {};
      if (content_type) {
        options.contentType = parseContentType(content_type);
      }
      if (is_active !== undefined) {
        options.isActive = is_active === 'true';
      }

      const workflows = await workflowService.listWorkflows(organization!.id, options);

      return reply.send({ data: workflows });
    }
  );

  /**
   * Get a workflow definition
   */
  fastify.get<{ Params: WorkflowParams }>(
    '/v2/workflows/:workflowId/',
    async (request, reply) => {
      const { organization } = request;
      const { workflowId } = request.params;

      const workflow = await workflowService.getWorkflow(organization!.id, workflowId);

      if (!workflow) {
        return reply.status(404).send({
          error: 'Workflow not found',
        });
      }

      return reply.send({ data: workflow });
    }
  );

  /**
   * Create a workflow definition
   */
  fastify.post<{ Body: CreateWorkflowInput }>(
    '/v2/workflows/',
    async (request, reply) => {
      const { organization, user } = request;

      // Require write token or authenticated user
      if (!user && !request.writeToken) {
        return reply.status(401).send({ error: 'Write access required' });
      }

      const workflow = await workflowService.createWorkflow(organization!.id, request.body);

      return reply.status(201).send({ data: workflow });
    }
  );

  /**
   * Update a workflow definition
   */
  fastify.patch<{
        Params: WorkflowParams;
        Body: UpdateWorkflowInput;
      }>(
    '/v2/workflows/:workflowId/',
    async (
      request,
      reply
    ) => {
      const { organization, user } = request;
      const { workflowId } = request.params;

      if (!user && !request.writeToken) {
        return reply.status(401).send({ error: 'Write access required' });
      }

      const workflow = await workflowService.updateWorkflow(
        organization!.id,
        workflowId,
        request.body
      );

      return reply.send({ data: workflow });
    }
  );

  /**
   * Delete a workflow definition
   */
  fastify.delete<{ Params: WorkflowParams }>(
    '/v2/workflows/:workflowId/',
    async (request, reply) => {
      const { organization, user } = request;
      const { workflowId } = request.params;

      if (!user && !request.writeToken) {
        return reply.status(401).send({ error: 'Write access required' });
      }

      await workflowService.deleteWorkflow(organization!.id, workflowId);

      return reply.status(204).send();
    }
  );

  // =============================================================================
  // Workflow Instance Routes
  // =============================================================================

  /**
   * Start a workflow for content
   */
  fastify.post<{
        Params: ContentParams;
        Body: StartWorkflowInput;
      }>(
    '/v2/content/:contentType/:contentId/workflow/start/',
    async (
      request,
      reply
    ) => {
      const { organization, user } = request;
      const { contentType, contentId } = request.params;

      if (!user) {
        return reply.status(401).send({ error: 'User authentication required' });
      }

      const instance = await workflowService.startWorkflow(
        organization!.id,
        parseContentType(contentType),
        contentId,
        user.id,
        request.body || {}
      );

      return reply.status(201).send({ data: instance });
    }
  );

  /**
   * Get workflow status for content
   */
  fastify.get<{ Params: ContentParams }>(
    '/v2/content/:contentType/:contentId/workflow/',
    async (request, reply) => {
      const { organization } = request;
      const { contentType, contentId } = request.params;

      const instance = await workflowService.getWorkflowStatus(
        organization!.id,
        parseContentType(contentType),
        contentId
      );

      if (!instance) {
        return reply.status(404).send({
          error: 'No workflow found for this content',
        });
      }

      return reply.send({ data: instance });
    }
  );

  /**
   * Perform an action on a workflow
   */
  fastify.post<{
        Params: ContentParams;
        Body: PerformActionInput;
      }>(
    '/v2/content/:contentType/:contentId/workflow/action/',
    async (
      request,
      reply
    ) => {
      const { organization, user } = request;
      const { contentType, contentId } = request.params;

      if (!user) {
        return reply.status(401).send({ error: 'User authentication required' });
      }

      const result = await workflowService.performAction(
        organization!.id,
        parseContentType(contentType),
        contentId,
        user.id,
        request.body
      );

      return reply.status(202).send({ data: result });
    }
  );

  /**
   * Reassign workflow to a different user
   */
  fastify.post<{
        Params: ContentParams;
        Body: ReassignInput;
      }>(
    '/v2/content/:contentType/:contentId/workflow/reassign/',
    async (
      request,
      reply
    ) => {
      const { organization, user } = request;
      const { contentType, contentId } = request.params;

      if (!user) {
        return reply.status(401).send({ error: 'User authentication required' });
      }

      const instance = await workflowService.reassign(
        organization!.id,
        parseContentType(contentType),
        contentId,
        user.id,
        request.body
      );

      return reply.status(202).send({ data: instance });
    }
  );

  /**
   * Cancel a workflow
   */
  fastify.post<{
        Params: ContentParams;
        Body: { comment?: string };
      }>(
    '/v2/content/:contentType/:contentId/workflow/cancel/',
    async (
      request,
      reply
    ) => {
      const { organization, user } = request;
      const { contentType, contentId } = request.params;

      if (!user) {
        return reply.status(401).send({ error: 'User authentication required' });
      }

      const result = await workflowService.cancelWorkflow(
        organization!.id,
        parseContentType(contentType),
        contentId,
        user.id,
        request.body?.comment
      );

      return reply.status(202).send({ data: result });
    }
  );

  // =============================================================================
  // Assignment Routes
  // =============================================================================

  /**
   * Get my workflow assignments
   */
  fastify.get<{ Querystring: ListAssignmentsQuery }>(
    '/v2/workflows/my-assignments/',
    async (request, reply) => {
      const { organization, user } = request;
      const { status, content_type, page } = request.query;

      if (!user) {
        return reply.status(401).send({ error: 'User authentication required' });
      }

      const options: {
        status?: WorkflowStatus;
        contentType?: ContentType;
        page?: number;
      } = {};

      if (status) {
        options.status = parseWorkflowStatus(status);
      }
      if (content_type) {
        options.contentType = parseContentType(content_type);
      }
      if (page) {
        options.page = parseInt(page, 10);
      }

      const { assignments, total } = await workflowService.getMyAssignments(
        organization!.id,
        user.id,
        options
      );

      return reply.send({
        data: assignments,
        meta: { count: total },
      });
    }
  );
}
