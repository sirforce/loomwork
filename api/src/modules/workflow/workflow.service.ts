import { prisma } from '../../shared/database/client.js';
import { ApiError } from '../../shared/errors/index.js';
import type { ContentType, WorkflowAction, WorkflowStatus, UserRole } from '@prisma/client';
import type {
  CreateWorkflowInput,
  UpdateWorkflowInput,
  PerformActionInput,
  ReassignInput,
  StartWorkflowInput,
  WorkflowDefinitionResponse,
  WorkflowInstanceResponse,
  ActionResultResponse,
  MyAssignmentResponse,
  ListWorkflowsOptions,
  ListAssignmentsOptions,
  WorkflowStage,
  AvailableActionResponse,
  WorkflowHistoryResponse,
} from './workflow.types.js';

// =============================================================================
// Helper Functions
// =============================================================================

function contentTypeToDb(type: string): ContentType {
  const map: Record<string, ContentType> = {
    page: 'PAGE',
    post: 'POST',
    collection_item: 'COLLECTION_ITEM',
  };
  return map[type] || ('PAGE' as ContentType);
}

function contentTypeFromDb(type: ContentType): string {
  const map: Record<ContentType, string> = {
    PAGE: 'page',
    POST: 'post',
    COLLECTION_ITEM: 'collection_item',
  };
  return map[type];
}

function workflowStatusToApi(status: WorkflowStatus): string {
  return status.toLowerCase();
}

function actionToDb(action: string): WorkflowAction {
  const map: Record<string, WorkflowAction> = {
    submit: 'SUBMIT',
    approve: 'APPROVE',
    reject: 'REJECT',
    request_changes: 'REQUEST_CHANGES',
    skip: 'SKIP',
    reassign: 'REASSIGN',
    cancel: 'CANCEL',
  };
  return map[action] || ('SUBMIT' as WorkflowAction);
}

function actionToApi(action: WorkflowAction): string {
  return action.toLowerCase();
}

// =============================================================================
// Workflow Definition Service
// =============================================================================

export class WorkflowService {
  /**
   * Create a new workflow definition
   */
  async createWorkflow(
    organizationId: string,
    input: CreateWorkflowInput
  ): Promise<WorkflowDefinitionResponse> {
    // Validate stages
    if (!input.stages || input.stages.length === 0) {
      throw ApiError.badRequest('At least one stage is required');
    }

    // Convert content types to DB format
    const contentTypes = input.content_types.map(contentTypeToDb);

    // Convert stages to internal format
    const stages: WorkflowStage[] = input.stages.map((stage) => ({
      id: stage.id,
      name: stage.name,
      description: stage.description,
      order: stage.order,
      assignableRoles: stage.assignable_roles as UserRole[],
      autoAssignRole: stage.auto_assign_role as UserRole | undefined,
      specificAssignees: stage.specific_assignees,
      actions: stage.actions.map((a) => ({
        action: a.action as WorkflowAction,
        nextStageId: a.next_stage_id,
        label: a.label,
        requireComment: a.require_comment,
      })),
      canSkip: stage.can_skip ?? false,
      skipRoles: stage.skip_roles as UserRole[] | undefined,
      requireComment: stage.require_comment ?? false,
      notifyOnEntry: stage.notify_on_entry ?? false,
      notifyAssignees: stage.notify_assignees ?? false,
      isFinal: stage.is_final ?? false,
    }));

    // If this is default, unset other defaults for same content types
    if (input.is_default) {
      await prisma.workflowDefinition.updateMany({
        where: {
          organizationId,
          contentTypes: { hasSome: contentTypes },
          isDefault: true,
        },
        data: { isDefault: false },
      });
    }

    const workflow = await prisma.workflowDefinition.create({
      data: {
        organizationId,
        name: input.name,
        ...(input.description !== undefined && { description: input.description }),
        contentTypes,
        isDefault: input.is_default ?? false,
        stages: stages as unknown as object,
      },
    });

    return this.formatWorkflowResponse(workflow);
  }

  /**
   * Get a workflow definition by ID
   */
  async getWorkflow(
    organizationId: string,
    workflowId: string
  ): Promise<WorkflowDefinitionResponse | null> {
    const workflow = await prisma.workflowDefinition.findFirst({
      where: {
        id: workflowId,
        organizationId,
      },
    });

    if (!workflow) {
      return null;
    }

    return this.formatWorkflowResponse(workflow);
  }

