import type { ContentType, WorkflowAction, WorkflowStatus, UserRole } from '@prisma/client';

// =============================================================================
// Stage Configuration Types
// =============================================================================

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

  // Who can act on this stage
  assignableRoles: UserRole[];
  autoAssignRole?: UserRole | undefined;
  specificAssignees?: string[] | undefined;

  // Actions available
  actions: StageAction[];

  // Conditions
  canSkip: boolean;
  skipRoles?: UserRole[] | undefined;
  requireComment: boolean;

  // Notifications
  notifyOnEntry: boolean;
  notifyAssignees: boolean;

  // Is this the final stage before publish?
  isFinal: boolean;
}

// =============================================================================
// API Input Types
// =============================================================================

export interface CreateWorkflowInput {
  name: string;
  description?: string | undefined;
  content_types: ('page' | 'post' | 'collection_item')[];
  is_default?: boolean | undefined;
  stages: CreateWorkflowStageInput[];
}

export interface CreateWorkflowStageInput {
  id: string;
  name: string;
  description?: string | undefined;
  order: number;
  assignable_roles: ('OWNER' | 'ADMIN' | 'EDITOR' | 'VIEWER')[];
  auto_assign_role?: 'OWNER' | 'ADMIN' | 'EDITOR' | 'VIEWER' | undefined;
  specific_assignees?: string[] | undefined;
  actions: CreateStageActionInput[];
  can_skip?: boolean | undefined;
  skip_roles?: ('OWNER' | 'ADMIN' | 'EDITOR' | 'VIEWER')[] | undefined;
  require_comment?: boolean | undefined;
  notify_on_entry?: boolean | undefined;
  notify_assignees?: boolean | undefined;
  is_final?: boolean | undefined;
}

export interface CreateStageActionInput {
  action: 'SUBMIT' | 'APPROVE' | 'REJECT' | 'REQUEST_CHANGES' | 'SKIP' | 'REASSIGN' | 'CANCEL';
  next_stage_id?: string | undefined;
  label?: string | undefined;
  require_comment?: boolean | undefined;
}

export interface UpdateWorkflowInput {
  name?: string | undefined;
  description?: string | undefined;
  content_types?: ('page' | 'post' | 'collection_item')[] | undefined;
  is_default?: boolean | undefined;
  is_active?: boolean | undefined;
  stages?: CreateWorkflowStageInput[] | undefined;
}

export interface PerformActionInput {
  action: 'submit' | 'approve' | 'reject' | 'request_changes' | 'skip' | 'cancel';
  comment?: string | undefined;
}

export interface ReassignInput {
  assign_to_user_id: string;
  comment?: string | undefined;
}

export interface StartWorkflowInput {
  workflow_id?: string | undefined;
}

// =============================================================================
// API Response Types
// =============================================================================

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

export interface WorkflowStageResponse {
  id: string;
  name: string;
  description?: string | undefined;
  order: number;
  assignable_roles?: string[] | undefined;
  auto_assign_role?: string | undefined;
  specific_assignees?: string[] | undefined;
  actions?: ActionResponse[] | undefined;
  can_skip?: boolean | undefined;
  skip_roles?: string[] | undefined;
  require_comment?: boolean | undefined;
  notify_on_entry?: boolean | undefined;
  notify_assignees?: boolean | undefined;
  is_final?: boolean | undefined;
}

export interface ActionResponse {
  action: string;
  next_stage_id?: string | null | undefined;
  label?: string | undefined;
  require_comment?: boolean | undefined;
}

export interface WorkflowInstanceResponse {
  id: string;
  workflow: {
    id: string;
    name: string;
  };
  current_stage: {
    id: string;
    name: string;
    entered_at?: string;
  };
  status: string;
  assigned_to: {
    id: string;
    name: string;
    email: string;
  } | null;
  available_actions: AvailableActionResponse[];
  history?: WorkflowHistoryResponse[] | undefined;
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
  actor: {
    id: string;
    name: string;
  };
  comment: string | null;
  timestamp: string;
}

export interface ActionResultResponse {
  id: string;
  previous_stage: string | null;
  current_stage: {
    id: string;
    name: string;
  } | null;
  status: string;
  action_taken: string;
}

export interface MyAssignmentResponse {
  id: string;
  content: {
    type: string;
    id: string;
    title: string;
  };
  workflow: {
    id: string;
    name: string;
  };
  current_stage: {
    id: string;
    name: string;
  };
  status: string;
  waiting_since: string;
  available_actions: string[];
}

// =============================================================================
// List Options
// =============================================================================

export interface ListWorkflowsOptions {
  contentType?: ContentType | undefined;
  isActive?: boolean | undefined;
}

export interface ListAssignmentsOptions {
  status?: WorkflowStatus | undefined;
  contentType?: ContentType | undefined;
  page?: number | undefined;
  pageSize?: number | undefined;
}
