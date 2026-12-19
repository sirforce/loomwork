/**
 * Content workflow (spec 015, identities from spec 051): a definition is an ordered list of stages; an instance
 * is one item moving through them. People are Admin UI users, known here only as stored actors.
 */
import { z } from 'zod';
import type { WorkflowAction } from '@prisma/client';
import type { ActorRole } from '../../shared/actor/index.js';

export const ROLES = ['OWNER', 'ADMIN', 'EDITOR', 'VIEWER'] as const;
/** What a person can do at a stage. `cancel` and `reassign` are not stage actions: their own rules apply. */
export const STAGE_ACTIONS = ['submit', 'approve', 'reject', 'request_changes'] as const;
export const ACTIONS = [...STAGE_ACTIONS, 'skip', 'cancel'] as const;
export type ActionName = (typeof ACTIONS)[number];

export const MAX_WORKFLOWS = 100;
export const MAX_STAGES = 20;

export interface StageAction {
  action: WorkflowAction;
  nextStageId?: string | null | undefined;
  label?: string | undefined;
  requireComment?: boolean | undefined;
}

export interface WorkflowStage {
  id: string;
  name: string;
  description?: string | undefined;
  order: number;
  assignableRoles: ActorRole[];
  autoAssignRole?: ActorRole | undefined;
  /** Admin UI user ids */
  specificAssignees?: string[] | undefined;
  actions: StageAction[];
  canSkip: boolean;
  skipRoles?: ActorRole[] | undefined;
  requireComment: boolean;
  notifyOnEntry: boolean;
  notifyAssignees: boolean;
  isFinal: boolean;
}

const role = z.enum(ROLES);
const stageId = z.string().regex(/^[a-z0-9][a-z0-9_-]{0,49}$/, 'lowercase letters, digits, - and _ (at most 50)');
const userId = z.string().regex(/^[A-Za-z0-9_-]{1,64}$/);
const text = (max: number) => z.string().trim().min(1).max(max);

const stageActionSchema = z
  .object({
    action: z.string().transform((v) => v.toLowerCase()).pipe(z.enum(STAGE_ACTIONS)),
    next_stage_id: stageId.nullish(),
    label: text(60).optional(),
    require_comment: z.boolean().optional(),
  })
  .strict();

const stageSchema = z
  .object({
    id: stageId,
    name: text(100),
    description: z.string().trim().max(500).optional(),
    order: z.number().int().min(0).max(1000),
    assignable_roles: z.array(role).max(4).default([]),
    auto_assign_role: role.optional(),
    specific_assignees: z.array(userId).max(50).optional(),
    actions: z.array(stageActionSchema).min(1).max(8),
    can_skip: z.boolean().optional(),
    skip_roles: z.array(role).max(4).optional(),
    require_comment: z.boolean().optional(),
    notify_on_entry: z.boolean().optional(),
    notify_assignees: z.boolean().optional(),
    is_final: z.boolean().optional(),
  })
  .strict();

const contentTypes = z.array(z.enum(['page', 'post', 'collection_item'])).min(1).max(3);

function checkStages(stages: z.infer<typeof stageSchema>[], ctx: z.RefinementCtx): void {
  const ids = new Set<string>();
  const orders = new Set<number>();
  for (const [i, s] of stages.entries()) {
    if (ids.has(s.id)) ctx.addIssue({ code: 'custom', path: ['stages', i, 'id'], message: `stage id "${s.id}" is used twice` });
    if (orders.has(s.order)) ctx.addIssue({ code: 'custom', path: ['stages', i, 'order'], message: `order ${s.order} is used twice` });
    ids.add(s.id);
    orders.add(s.order);
    if (s.assignable_roles.length === 0 && !(s.specific_assignees?.length)) {
      ctx.addIssue({ code: 'custom', path: ['stages', i], message: 'a stage needs assignable_roles or specific_assignees' });
    }
    if (new Set(s.actions.map((a) => a.action)).size !== s.actions.length) {
      ctx.addIssue({ code: 'custom', path: ['stages', i, 'actions'], message: 'each action may appear once per stage' });
    }
  }
  for (const [i, s] of stages.entries()) {
    for (const [j, a] of s.actions.entries()) {
      if (a.next_stage_id && !ids.has(a.next_stage_id)) {
        ctx.addIssue({ code: 'custom', path: ['stages', i, 'actions', j, 'next_stage_id'], message: `no stage "${a.next_stage_id}"` });
      }
    }
  }
}

export const createWorkflowSchema = z
  .object({
    name: text(100),
    description: z.string().trim().max(500).optional(),
    content_types: contentTypes,
    is_default: z.boolean().optional(),
    stages: z.array(stageSchema).min(1).max(MAX_STAGES),
  })
  .strict()
  .superRefine((v, ctx) => checkStages(v.stages, ctx));