  /**
   * List workflow definitions
   */
  async listWorkflows(
    organizationId: string,
    options: ListWorkflowsOptions = {}
  ): Promise<WorkflowDefinitionResponse[]> {
    const where: Record<string, unknown> = {
      organizationId,
    };

    if (options.contentType) {
      where.contentTypes = { has: options.contentType };
    }

    if (options.isActive !== undefined) {
      where.isActive = options.isActive;
    }

    const workflows = await prisma.workflowDefinition.findMany({
      where,
      orderBy: { name: 'asc' },
    });

    return workflows.map((w) => this.formatWorkflowResponse(w));
  }

  /**
   * Update a workflow definition
   */
  async updateWorkflow(
    organizationId: string,
    workflowId: string,
    input: UpdateWorkflowInput
  ): Promise<WorkflowDefinitionResponse> {
    const existing = await prisma.workflowDefinition.findFirst({
      where: { id: workflowId, organizationId },
    });

    if (!existing) {
      throw ApiError.notFound('Workflow not found');
    }

    const data: Record<string, unknown> = {};

    if (input.name !== undefined) data.name = input.name;
    if (input.description !== undefined) data.description = input.description;
    if (input.is_active !== undefined) data.isActive = input.is_active;

    if (input.content_types !== undefined) {
      data.contentTypes = input.content_types.map(contentTypeToDb);
    }

    if (input.is_default !== undefined) {
      data.isDefault = input.is_default;
      // Unset other defaults
      if (input.is_default) {
        const contentTypes = input.content_types
          ? input.content_types.map(contentTypeToDb)
          : existing.contentTypes;
        await prisma.workflowDefinition.updateMany({
          where: {
            organizationId,
            id: { not: workflowId },
            contentTypes: { hasSome: contentTypes },
            isDefault: true,
          },
          data: { isDefault: false },
        });
      }
    }

    if (input.stages !== undefined) {
      data.stages = input.stages.map((stage) => ({
        id: stage.id,
        name: stage.name,
        description: stage.description,
        order: stage.order,
        assignableRoles: stage.assignable_roles,
        autoAssignRole: stage.auto_assign_role,
        specificAssignees: stage.specific_assignees,
        actions: stage.actions.map((a) => ({
          action: a.action,
          nextStageId: a.next_stage_id,
          label: a.label,
          requireComment: a.require_comment,
        })),
        canSkip: stage.can_skip ?? false,
        skipRoles: stage.skip_roles,
        requireComment: stage.require_comment ?? false,
        notifyOnEntry: stage.notify_on_entry ?? false,
        notifyAssignees: stage.notify_assignees ?? false,
        isFinal: stage.is_final ?? false,
      }));
    }

    const workflow = await prisma.workflowDefinition.update({
      where: { id: workflowId },
      data,
    });

    return this.formatWorkflowResponse(workflow);
  }

  /**
   * Delete a workflow definition
   */
  async deleteWorkflow(organizationId: string, workflowId: string): Promise<void> {
    const existing = await prisma.workflowDefinition.findFirst({
      where: { id: workflowId, organizationId },
      include: { instances: { take: 1, where: { status: 'IN_PROGRESS' } } },
    });

    if (!existing) {
      throw ApiError.notFound('Workflow not found');
    }

    if (existing.instances.length > 0) {
      throw ApiError.badRequest('Cannot delete workflow with active instances');
    }

    await prisma.workflowDefinition.delete({
      where: { id: workflowId },
    });
  }

  // =============================================================================
  // Workflow Instance Service
  // =============================================================================

