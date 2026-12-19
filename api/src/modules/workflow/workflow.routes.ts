/**
 * Workflow routes (spec 015; authentication and roles from spec 051).
 *
 * Every route needs a write key: workflow state is unpublished information, so a read key never sees it. The
 * Admin UI proxy calls with the environment's write key and names the signed-in person; the minimum role for
 * each route is checked here from that signed role, and again by the proxy before it calls.
 */
import './workflow.docs.js';
import type { FastifyInstance } from 'fastify';
import { adminAuth } from '../../shared/middleware/admin-auth.js';
import { actorWith, parsed } from '../../shared/actor/route.js';
import { ApiError } from '../../shared/errors/index.js';
import { parseContentType } from '../content/by-id.js';
import { workflowService } from './workflow.service.js';
import {
  actionSchema,
  assignmentsQuery,
  cancelSchema,
  notifySchema,
  createWorkflowSchema,
  listWorkflowsQuery,
  reassignSchema,
  startWorkflowSchema,
  updateWorkflowSchema,
} from './workflow.types.js';

type ContentParams = { contentType: string; contentId: string };
type IdParams = { workflowId: string };

const CONTENT_TO_DB = { page: 'PAGE', post: 'POST', collection_item: 'COLLECTION_ITEM' } as const;
const security = [{ bearerAuth: [] }];
const tags = ['Workflow'];
const contentParams = {
  type: 'object',
  required: ['contentType', 'contentId'],
  properties: { contentType: { type: 'string', enum: ['page', 'post', 'collection_item'] }, contentId: { type: 'string' } },
} as const;
const idParams = { type: 'object', required: ['workflowId'], properties: { workflowId: { type: 'string' } } } as const;
const anyObject = { type: 'object', additionalProperties: true } as const;

export async function workflowDefinitionRoutes(fastify: FastifyInstance): Promise<void> {
  const preHandler = adminAuth();

  fastify.post('/', {
    preHandler,
    schema: { tags, summary: 'Create a workflow', description: 'Admin role. Stages are ordered by `order`; each lists who may act and what they can do.', security, body: anyObject },
  }, async (request, reply) => {
    actorWith(request, 'ADMIN', 'changing workflows');
    const workflow = await workflowService.createWorkflow(request.organization!.id, parsed(createWorkflowSchema, request.body));
    return reply.status(201).send({ data: workflow });
  });

  fastify.get('/', {
    preHandler,
    schema: {
      tags, summary: 'List workflows', security,
      querystring: { type: 'object', properties: { content_type: { type: 'string', enum: ['page', 'post', 'collection_item'] }, is_active: { type: 'string', enum: ['true', 'false'] } } },
    },
  }, async (request) => {
    actorWith(request, 'VIEWER', 'reading workflows');
    const query = parsed(listWorkflowsQuery, request.query, 'query');
    const workflows = await workflowService.listWorkflows(request.organization!.id, {
      contentType: query.content_type ? CONTENT_TO_DB[query.content_type] : undefined,
      isActive: query.is_active === undefined ? undefined : query.is_active === 'true',
    });
    return { data: workflows, meta: { count: workflows.length } };
  });

  fastify.get('/my-assignments/', {
    preHandler,
    schema: {
      tags, summary: 'Items waiting for the caller',
      description: 'Items assigned to the signed-in person, to their role, or open to their role at the current stage. A write key with no person sees every item in progress.',
      security,
      querystring: { type: 'object', properties: { content_type: { type: 'string', enum: ['page', 'post', 'collection_item'] }, page: { type: 'integer', minimum: 1 }, page_size: { type: 'integer', minimum: 1, maximum: 100 } } },
    },
  }, async (request) => {
    const actor = actorWith(request, 'VIEWER', 'reading workflows');
    const query = parsed(assignmentsQuery, request.query, 'query');
    const { assignments, total } = await workflowService.getMyAssignments(request.organization!.id, actor, {
      contentType: query.content_type ? CONTENT_TO_DB[query.content_type] : undefined,
      page: query.page,
      pageSize: query.page_size,
    });
    const pages = Math.ceil(total / query.page_size);
    return { data: assignments, meta: { count: total, previous_page: query.page > 1 ? query.page - 1 : null, next_page: query.page < pages ? query.page + 1 : null } };
  });

  fastify.get<{ Params: IdParams }>('/:workflowId/', { preHandler, schema: { tags, summary: 'Get a workflow', security, params: idParams } }, async (request) => {
    actorWith(request, 'VIEWER', 'reading workflows');
    return { data: await workflowService.getWorkflow(request.organization!.id, request.params.workflowId) };
  });

  fastify.patch<{ Params: IdParams }>('/:workflowId/', {
    preHandler,
    schema: { tags, summary: 'Change a workflow', description: 'Admin role. A stage that items are waiting at cannot be removed (409).', security, params: idParams, body: anyObject },
  }, async (request) => {
    actorWith(request, 'ADMIN', 'changing workflows');
    return { data: await workflowService.updateWorkflow(request.organization!.id, request.params.workflowId, parsed(updateWorkflowSchema, request.body)) };
  });

  fastify.delete<{ Params: IdParams }>('/:workflowId/', {
    preHandler,
    schema: { tags, summary: 'Delete a workflow', description: 'Admin role. Only a workflow that was never used can be deleted (409 otherwise): set `is_active` to false instead.', security, params: idParams },
  }, async (request, reply) => {
    actorWith(request, 'ADMIN', 'changing workflows');
    await workflowService.deleteWorkflow(request.organization!.id, request.params.workflowId);
    return reply.status(204).send();
  });
}

