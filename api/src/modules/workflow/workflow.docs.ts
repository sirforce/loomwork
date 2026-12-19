import { accepts, actor, bool, data, documentRoutes, int, list, nullable, obj, oneOf, page, str, time } from '../../shared/http/route-docs.js';
import { actionSchema, assignmentsQuery, cancelSchema, createWorkflowSchema, listWorkflowsQuery, notifySchema, reassignSchema, startWorkflowSchema, updateWorkflowSchema } from './workflow.types.js';

const role = oneOf('OWNER', 'ADMIN', 'EDITOR', 'VIEWER');
const stage = obj({
  id: str,
  name: str,
  'description?': str,
  order: int,
  assignable_roles: list(role),
  'auto_assign_role?': role,
  'specific_assignees?': list(str),
  actions: list(obj({ action: str, 'next_stage_id?': nullable(str), 'label?': str, 'require_comment?': bool })),
  can_skip: bool,
  'skip_roles?': list(role),
  require_comment: bool,
  notify_on_entry: bool,
  notify_assignees: bool,
  is_final: bool,
});
export const workflowShape = obj({
  id: str,
  name: str,
  description: nullable(str),
  content_types: list(oneOf('page', 'post', 'collection_item')),
  is_default: bool,
  is_active: bool,
  stages: list(stage),
  created_at: time,
  updated_at: time,
});
const history = obj({ from_stage: nullable(str), to_stage: str, action: str, actor, comment: nullable(str), timestamp: time });
export const reviewShape = obj(
  {
    id: str,
    content: obj({ type: oneOf('page', 'post', 'collection_item'), id: str }),
    workflow: obj({ id: str, name: str }),
    current_stage: obj({ id: str, name: str, entered_at: time }),
    status: oneOf('in_progress', 'changes_requested', 'approved', 'rejected', 'cancelled'),
    assigned_to: nullable(obj({ id: str, 'email?': str })),
    assigned_to_role: nullable(str),
    started_by: actor,
    started_at: time,
    completed_at: nullable(time),
    available_actions: list(obj({ action: str, 'label?': str, 'next_stage?': str, 'requires_comment?': bool })),
    'history?': list(history),
  },
  'A review in progress (or finished) for one item'
);

/** One row of "waiting for me" */
export const assignmentShape = obj({
  id: str,
  content: obj({ type: oneOf('page', 'post', 'collection_item'), id: str, title: str }),
  workflow: obj({ id: str, name: str }),
  current_stage: obj({ id: str, name: str }),
  status: oneOf('in_progress', 'changes_requested'),
  assigned_to: nullable(obj({ id: str, 'email?': str })),
  assigned_to_role: nullable(str),
  waiting_since: time,
  available_actions: list(str),
});

const status = oneOf('in_progress', 'changes_requested', 'approved', 'rejected', 'cancelled');
/** What an action (or a cancel) did */
export const actionResultShape = obj(
  {
    id: str,
    previous_stage: nullable(str),
    current_stage: nullable(obj({ id: str, name: str })),
    status,
    action_taken: str,
    published: { ...bool, description: 'True when the approval published the item' },
    'publish_error?': { ...str, description: 'Set when the review was approved but the item could not be published: publish it from the editor' },
  },
  'What an action did to a review'
);

documentRoutes({
  'POST /v2/workflows/': { body: accepts(createWorkflowSchema), response: { 201: data(workflowShape) } },
  'GET /v2/workflows/': { querystring: accepts(listWorkflowsQuery), response: { 200: obj({ data: list(workflowShape), meta: obj({ count: int }) }) } },
  'GET /v2/workflows/my-assignments/': { querystring: accepts(assignmentsQuery), response: { 200: page(assignmentShape) } },
  'GET /v2/workflows/:workflowId/': { response: { 200: data(workflowShape) } },
  'PATCH /v2/workflows/:workflowId/': { body: accepts(updateWorkflowSchema), response: { 200: data(workflowShape) } },
  'DELETE /v2/workflows/:workflowId/': { response: { 204: { type: 'null', description: 'Deleted' } } },
  'GET /v2/content/:contentType/:contentId/workflow/': { response: { 200: data(reviewShape) } },
  'POST /v2/content/:contentType/:contentId/workflow/start/': { body: accepts(startWorkflowSchema), response: { 201: data(reviewShape) } },
  'POST /v2/content/:contentType/:contentId/workflow/action/': { body: accepts(actionSchema), response: { 200: data(actionResultShape) } },
  'POST /v2/content/:contentType/:contentId/workflow/reassign/': { body: accepts(reassignSchema), response: { 200: data(reviewShape) } },
  'POST /v2/content/:contentType/:contentId/workflow/notify/': { body: accepts(notifySchema), response: { 200: data(obj({ sent: int })) } },
  'POST /v2/content/:contentType/:contentId/workflow/cancel/': { body: accepts(cancelSchema), response: { 200: data(actionResultShape) } },
});