  /**
   * Start a workflow for content
   */
  async startWorkflow(
    organizationId: string,
    contentType: ContentType,
    contentId: string,
    actorId: string,
    input: StartWorkflowInput = {}
  ): Promise<WorkflowInstanceResponse> {
    // Check if workflow already exists
    const existingInstance = await prisma.workflowInstance.findFirst({
      where: {
        organizationId,
        contentType,
        contentId,
        status: 'IN_PROGRESS',
      },
    });

    if (existingInstance) {
      throw ApiError.badRequest('Content already has an active workflow');
    }

    // Find workflow definition
    let workflow;
    if (input.workflow_id) {
      workflow = await prisma.workflowDefinition.findFirst({
        where: {
          id: input.workflow_id,
          organizationId,
          isActive: true,
        },
      });
    } else {
      // Find default workflow for content type
      workflow = await prisma.workflowDefinition.findFirst({
        where: {
          organizationId,
          contentTypes: { has: contentType },
          isDefault: true,
          isActive: true,
        },
      });
    }

    if (!workflow) {
      throw ApiError.notFound('No workflow found for this content type');
    }

    const stages = workflow.stages as unknown as WorkflowStage[];
    if (!stages || stages.length === 0) {
      throw ApiError.badRequest('Workflow has no stages defined');
    }

    // Start at first stage
    const firstStage = stages.sort((a, b) => a.order - b.order)[0];
    if (!firstStage) {
      throw ApiError.badRequest('Workflow has no stages defined');
    }

    // Determine initial assignee
    const assignedToId = await this.determineAssignee(organizationId, stages, firstStage.id);

    const instance = await prisma.workflowInstance.create({
      data: {
        organizationId,
        contentType,
        contentId,
        workflowId: workflow.id,
        currentStageId: firstStage.id,
        status: 'IN_PROGRESS',
        assignedToId,
      },
      include: {
        workflow: true,
        assignedTo: true,
      },
    });

    // Record history
    await prisma.workflowHistory.create({
      data: {
        instanceId: instance.id,
        fromStageId: null,
        toStageId: firstStage.id,
        action: 'SUBMIT',
        actorId,
        comment: 'Workflow started',
      },
    });

    return this.formatInstanceResponse(instance, stages);
  }

  /**
   * Get workflow status for content
   */
  async getWorkflowStatus(
    organizationId: string,
    contentType: ContentType,
    contentId: string
  ): Promise<WorkflowInstanceResponse | null> {
    const instance = await prisma.workflowInstance.findFirst({
      where: {
        organizationId,
        contentType,
        contentId,
      },
      include: {
        workflow: true,
        assignedTo: true,
        history: {
          include: { actor: true },
          orderBy: { createdAt: 'desc' },
        },
      },
      orderBy: { startedAt: 'desc' },
    });

    if (!instance) {
      return null;
    }

    const stages = instance.workflow.stages as unknown as WorkflowStage[];
    return this.formatInstanceResponse(instance, stages, true);
  }

  /**
   * Perform an action on a workflow
   */
  async performAction(
    organizationId: string,
    contentType: ContentType,
    contentId: string,
    actorId: string,
    input: PerformActionInput
  ): Promise<ActionResultResponse> {
    const instance = await prisma.workflowInstance.findFirst({
      where: {
        organizationId,
        contentType,
        contentId,
        status: 'IN_PROGRESS',
      },
      include: {
        workflow: true,
      },
    });

    if (!instance) {
      throw ApiError.notFound('No active workflow for this content');
    }

    const stages = instance.workflow.stages as unknown as WorkflowStage[];
    const currentStage = stages.find((s) => s.id === instance.currentStageId);

    if (!currentStage) {
      throw ApiError.badRequest('Current stage not found in workflow');
    }

    const action = actionToDb(input.action);

    // Find the action in current stage
    const stageAction = currentStage.actions.find((a) => a.action === action);
    if (!stageAction && action !== 'CANCEL') {
      throw ApiError.badRequest(`Action '${input.action}' not available at this stage`);
    }

    // Validate comment if required
    if (stageAction?.requireComment && !input.comment) {
      throw ApiError.badRequest('Comment required for this action');
    }

    // Validate actor has permission
    await this.validateActorPermission(organizationId, instance, currentStage, actorId, action);

    // Determine next state
    let nextStageId: string | null = stageAction?.nextStageId ?? null;
    let newStatus: WorkflowStatus = instance.status;
    const previousStage = currentStage.name;

    switch (action) {
      case 'APPROVE':
        if (currentStage.isFinal) {
          newStatus = 'APPROVED';
          nextStageId = null;
          // Trigger publish
          await this.publishContent(contentType, contentId);
        } else if (!nextStageId) {
          // Find next stage by order
          const nextStage = stages
            .filter((s) => s.order > currentStage.order)
            .sort((a, b) => a.order - b.order)[0];
          nextStageId = nextStage?.id ?? null;
        }
        break;

      case 'REJECT':
        newStatus = 'REJECTED';
        nextStageId = null;
        break;

      case 'REQUEST_CHANGES':
        // Go back to specified stage or first stage
        nextStageId =
          stageAction?.nextStageId ?? stages.sort((a, b) => a.order - b.order)[0]?.id ?? null;
        break;

      case 'SKIP':
        if (!currentStage.canSkip) {
          throw ApiError.badRequest('Cannot skip this stage');
        }
        // Find next stage
        const nextStage = stages
          .filter((s) => s.order > currentStage.order)
          .sort((a, b) => a.order - b.order)[0];
        nextStageId = nextStage?.id ?? null;
        break;

      case 'CANCEL':
        newStatus = 'CANCELLED';
        nextStageId = null;
        break;
    }

    // Record history
    await prisma.workflowHistory.create({
      data: {
        instanceId: instance.id,
        fromStageId: instance.currentStageId,
        toStageId: nextStageId || instance.currentStageId,
        action,
        actorId,
        ...(input.comment !== undefined && { comment: input.comment }),
      },
    });

    // Determine new assignee
    let assignedToId: string | null = null;
    if (nextStageId && newStatus === 'IN_PROGRESS') {
      assignedToId = await this.determineAssignee(organizationId, stages, nextStageId);
    }

    // Update instance
    const updatedInstance = await prisma.workflowInstance.update({
      where: { id: instance.id },
      data: {
        currentStageId: nextStageId || instance.currentStageId,
        status: newStatus,
        completedAt: ['APPROVED', 'REJECTED', 'CANCELLED'].includes(newStatus) ? new Date() : null,
        assignedToId,
      },
    });

    const newStage = nextStageId ? stages.find((s) => s.id === nextStageId) : null;

    return {
      id: updatedInstance.id,
      previous_stage: previousStage,
      current_stage: newStage
        ? {
            id: newStage.id,
            name: newStage.name,
          }
        : null,
      status: workflowStatusToApi(updatedInstance.status),
      action_taken: input.action,
    };
  }