export async function contentWorkflowRoutes(fastify: FastifyInstance): Promise<void> {
  const preHandler = adminAuth();
  const base = '/:contentType/:contentId/workflow';

  fastify.get<{ Params: ContentParams }>(`${base}/`, {
    preHandler,
    schema: { tags, summary: "An item's workflow", description: 'The latest workflow of the item, in progress or finished, with its history. 404 when it has none.', security, params: contentParams },
  }, async (request) => {
    actorWith(request, 'VIEWER', 'reading workflows');
    const { contentType, contentId } = request.params;
    return { data: await workflowService.getWorkflowStatus(request.organization!.id, parseContentType(contentType), contentId) };
  });

  fastify.post<{ Params: ContentParams }>(`${base}/start/`, {
    preHandler,
    schema: { tags, summary: 'Send an item for review', description: 'Editor role. Uses the default workflow for the kind of content unless `workflow_id` is given. 409 when one is already in progress.', security, params: contentParams, body: anyObject },
  }, async (request, reply) => {
    const actor = actorWith(request, 'EDITOR', 'sending content for review');
    const { contentType, contentId } = request.params;
    const instance = await workflowService.startWorkflow(request.organization!.id, parseContentType(contentType), contentId, actor, parsed(startWorkflowSchema, request.body), request.log);
    return reply.status(201).send({ data: instance });
  });

  fastify.post<{ Params: ContentParams }>(`${base}/action/`, {
    preHandler,
    schema: {
      tags, summary: 'Act on an item in review',
      description: '`submit`, `approve`, `reject`, `request_changes` or `skip`. Editor role and the rules of the current stage. Approving the last stage publishes the item. `stage_id` (the stage you are looking at; required for a person) refuses the action with 409 when someone else has already moved the item on. An approval is refused with 409 `CONTENT_CHANGED` when the item was edited after it reached the stage, unless `acknowledge_changes` is true.',
      security, params: contentParams, body: anyObject,
    },
  }, async (request) => {
    const actor = actorWith(request, 'EDITOR', 'acting on a workflow');
    const { contentType, contentId } = request.params;
    const input = parsed(actionSchema, request.body);
    // A person acts on what they were looking at. A key acting on its own may act on wherever the item is.
    if (actor.type === 'admin_user' && !input.stage_id) throw ApiError.badRequest('stage_id is required: the stage you are acting on');
    return { data: await workflowService.performAction(request.organization!.id, parseContentType(contentType), contentId, actor, input, request.log) };
  });

  fastify.post<{ Params: ContentParams }>(`${base}/reassign/`, {
    preHandler,
    schema: { tags, summary: 'Assign an item in review to a person', description: 'Admin role. `assign_to_user_id` is an Admin UI user id.', security, params: contentParams, body: anyObject },
  }, async (request) => {
    const actor = actorWith(request, 'ADMIN', 'reassigning a workflow');
    const { contentType, contentId } = request.params;
    return { data: await workflowService.reassign(request.organization!.id, parseContentType(contentType), contentId, actor, parsed(reassignSchema, request.body), request.log) };
  });

  fastify.post<{ Params: ContentParams }>(`${base}/notify/`, {
    preHandler,
    config: { rateLimit: { max: 30, timeWindow: 10 * 60_000 } },
    schema: {
      tags, summary: 'Tell people an item is waiting for review',
      description: 'Editor role. `{ emails, message? }`: up to 20 addresses each get a plain-text mail naming the item, its workflow and stage. The API does not know who holds a role or the address of a stage\'s named people, so the caller names them (the Admin UI accepts only members who can act). The author is mailed automatically when changes are requested, and a person an Admin reassigns the item to. An environment sends at most 100 review mails an hour (429 after that). Needs email configured (`RESEND_API_KEY`, `FORMS_FROM`).',
      security, params: contentParams, body: anyObject,
    },
  }, async (request) => {
    const actor = actorWith(request, 'EDITOR', 'sending review mail');
    const { contentType, contentId } = request.params;
    return { data: await workflowService.notifyReviewers(request.organization!.id, parseContentType(contentType), contentId, actor, parsed(notifySchema, request.body)) };
  });

  fastify.post<{ Params: ContentParams }>(`${base}/cancel/`, {
    preHandler,
    schema: { tags, summary: 'Cancel a workflow in progress', description: 'The person who started it, or an Admin.', security, params: contentParams, body: anyObject },
  }, async (request) => {
    const actor = actorWith(request, 'EDITOR', 'cancelling a workflow');
    const { contentType, contentId } = request.params;
    const body = parsed(cancelSchema, request.body);
    return { data: await workflowService.cancelWorkflow(request.organization!.id, parseContentType(contentType), contentId, actor, body.comment, request.log) };
  });
}