export const updateWorkflowSchema = z
  .object({
    name: text(100).optional(),
    description: z.string().trim().max(500).nullable().optional(),
    content_types: contentTypes.optional(),
    is_default: z.boolean().optional(),
    is_active: z.boolean().optional(),
    stages: z.array(stageSchema).min(1).max(MAX_STAGES).optional(),
  })
  .strict()
  .superRefine((v, ctx) => v.stages && checkStages(v.stages, ctx));

export const startWorkflowSchema = z.object({ workflow_id: z.string().min(1).max(64).optional() }).strict();

export const actionSchema = z
  .object({
    action: z.enum(['submit', 'approve', 'reject', 'request_changes', 'skip']),
    /** The stage the person was looking at. When the item is no longer there, the action is refused (409). */
    stage_id: stageId.optional(),
    /** Approve although the item was edited after it reached this stage */
    acknowledge_changes: z.boolean().optional(),
    comment: z.string().trim().max(2000).optional(),
  })
  .strict();

export const reassignSchema = z
  .object({
    assign_to_user_id: userId,
    /** Added by the Admin UI proxy after it has checked the person is a member of the environment */
    assign_to_email: z.string().email().max(254).optional(),
    comment: z.string().trim().max(2000).optional(),
  })
  .strict();

export const notifySchema = z
  .object({
    /** Who to tell. People are known to the Admin UI; a caller resolves a role to addresses before it calls. */
    emails: z.array(z.string().trim().toLowerCase().email().max(254)).min(1).max(20),
    message: z.string().trim().max(500).optional(),
  })
  .strict();

export const cancelSchema = z.object({ comment: z.string().trim().max(2000).optional() }).strict();

export const listWorkflowsQuery = z.object({
  content_type: z.enum(['page', 'post', 'collection_item']).optional(),
  is_active: z.enum(['true', 'false']).optional(),
});

export const assignmentsQuery = z.object({
  content_type: z.enum(['page', 'post', 'collection_item']).optional(),
  page: z.coerce.number().int().min(1).max(10_000).default(1),
  page_size: z.coerce.number().int().min(1).max(100).default(20),
});

export type CreateWorkflowInput = z.infer<typeof createWorkflowSchema>;
export type UpdateWorkflowInput = z.infer<typeof updateWorkflowSchema>;
export type StageInput = z.infer<typeof stageSchema>;
export type PerformActionInput = { action: ActionName; stage_id?: string | undefined; acknowledge_changes?: boolean | undefined; comment?: string | undefined };
export type ReassignInput = z.infer<typeof reassignSchema>;
export type StartWorkflowInput = z.infer<typeof startWorkflowSchema>;

export interface ActorView {
  type: string;
  id: string;
  email?: string;
  label?: string;
}

export interface WorkflowStageResponse {
  id: string;
  name: string;
  description?: string | undefined;
  order: number;
  assignable_roles: string[];
  auto_assign_role?: string | undefined;
  specific_assignees?: string[] | undefined;
  actions: { action: string; next_stage_id?: string | null | undefined; label?: string | undefined; require_comment?: boolean | undefined }[];
  can_skip: boolean;
  skip_roles?: string[] | undefined;
  require_comment: boolean;
  notify_on_entry: boolean;
  notify_assignees: boolean;
  is_final: boolean;
}

export interface WorkflowDefinitionResponse {
  id: string;
  name: string;
  description: string | null;
  content_types: string[];
  is_default: boolean;
  is_active: boolean;
  stages: WorkflowStageResponse[];
  created_at: string;
  updated_at: string;
}

export interface AvailableActionResponse {
  action: string;
  label?: string | undefined;
  next_stage?: string | undefined;
  requires_comment?: boolean | undefined;
}

export interface WorkflowHistoryResponse {
  from_stage: string | null;
  to_stage: string;
  action: string;
  actor: ActorView;
  comment: string | null;
  timestamp: string;
}

export interface WorkflowInstanceResponse {
  id: string;
  content: { type: string; id: string };
  workflow: { id: string; name: string };
  current_stage: { id: string; name: string; entered_at: string };
  status: string;
  assigned_to: { id: string; email?: string } | null;
  assigned_to_role: string | null;
  started_by: ActorView;
  started_at: string;
  completed_at: string | null;
  /** What the stage offers. Whether the caller may take them is decided when they try. */
  available_actions: AvailableActionResponse[];
  history?: WorkflowHistoryResponse[] | undefined;
}

export interface ActionResultResponse {
  id: string;
  previous_stage: string | null;
  current_stage: { id: string; name: string } | null;
  status: string;
  action_taken: string;
  /** True when the approval published the item */
  published: boolean;
  /** Set when the review was approved but the item could not be published: publish it from the editor */
  publish_error?: string;
}

export interface MyAssignmentResponse {
  id: string;
  content: { type: string; id: string; title: string };
  workflow: { id: string; name: string };
  current_stage: { id: string; name: string };
  status: string;
  assigned_to: { id: string; email?: string } | null;
  assigned_to_role: string | null;
  waiting_since: string;
  available_actions: string[];
}