  /**
   * Reassign workflow to a different user
   */
  async reassign(
    organizationId: string,
    contentType: ContentType,
    contentId: string,
    actorId: string,
    input: ReassignInput
  ): Promise<WorkflowInstanceResponse> {
    const instance = await prisma.workflowInstance.findFirst({
      where: {
        organizationId,
        contentType,
        contentId,
        status: 'IN_PROGRESS',
      },
      include: { workflow: true },
    });

    if (!instance) {
      throw ApiError.notFound('No active workflow for this content');
    }

    // Verify target user exists and belongs to organization
    const targetUser = await prisma.user.findFirst({
      where: {
        id: input.assign_to_user_id,
        organizationId,
        isActive: true,
      },
    });

    if (!targetUser) {
      throw ApiError.notFound('User not found');
    }

    // Record history
    await prisma.workflowHistory.create({
      data: {
        instanceId: instance.id,
        fromStageId: instance.currentStageId,
        toStageId: instance.currentStageId,
        action: 'REASSIGN',
        actorId,
        ...(input.comment !== undefined && { comment: input.comment }),
      },
    });

    const updatedInstance = await prisma.workflowInstance.update({
      where: { id: instance.id },
      data: { assignedToId: input.assign_to_user_id },
      include: {
        workflow: true,
        assignedTo: true,
        history: {
          include: { actor: true },
          orderBy: { createdAt: 'desc' },
        },
      },
    });

    const stages = updatedInstance.workflow.stages as unknown as WorkflowStage[];
    return this.formatInstanceResponse(updatedInstance, stages, true);
  }

  /**
   * Cancel a workflow
   */
  async cancelWorkflow(
    organizationId: string,
    contentType: ContentType,
    contentId: string,
    actorId: string,
    comment?: string
  ): Promise<ActionResultResponse> {
    return this.performAction(organizationId, contentType, contentId, actorId, {
      action: 'cancel',
      comment,
    });
  }

  /**
   * Get assignments for a user
   */
  async getMyAssignments(
    organizationId: string,
    userId: string,
    options: ListAssignmentsOptions = {}
  ): Promise<{ assignments: MyAssignmentResponse[]; total: number }> {
    const page = options.page || 1;
    const pageSize = options.pageSize || 20;

    const where: Record<string, unknown> = {
      organizationId,
      assignedToId: userId,
    };

    if (options.status) {
      where.status = options.status;
    } else {
      where.status = 'IN_PROGRESS';
    }

    if (options.contentType) {
      where.contentType = options.contentType;
    }

    const [instances, total] = await Promise.all([
      prisma.workflowInstance.findMany({
        where,
        include: {
          workflow: true,
        },
        orderBy: { startedAt: 'asc' },
        skip: (page - 1) * pageSize,
        take: pageSize,
      }),
      prisma.workflowInstance.count({ where }),
    ]);

    const assignments: MyAssignmentResponse[] = [];

    for (const instance of instances) {
      const stages = instance.workflow.stages as unknown as WorkflowStage[];
      const currentStage = stages.find((s) => s.id === instance.currentStageId);

      // Get content title
      const title = await this.getContentTitle(instance.contentType, instance.contentId);

      assignments.push({
        id: instance.id,
        content: {
          type: contentTypeFromDb(instance.contentType),
          id: instance.contentId,
          title,
        },
        workflow: {
          id: instance.workflow.id,
          name: instance.workflow.name,
        },
        current_stage: {
          id: currentStage?.id || instance.currentStageId,
          name: currentStage?.name || 'Unknown',
        },
        status: workflowStatusToApi(instance.status),
        waiting_since: instance.startedAt.toISOString(),
        available_actions: currentStage?.actions.map((a) => actionToApi(a.action)) || [],
      });
    }

    return { assignments, total };
  }

  // =============================================================================
  // Private Helper Methods
  // =============================================================================

  private formatWorkflowResponse(workflow: {
    id: string;
    name: string;
    description: string | null;
    contentTypes: ContentType[];
    isDefault: boolean;
    isActive: boolean;
    stages: unknown;
    createdAt: Date;
    updatedAt: Date;
  }): WorkflowDefinitionResponse {
    const stages = workflow.stages as unknown as WorkflowStage[];

    return {
      id: workflow.id,
      name: workflow.name,
      description: workflow.description,
      content_types: workflow.contentTypes.map(contentTypeFromDb),
      is_default: workflow.isDefault,
      is_active: workflow.isActive,
      stages: stages.map((s) => ({
        id: s.id,
        name: s.name,
        description: s.description,
        order: s.order,
        assignable_roles: s.assignableRoles,
        auto_assign_role: s.autoAssignRole,
        specific_assignees: s.specificAssignees,
        actions: s.actions.map((a) => ({
          action: actionToApi(a.action),
          next_stage_id: a.nextStageId,
          label: a.label,
          require_comment: a.requireComment,
        })),
        can_skip: s.canSkip,
        skip_roles: s.skipRoles,
        require_comment: s.requireComment,
        notify_on_entry: s.notifyOnEntry,
        notify_assignees: s.notifyAssignees,
        is_final: s.isFinal,
      })),
      created_at: workflow.createdAt.toISOString(),
      updated_at: workflow.updatedAt.toISOString(),
    };
  }

  private formatInstanceResponse(
    instance: {
      id: string;
      currentStageId: string;
      status: WorkflowStatus;
      startedAt: Date;
      workflow: { id: string; name: string };
      assignedTo: { id: string; name: string; email: string } | null;
      history?: Array<{
        fromStageId: string | null;
        toStageId: string;
        action: WorkflowAction;
        actor: { id: string; name: string };
        comment: string | null;
        createdAt: Date;
      }>;
    },
    stages: WorkflowStage[],
    includeHistory = false
  ): WorkflowInstanceResponse {
    const currentStage = stages.find((s) => s.id === instance.currentStageId);

    // Get available actions for current stage
    const availableActions: AvailableActionResponse[] = [];
    if (currentStage && instance.status === 'IN_PROGRESS') {
      for (const action of currentStage.actions) {
        const nextStage = action.nextStageId ? stages.find((s) => s.id === action.nextStageId) : null;
        availableActions.push({
          action: actionToApi(action.action),
          label: action.label,
          next_stage: nextStage?.name,
          requires_comment: action.requireComment,
        });
      }

      // Add skip if allowed
      if (currentStage.canSkip) {
        const nextStage = stages
          .filter((s) => s.order > currentStage.order)
          .sort((a, b) => a.order - b.order)[0];
        availableActions.push({
          action: 'skip',
          label: `Skip to ${nextStage?.name || 'Next'}`,
          next_stage: nextStage?.name,
        });
      }
    }

    const response: WorkflowInstanceResponse = {
      id: instance.id,
      workflow: {
        id: instance.workflow.id,
        name: instance.workflow.name,
      },
      current_stage: {
        id: currentStage?.id || instance.currentStageId,
        name: currentStage?.name || 'Unknown',
        entered_at: instance.startedAt.toISOString(),
      },
      status: workflowStatusToApi(instance.status),
      assigned_to: instance.assignedTo
        ? {
            id: instance.assignedTo.id,
            name: instance.assignedTo.name,
            email: instance.assignedTo.email,
          }
        : null,
      available_actions: availableActions,
    };

    if (includeHistory && instance.history) {
      response.history = instance.history.map(
        (h): WorkflowHistoryResponse => ({
          from_stage: h.fromStageId ? stages.find((s) => s.id === h.fromStageId)?.name || null : null,
          to_stage: stages.find((s) => s.id === h.toStageId)?.name || h.toStageId,
          action: actionToApi(h.action),
          actor: {
            id: h.actor.id,
            name: h.actor.name,
          },
          comment: h.comment,
          timestamp: h.createdAt.toISOString(),
        })
      );
    }

    return response;
  }

  private async determineAssignee(
    organizationId: string,
    stages: WorkflowStage[],
    stageId: string
  ): Promise<string | null> {
    const stage = stages.find((s) => s.id === stageId);
    if (!stage) return null;

    // Specific assignees take precedence
    if (stage.specificAssignees && stage.specificAssignees.length > 0) {
      // For now, just return the first one
      // Could implement round-robin or least-loaded in the future
      return stage.specificAssignees[0] ?? null;
    }

    // Auto-assign to role member
    if (stage.autoAssignRole) {
      const member = await prisma.user.findFirst({
        where: {
          organizationId,
          role: stage.autoAssignRole,
          isActive: true,
        },
        orderBy: { createdAt: 'asc' },
      });

      if (member) {
        return member.id;
      }
    }

    return null;
  }

  private async validateActorPermission(
    organizationId: string,
    instance: { assignedToId: string | null; assignedToRole: UserRole | null },
    stage: WorkflowStage,
    actorId: string,
    action: WorkflowAction
  ): Promise<void> {
    const actor = await prisma.user.findFirst({
      where: {
        id: actorId,
        organizationId,
        isActive: true,
      },
    });

    if (!actor) {
      throw ApiError.forbidden('User not found or inactive');
    }

    // Owner can always act
    if (actor.role === 'OWNER') {
      return;
    }

    // Check if user's role is in assignable roles
    if (!stage.assignableRoles.includes(actor.role)) {
      throw ApiError.forbidden('User role cannot act on this stage');
    }

    // For skip action, check skip roles
    if (action === 'SKIP') {
      if (!stage.canSkip) {
        throw ApiError.badRequest('Stage cannot be skipped');
      }
      if (stage.skipRoles && !stage.skipRoles.includes(actor.role)) {
        throw ApiError.forbidden('User role cannot skip this stage');
      }
    }

    // If assigned to specific user, check if actor is that user
    if (instance.assignedToId && instance.assignedToId !== actorId) {
      // Allow if actor is admin/owner
      // (OWNER already returned early above)
      if (actor.role !== 'ADMIN') {
        throw ApiError.forbidden('Content is assigned to a different user');
      }
    }
  }

  private async publishContent(contentType: ContentType, contentId: string): Promise<void> {
    const now = new Date();

    switch (contentType) {
      case 'PAGE':
        await prisma.page.update({
          where: { id: contentId },
          data: { status: 'PUBLISHED', publishedAt: now },
        });
        break;
      case 'POST':
        await prisma.post.update({
          where: { id: contentId },
          data: { status: 'PUBLISHED', publishedAt: now },
        });
        break;
      case 'COLLECTION_ITEM':
        await prisma.collectionItem.update({
          where: { id: contentId },
          data: { status: 'PUBLISHED', publishedAt: now },
        });
        break;
    }
  }

  private async getContentTitle(contentType: ContentType, contentId: string): Promise<string> {
    switch (contentType) {
      case 'PAGE': {
        const page = await prisma.page.findUnique({
          where: { id: contentId },
          include: {
            versions: {
              where: { isDraft: true },
              orderBy: { createdAt: 'desc' },
              take: 1,
            },
          },
        });
        return page?.versions[0]?.title || page?.slug || 'Untitled';
      }
      case 'POST': {
        const post = await prisma.post.findUnique({
          where: { id: contentId },
          include: {
            versions: {
              where: { isDraft: true },
              orderBy: { createdAt: 'desc' },
              take: 1,
            },
          },
        });
        return post?.versions[0]?.title || post?.slug || 'Untitled';
      }
      case 'COLLECTION_ITEM': {
        const item = await prisma.collectionItem.findUnique({
          where: { id: contentId },
          include: {
            collection: true,
            versions: {
              orderBy: { createdAt: 'desc' },
              take: 1,
            },
          },
        });
        const fields = item?.versions[0]?.fields as Record<string, unknown> | null;
        return (
          (fields?.title as string) ||
          (fields?.name as string) ||
          item?.collection.name ||
          'Untitled'
        );
      }
      default:
        return 'Untitled';
    }
  }
}

export const workflowService = new WorkflowService();
