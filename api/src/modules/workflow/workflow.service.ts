/**
 * Content workflow (spec 015; identities, ownership and locking from spec 051).
 *
 * - People are Admin UI users. They arrive as an `Actor` (id, email and their role in this environment, signed by
 *   the Admin UI) and are stored as `{ type, id, email }`. Nothing here reads the API's own "User" table.
 * - Content is always found inside the organization before a workflow touches it, and an approval publishes
 *   through the content services (versions, redirects, webhooks), not by setting a status on a row.
 * - A transition takes a row lock on the instance and checks it has not moved since the request read it, so two
 *   people acting at once get one outcome and one 409.
 */
import { runWithHookActor } from '../../shared/hooks/context.js';
import { HookRefusedError } from '../../shared/hooks/runner.js';
import { ContentRefusedError } from '../content-model/enforce.js';
import { Prisma } from '@prisma/client';
import type { ContentType, WorkflowAction, WorkflowDefinition, WorkflowInstance, WorkflowHistory, WorkflowStatus } from '@prisma/client';
import { prisma } from '../../shared/database/client.js';
import { ApiError } from '../../shared/errors/index.js';
import { actorHasRole, actorView, sameActor, storedActor, type Actor, type ActorRole } from '../../shared/actor/index.js';
import { contentTypeName, locateContent, publishById, requireContent } from '../content/by-id.js';
import { WebhooksService } from '../webhooks/webhooks.service.js';
import { sendEmail } from '../forms/resend.js';
import { rateStore } from '../../shared/rate-limit/store.js';
import { cleanText } from '@loomwork-cms/forms';
import type { WebhookEventString } from '../webhooks/webhooks.types.js';
import {
  MAX_WORKFLOWS,
  type ActionName,
  type ActionResultResponse,
  type AvailableActionResponse,
  type CreateWorkflowInput,
  type MyAssignmentResponse,
  type PerformActionInput,
  type ReassignInput,
  type StageInput,
  type StartWorkflowInput,
  type UpdateWorkflowInput,
  type WorkflowDefinitionResponse,
  type WorkflowInstanceResponse,
  type WorkflowStage,
} from './workflow.types.js';

type Log = { error: (...args: unknown[]) => void };

const ACTION_TO_DB: Record<ActionName, WorkflowAction> = {
  submit: 'SUBMIT',
  approve: 'APPROVE',
  reject: 'REJECT',
  request_changes: 'REQUEST_CHANGES',
  skip: 'SKIP',
  cancel: 'CANCEL',
};
const actionName = (a: WorkflowAction) => a.toLowerCase();
const statusName = (s: WorkflowStatus) => s.toLowerCase();
const CONTENT_TO_DB: Record<string, ContentType> = { page: 'PAGE', post: 'POST', collection_item: 'COLLECTION_ITEM' };

const webhooks = new WebhooksService();

type Mailer = (message: { to: string[]; subject: string; text: string }) => Promise<void>;
/** Sends review mail. Null when this server has no email configured. Replaced in tests. */
let mailer: Mailer | null | undefined;
export function setWorkflowMailer(fn: Mailer | null | undefined): void {
  mailer = fn;
}
function currentMailer(): Mailer | null {
  if (mailer !== undefined) return mailer;
  const apiKey = process.env.RESEND_API_KEY;
  const from = process.env.FORMS_FROM;
  if (!apiKey || !from) return null;
  return ({ to, subject, text }) => sendEmail({ apiKey, from, to, subject, text });
}
const oneLine = (s: string) => cleanText(s, true).slice(0, 200);
/** Review mails one environment may send in an hour (the notify route and hand-overs together) */
export const REVIEW_MAIL_PER_HOUR = 100;
/** A workflow's stages in order. Whatever is stored is made safe to read: lists are lists, even if a row was written by hand. */
const stagesOf = (w: { stages: unknown }): WorkflowStage[] =>
  (Array.isArray(w.stages) ? (w.stages as WorkflowStage[]) : [])
    .filter((s) => !!s && typeof s === 'object' && typeof s.id === 'string')
    .map((s) => ({ ...s, assignableRoles: Array.isArray(s.assignableRoles) ? s.assignableRoles : [], actions: Array.isArray(s.actions) ? s.actions : [], order: typeof s.order === 'number' ? s.order : 0 }))
    .sort((a, b) => a.order - b.order);
const laterStage = (stages: WorkflowStage[], from: WorkflowStage) => stages.find((s) => s.order > from.order) ?? null;

export function stageFromInput(s: StageInput): WorkflowStage {
  return {
    id: s.id,
    name: s.name,
    description: s.description,
    order: s.order,
    assignableRoles: s.assignable_roles,
    autoAssignRole: s.auto_assign_role,
    specificAssignees: s.specific_assignees,
    actions: s.actions.map((a) => ({
      action: ACTION_TO_DB[a.action],
      nextStageId: a.next_stage_id ?? null,
      label: a.label,
      requireComment: a.require_comment,
    })),
    canSkip: s.can_skip ?? false,
    skipRoles: s.skip_roles,
    requireComment: s.require_comment ?? false,
    notifyOnEntry: s.notify_on_entry ?? false,
    notifyAssignees: s.notify_assignees ?? false,
    isFinal: s.is_final ?? false,
  };
}

/** A stored stage in the shape the API takes and returns. */
export function stageToApi(s: WorkflowStage) {
  return {
    id: s.id,
    name: s.name,
    description: s.description,
    order: s.order,
    assignable_roles: s.assignableRoles ?? [],
    auto_assign_role: s.autoAssignRole,
    specific_assignees: s.specificAssignees,
    actions: (Array.isArray(s.actions) ? s.actions : []).map((a) => ({ action: String(a.action).toLowerCase(), next_stage_id: a.nextStageId ?? null, label: a.label, require_comment: a.requireComment })),
    can_skip: s.canSkip ?? false,
    skip_roles: s.skipRoles,
    require_comment: s.requireComment ?? false,
    notify_on_entry: s.notifyOnEntry ?? false,
    notify_assignees: s.notifyAssignees ?? false,
    is_final: s.isFinal ?? false,
  };
}

/** Who a stage is waiting for when an item enters it: one named person, else a role, else anyone the stage allows. */
function assignmentFor(stage: WorkflowStage): { assignedTo: Prisma.InputJsonValue | typeof Prisma.DbNull; assignedToId: string | null; assignedToRole: ActorRole | null } {
  const only = stage.specificAssignees?.length === 1 ? stage.specificAssignees[0]! : null;
  if (only) return { assignedTo: { id: only }, assignedToId: only, assignedToRole: null };
  return { assignedTo: Prisma.DbNull, assignedToId: null, assignedToRole: stage.autoAssignRole ?? null };
}

/**
 * Whether this actor may act at this stage. A key or the system acts with Admin rights in its environment; Owners
 * and Admins may always act; a Viewer never; an Editor when the item is assigned to them, when the stage names
 * them, or when the stage accepts their role and the item is not assigned to someone else.
 */
export function refusalFor(actor: Actor, stage: WorkflowStage, instance: { assignedToId: string | null }, action: WorkflowAction): string | null {
  if (actor.type === 'visitor') return 'Sign in to act on a workflow';
  if (actorHasRole(actor, 'ADMIN')) return null;
  if (actor.type !== 'admin_user' || !actorHasRole(actor, 'EDITOR')) return 'Viewers cannot act on a workflow';

  if (action === 'SKIP' && !(stage.skipRoles ?? []).includes(actor.role)) return 'Your role cannot skip this stage';
  if (instance.assignedToId === actor.id) return null;
  if (instance.assignedToId) return 'This item is assigned to someone else';
  if ((stage.specificAssignees ?? []).includes(actor.id)) return null;
  if (stage.assignableRoles.includes(actor.role)) return null;
  return 'Your role cannot act at this stage';
}

type InstanceWith = WorkflowInstance & { workflow: WorkflowDefinition; history?: WorkflowHistory[] };

export class WorkflowService {
  // ---------------------------------------------------------------------------------------------------------
  // Definitions
  // ---------------------------------------------------------------------------------------------------------

  async createWorkflow(organizationId: string, input: CreateWorkflowInput): Promise<WorkflowDefinitionResponse> {
    const contentTypes = input.content_types.map((t) => CONTENT_TO_DB[t]!);
    try {
      const workflow = await prisma.$transaction(async (tx) => {
        if ((await tx.workflowDefinition.count({ where: { organizationId } })) >= MAX_WORKFLOWS) {
          throw ApiError.badRequest(`An environment can have at most ${MAX_WORKFLOWS} workflows`);
        }
        if (input.is_default) {
          await tx.workflowDefinition.updateMany({ where: { organizationId, contentTypes: { hasSome: contentTypes }, isDefault: true }, data: { isDefault: false } });
        }
        return tx.workflowDefinition.create({
          data: {
            organizationId,
            name: input.name,
            ...(input.description !== undefined && { description: input.description }),
            contentTypes,
            isDefault: input.is_default ?? false,
            stages: input.stages.map(stageFromInput) as unknown as Prisma.InputJsonValue,
          },
        });
      });
      return this.formatWorkflow(workflow);
    } catch (error) {
      throw nameTaken(error, input.name);
    }
  }

  async getWorkflow(organizationId: string, workflowId: string): Promise<WorkflowDefinitionResponse> {
    const workflow = await prisma.workflowDefinition.findFirst({ where: { id: workflowId, organizationId } });
    if (!workflow) throw ApiError.notFound('Workflow');
    return this.formatWorkflow(workflow);
  }

  async listWorkflows(organizationId: string, options: { contentType?: ContentType | undefined; isActive?: boolean | undefined } = {}): Promise<WorkflowDefinitionResponse[]> {
    const workflows = await prisma.workflowDefinition.findMany({
      where: {
        organizationId,
        ...(options.contentType && { contentTypes: { has: options.contentType } }),
        ...(options.isActive !== undefined && { isActive: options.isActive }),
      },
      orderBy: { name: 'asc' },
    });
    return workflows.map((w) => this.formatWorkflow(w));
  }

  async updateWorkflow(organizationId: string, workflowId: string, input: UpdateWorkflowInput): Promise<WorkflowDefinitionResponse> {
    try {
      const workflow = await prisma.$transaction(async (tx) => {
        const existing = await tx.workflowDefinition.findFirst({ where: { id: workflowId, organizationId } });
        if (!existing) throw ApiError.notFound('Workflow');

        const contentTypes = input.content_types ? input.content_types.map((t) => CONTENT_TO_DB[t]!) : existing.contentTypes;
        if (input.stages) {
          // An item must never be left at a stage that no longer exists
          const kept = new Set(input.stages.map((s) => s.id));
          const inUse = await tx.workflowInstance.findMany({ where: { workflowId, status: 'IN_PROGRESS' }, select: { currentStageId: true }, distinct: ['currentStageId'] });
          const stranded = inUse.map((i) => i.currentStageId).filter((id) => !kept.has(id));
          if (stranded.length > 0) {
            throw ApiError.conflict(`Items are waiting at ${stranded.map((s) => `"${s}"`).join(', ')}: finish or cancel them before removing the stage`);
          }
        }
        if (input.is_default) {
          await tx.workflowDefinition.updateMany({
            where: { organizationId, id: { not: workflowId }, contentTypes: { hasSome: contentTypes }, isDefault: true },
            data: { isDefault: false },
          });
        }
        return tx.workflowDefinition.update({
          where: { id: workflowId },
          data: {
            ...(input.name !== undefined && { name: input.name }),
            ...(input.description !== undefined && { description: input.description }),
            ...(input.is_active !== undefined && { isActive: input.is_active }),
            ...(input.is_default !== undefined && { isDefault: input.is_default }),
            ...(input.content_types !== undefined && { contentTypes }),
            ...(input.stages !== undefined && { stages: input.stages.map(stageFromInput) as unknown as Prisma.InputJsonValue }),
          },
        });
      });
      return this.formatWorkflow(workflow);
    } catch (error) {
      throw nameTaken(error, input.name ?? '');
    }
  }

  /** Only a workflow that was never used can be deleted: deleting takes its history with it. Deactivate the rest. */
  async deleteWorkflow(organizationId: string, workflowId: string): Promise<void> {
    const existing = await prisma.workflowDefinition.findFirst({ where: { id: workflowId, organizationId }, select: { id: true, _count: { select: { instances: true } } } });
    if (!existing) throw ApiError.notFound('Workflow');
    if (existing._count.instances > 0) {
      throw ApiError.conflict('This workflow has been used, and deleting it would delete its review history. Set is_active to false instead.');
    }
    await prisma.workflowDefinition.deleteMany({ where: { id: workflowId, organizationId } });
  }

  // ---------------------------------------------------------------------------------------------------------
  // Instances
  // ---------------------------------------------------------------------------------------------------------

  async startWorkflow(organizationId: string, contentType: ContentType, contentId: string, actor: Actor, input: StartWorkflowInput = {}, log?: Log): Promise<WorkflowInstanceResponse> {
    const content = await requireContent(organizationId, contentType, contentId);

    const workflow = input.workflow_id
      ? await prisma.workflowDefinition.findFirst({ where: { id: input.workflow_id, organizationId, isActive: true, contentTypes: { has: contentType } } })
      : await prisma.workflowDefinition.findFirst({ where: { organizationId, contentTypes: { has: contentType }, isDefault: true, isActive: true } });
    if (!workflow) {
      throw input.workflow_id ? ApiError.notFound('Workflow') : ApiError.badRequest('No default workflow is set for this kind of content. Pass workflow_id, or mark a workflow as the default.');
    }
    const stages = stagesOf(workflow);
    const first = stages[0];
    if (!first) throw ApiError.badRequest('This workflow has no stages');

    let instance: InstanceWith;
    try {
      instance = await prisma.$transaction(async (tx) => {
        const created = await tx.workflowInstance.create({
          data: {
            organizationId,
            contentType,
            contentId: content.id,
            workflowId: workflow.id,
            currentStageId: first.id,
            status: 'IN_PROGRESS',
            startedBy: storedActor(actor),
            ...assignmentFor(first),
          },
          include: { workflow: true },
        });
        await tx.workflowHistory.create({
          data: { instanceId: created.id, fromStageId: null, toStageId: first.id, action: 'SUBMIT', actor: storedActor(actor) },
        });
        return created;
      });
    } catch (error) {
      // The partial unique index allows one workflow in progress per item
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') {
        throw ApiError.conflict('This item already has a workflow in progress');
      }
      throw error;
    }

    await this.announce(organizationId, 'workflow.started', instance, stages, { action: 'submit', actor, title: content.title }, log);
    return this.formatInstance(instance, stages);
  }

  /** The latest workflow of an item (in progress or finished), with its history. */
  async getWorkflowStatus(organizationId: string, contentType: ContentType, contentId: string): Promise<WorkflowInstanceResponse> {
    const instance = await prisma.workflowInstance.findFirst({
      where: { organizationId, contentType, contentId },
      include: { workflow: true, history: { orderBy: { createdAt: 'desc' } } },
      orderBy: { startedAt: 'desc' },
    });
    if (!instance) throw ApiError.notFound('Workflow');
    return this.formatInstance(instance, stagesOf(instance.workflow), true);
  }

  async performAction(organizationId: string, contentType: ContentType, contentId: string, actor: Actor, input: PerformActionInput, log?: Log): Promise<ActionResultResponse> {
    const action = ACTION_TO_DB[input.action];
    const seen = await prisma.workflowInstance.findFirst({
      where: { organizationId, contentType, contentId, status: 'IN_PROGRESS' },
      select: { id: true, currentStageId: true, changesRequested: true },
    });
    if (!seen) throw ApiError.notFound('Workflow');
    // Without stage_id a caller acts on wherever the item is; with it, on the stage they saw and nothing else
    if (input.stage_id && input.stage_id !== seen.currentStageId) throw moved();

    const outcome = await prisma.$transaction(
      async (tx) => {
        // One transition at a time per item; whoever comes second sees that it moved
        await tx.$queryRaw`SELECT "id" FROM "WorkflowInstance" WHERE "id" = ${seen.id} FOR UPDATE`;
        const instance = await tx.workflowInstance.findUnique({ where: { id: seen.id }, include: { workflow: true } });
        if (!instance || instance.status !== 'IN_PROGRESS' || instance.currentStageId !== seen.currentStageId || instance.changesRequested !== seen.changesRequested) {
          throw moved();
        }
        const stages = stagesOf(instance.workflow);
        const stage = stages.find((s) => s.id === instance.currentStageId);
        if (!stage) throw ApiError.conflict('This item is at a stage its workflow no longer has. An Admin can cancel the workflow and start it again.');
        const starter = instance.startedBy as { type: string; id: string } | null;

        let next: WorkflowStage | null = stage;
        let status: WorkflowStatus = 'IN_PROGRESS';
        let changesRequested = false;
        let assignment = assignmentFor(stage);
        let publish = false;

        if (action === 'CANCEL') {
          if (!actorHasRole(actor, 'ADMIN') && !sameActor(storedActor(actor), starter)) {
            throw ApiError.forbidden('Only the person who started this workflow, or an Admin, can cancel it');
          }
          status = 'CANCELLED';
          next = null;
        } else if (instance.changesRequested) {
          // Back with its author: the only way forward is to send it to the reviewer again
          if (action !== 'SUBMIT') throw ApiError.badRequest('Changes were requested: the item has to be submitted again before anything else');
          if (!actorHasRole(actor, 'ADMIN') && !sameActor(storedActor(actor), starter) && !(actor.type === 'admin_user' && instance.assignedToId === actor.id)) {
            throw ApiError.forbidden('Only the person the item was returned to, or an Admin, can submit it again');
          }
        } else {
          const offered = stage.actions.find((a) => a.action === action);
          if (action === 'SKIP') {
            if (!stage.canSkip) throw ApiError.badRequest('This stage cannot be skipped');
          } else if (!offered) {
            throw ApiError.badRequest(`"${input.action}" is not available at this stage`);
          }
          const refusal = refusalFor(actor, stage, instance, action);
          if (refusal) throw ApiError.forbidden(refusal);
          if ((offered?.requireComment || stage.requireComment) && !input.comment) throw ApiError.badRequest('A comment is required for this action');

          // What is approved is what was read: an edit made after the item reached this stage has to be seen first
          if (action === 'APPROVE' && !input.acknowledge_changes) {
            const content = await requireContent(organizationId, contentType, contentId);
            if (content.changedAt && content.changedAt > instance.stageEnteredAt) {
              throw new ApiError({ status: 409, code: 'CONTENT_CHANGED', message: 'This item was edited after it reached this stage. Read it again, then approve with acknowledge_changes.' });
            }
          }

          const target = offered?.nextStageId ? stages.find((s) => s.id === offered.nextStageId) ?? null : null;
          switch (action) {
            case 'APPROVE':
            case 'SUBMIT': {
              const onward = target ?? laterStage(stages, stage);
              if (action === 'APPROVE' && (stage.isFinal || !onward)) {
                status = 'APPROVED';
                next = null;
                publish = true;
              } else if (!onward) {
                throw ApiError.badRequest('There is no later stage to submit to');
              } else {
                next = onward;
                assignment = assignmentFor(onward);
              }
              break;
            }
            case 'SKIP': {
              const onward = laterStage(stages, stage);
              if (!onward) throw ApiError.badRequest('There is no later stage to skip to');
              next = onward;
              assignment = assignmentFor(onward);
              break;
            }
            case 'REJECT':
              status = 'REJECTED';
              next = null;
              break;
            case 'REQUEST_CHANGES':
              if (target && target.id !== stage.id) {
                next = target;
                assignment = assignmentFor(target);
              } else {
                // Back to the person who started it; they resubmit to this same stage
                changesRequested = true;
                const person = (instance.startedBy as { type?: string; id?: string; email?: string } | null) ?? {};
                assignment = person.type === 'admin_user' && person.id
                  ? { assignedTo: { id: person.id, ...(person.email && { email: person.email }) }, assignedToId: person.id, assignedToRole: null }
                  : { assignedTo: Prisma.DbNull, assignedToId: null, assignedToRole: null };
              }
              break;
          }
        }

        await tx.workflowHistory.create({
          data: {
            instanceId: instance.id,
            fromStageId: instance.currentStageId,
            toStageId: next?.id ?? instance.currentStageId,
            action,
            actor: storedActor(actor),
            ...(input.comment && { comment: input.comment }),
          },
        });
        const done = status !== 'IN_PROGRESS';
        const updated = await tx.workflowInstance.update({
          where: { id: instance.id },
          data: {
            status,
            changesRequested,
            currentStageId: next?.id ?? instance.currentStageId,
            completedAt: done ? new Date() : null,
            // A new stage, or the same one again after changes: the clock (and what counts as "edited since") restarts
            ...(!done && (next?.id !== instance.currentStageId || instance.changesRequested !== changesRequested) && { stageEnteredAt: new Date() }),
            ...(done ? { assignedTo: Prisma.DbNull, assignedToId: null, assignedToRole: null } : assignment),
          },
          include: { workflow: true },
        });
        return { updated, stages, previous: stage, next, publish };
      },
      { timeout: 30_000, maxWait: 10_000 }
    );

    const { updated, stages, previous, next } = outcome;

    // Published after the approval is committed, on its own connection. If publishing fails the review is
    // approved and the item is not live: visible, and put right by publishing from the editor. (The other order
    // could leave an item live while its review still read "in progress".)
    let published = false;
    let publishError: string | undefined;
    if (outcome.publish) {
      try {
        await runWithHookActor(actor, () => publishById(organizationId, contentType, contentId, log));
        published = true;
      } catch (error) {
        // Spec 067, 079: when a gate refused, or the content does not fit its type, the message is the reason
        publishError = error instanceof HookRefusedError || error instanceof ContentRefusedError ? `The review is approved, but publishing was refused: ${error.message}` : 'The review is approved, but the item could not be published. Publish it from the editor.';
        (log ?? console).error({ err: error, instanceId: updated.id }, 'Workflow approved but publishing failed');
      }
    }
    const event: WebhookEventString =
      updated.status === 'APPROVED' ? 'workflow.approved' : updated.status === 'REJECTED' ? 'workflow.rejected' : updated.status === 'CANCELLED' ? 'workflow.cancelled' : 'workflow.stage_changed';
    await this.announce(organizationId, event, updated, stages, { action: input.action, actor, previous, comment: input.comment }, log);
    await this.mailAssignee(organizationId, updated, actor, log);

    return {
      id: updated.id,
      previous_stage: previous.name,
      current_stage: next && updated.status === 'IN_PROGRESS' ? { id: next.id, name: next.name } : null,
      status: statusName(updated.status),
      action_taken: input.action,
      published,
      ...(publishError && { publish_error: publishError }),
    };
  }

  /** Hand the item to a named person. Whether that person is a member is checked by the Admin UI before it calls. */
  async reassign(organizationId: string, contentType: ContentType, contentId: string, actor: Actor, input: ReassignInput, log?: Log): Promise<WorkflowInstanceResponse> {
    const seen = await prisma.workflowInstance.findFirst({ where: { organizationId, contentType, contentId, status: 'IN_PROGRESS' }, select: { id: true } });
    if (!seen) throw ApiError.notFound('Workflow');

    const updated = await prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT "id" FROM "WorkflowInstance" WHERE "id" = ${seen.id} FOR UPDATE`;
      const instance = await tx.workflowInstance.findUnique({ where: { id: seen.id } });
      if (!instance || instance.status !== 'IN_PROGRESS') throw moved();
      await tx.workflowHistory.create({
        data: {
          instanceId: instance.id,
          fromStageId: instance.currentStageId,
          toStageId: instance.currentStageId,
          action: 'REASSIGN',
          actor: storedActor(actor),
          ...(input.comment && { comment: input.comment }),
        },
      });
      return tx.workflowInstance.update({
        where: { id: instance.id },
        data: {
          assignedTo: { id: input.assign_to_user_id, ...(input.assign_to_email && { email: input.assign_to_email }) },
          assignedToId: input.assign_to_user_id,
          assignedToRole: null,
        },
        include: { workflow: true, history: { orderBy: { createdAt: 'desc' } } },
      });
    });

    const stages = stagesOf(updated.workflow);
    await this.announce(organizationId, 'workflow.stage_changed', updated, stages, { action: 'reassign', actor, comment: input.comment }, log);
    // A reassignment always tells the person it now waits for
    await this.mailAssignee(organizationId, updated, actor, log, true);
    return this.formatInstance(updated, stages, true);
  }

  async cancelWorkflow(organizationId: string, contentType: ContentType, contentId: string, actor: Actor, comment?: string, log?: Log): Promise<ActionResultResponse> {
    return this.performAction(organizationId, contentType, contentId, actor, { action: 'cancel', comment }, log);
  }

  /**
   * Tell people an item is waiting at its stage (spec 051 follow-up). The addresses come from the caller: the API
   * does not know who holds a role, so the Admin UI (or any client) resolves a role to people and asks for this.
   * Plain text, a fixed shape, and only while a review is in progress.
   */
  async notifyReviewers(organizationId: string, contentType: ContentType, contentId: string, actor: Actor, input: { emails: string[]; message?: string | undefined }): Promise<{ sent: number }> {
    const instance = await prisma.workflowInstance.findFirst({ where: { organizationId, contentType, contentId, status: 'IN_PROGRESS' }, include: { workflow: true } });
    if (!instance) throw ApiError.notFound('Workflow');
    const send = currentMailer();
    if (!send) throw ApiError.badRequest('This server has no email configured (RESEND_API_KEY and FORMS_FROM), so it cannot send review mail.');
    const to = [...new Set(input.emails)];
    // A cap per environment, whoever calls and from wherever: this sends from the installation's own address
    for (const _address of to) {
      const allowed = await rateStore().hit(`workflow-mail:${organizationId}`, REVIEW_MAIL_PER_HOUR, 3_600_000);
      if (!allowed.ok) throw ApiError.rateLimited(allowed.retryAfter);
    }
    // One mail each, so nobody sees who else was asked
    const mail = await this.reviewMail(organizationId, instance, [], actor, input.message, 'asked');
    for (const address of to) await send({ ...mail, to: [address] });
    return { sent: to.length };
  }

  private async reviewMail(organizationId: string, instance: InstanceWith, to: string[], actor: Actor | null, message?: string, why: 'yours' | 'asked' = 'yours') {
    const stage = stagesOf(instance.workflow).find((s) => s.id === instance.currentStageId);
    const content = await locateContent(organizationId, instance.contentType, instance.contentId);
    const title = oneLine(content?.title ?? 'an item');
    const by = actor?.type === 'admin_user' ? actor.email : null;
    return {
      to,
      subject: `${instance.changesRequested ? 'Changes requested' : 'Review needed'}: ${title}`.slice(0, 250),
      text: [
        !instance.changesRequested
          ? `"${title}" is waiting for review.`
          : why === 'yours'
            ? `Changes were requested on "${title}". It is back with you to revise and submit again.`
            : `Changes were requested on "${title}". It is with its author to revise and submit again.`,
        '',
        `Workflow: ${oneLine(instance.workflow.name)}`,
        `Stage: ${oneLine(stage?.name ?? instance.currentStageId)}`,
        `Kind: ${contentTypeName(instance.contentType).replace('_', ' ')}`,
        ...(by ? [`Sent by: ${by}`] : []),
        ...(message ? ['', cleanText(message)] : []),
      ].join('\n'),
    };
  }

  /**
   * Mail the person an item was just handed to: its author when changes are requested, or whoever an Admin
   * reassigned it to. Those are the cases where the API has an address (people live in the Admin UI; a stage
   * names its people by id or by role, and `…/workflow/notify/` is how they are told). Never fails the action.
   */
  private async mailAssignee(organizationId: string, instance: InstanceWith, actor: Actor, log: Log = console, handedOver = false): Promise<void> {
    try {
      const person = instance.assignedTo as { email?: string } | null;
      if (instance.status !== 'IN_PROGRESS' || !(handedOver || instance.changesRequested) || !person?.email) return;
      // Not to the person who just acted
      if (actor.type === 'admin_user' && actor.email.toLowerCase() === person.email.toLowerCase()) return;
      const send = currentMailer();
      if (!send) return;
      if (!(await rateStore().hit(`workflow-mail:${organizationId}`, REVIEW_MAIL_PER_HOUR, 3_600_000)).ok) return;
      await send(await this.reviewMail(organizationId, instance, [person.email], actor));
    } catch (error) {
      log.error({ err: error instanceof Error ? error.message : 'error', instanceId: instance.id }, 'Could not send review mail');
    }
  }

  /** What is waiting for this actor: assigned to them, to their role, or open to their role at its stage. */
  async getMyAssignments(
    organizationId: string,
    actor: Actor,
    options: { contentType?: ContentType | undefined; page?: number; pageSize?: number } = {}
  ): Promise<{ assignments: MyAssignmentResponse[]; total: number }> {
    const page = options.page ?? 1;
    const pageSize = options.pageSize ?? 20;
    const instances = await prisma.workflowInstance.findMany({
      where: { organizationId, status: 'IN_PROGRESS', ...(options.contentType && { contentType: options.contentType }) },
      include: { workflow: true },
      orderBy: { stageEnteredAt: 'asc' },
      take: 2000,
    });

    const mine = instances.filter((instance) => {
      if (actor.type !== 'admin_user') return actor.type !== 'visitor';
      if (instance.assignedToId) return instance.assignedToId === actor.id;
      if (instance.assignedToRole) return instance.assignedToRole === actor.role;
      const stage = stagesOf(instance.workflow).find((s) => s.id === instance.currentStageId);
      return !!stage && ((stage.specificAssignees ?? []).includes(actor.id) || stage.assignableRoles.includes(actor.role));
    });

    const assignments: MyAssignmentResponse[] = [];
    for (const instance of mine.slice((page - 1) * pageSize, page * pageSize)) {
      const stages = stagesOf(instance.workflow);
      const stage = stages.find((s) => s.id === instance.currentStageId);
      const content = await locateContent(organizationId, instance.contentType, instance.contentId);
      assignments.push({
        id: instance.id,
        content: { type: contentTypeName(instance.contentType), id: instance.contentId, title: content?.title ?? 'Deleted item' },
        workflow: { id: instance.workflow.id, name: instance.workflow.name },
        current_stage: { id: instance.currentStageId, name: stage?.name ?? instance.currentStageId },
        status: instance.changesRequested ? 'changes_requested' : statusName(instance.status),
        assigned_to: (instance.assignedTo as { id: string; email?: string } | null) ?? null,
        assigned_to_role: instance.assignedToRole,
        waiting_since: instance.stageEnteredAt.toISOString(),
        available_actions: this.availableActions(instance, stages).map((a) => a.action),
      });
    }
    return { assignments, total: mine.length };
  }

  // ---------------------------------------------------------------------------------------------------------
  // Shapes and events
  // ---------------------------------------------------------------------------------------------------------

  /** Tell webhooks. Queued and retried by the webhook worker; a failure here never fails the action. */
  private async announce(
    organizationId: string,
    event: WebhookEventString,
    instance: InstanceWith,
    stages: WorkflowStage[],
    detail: { action: string; actor: Actor; previous?: WorkflowStage | undefined; comment?: string | undefined; title?: string | undefined },
    log: Log = console
  ): Promise<void> {
    try {
      const stage = stages.find((s) => s.id === instance.currentStageId);
      const title = detail.title ?? (await locateContent(organizationId, instance.contentType, instance.contentId))?.title;
      await webhooks.trigger(organizationId, event, {
        type: 'workflow',
        id: instance.id,
        content: { type: contentTypeName(instance.contentType), id: instance.contentId, ...(title && { title }) },
        workflow: { id: instance.workflow.id, name: instance.workflow.name },
        status: instance.changesRequested ? 'changes_requested' : statusName(instance.status),
        stage: stage ? { id: stage.id, name: stage.name } : null,
        previous_stage: detail.previous ? { id: detail.previous.id, name: detail.previous.name } : null,
        action: detail.action,
        actor: actorView(storedActor(detail.actor)),
        assigned_to: (instance.assignedTo as { id: string; email?: string } | null) ?? null,
        assigned_to_role: instance.assignedToRole,
        ...(detail.comment && { comment: detail.comment }),
      });
    } catch (error) {
      log.error({ err: error, event }, 'Failed to queue workflow webhook');
    }
  }

  private availableActions(instance: { status: WorkflowStatus; currentStageId: string; changesRequested: boolean }, stages: WorkflowStage[]): AvailableActionResponse[] {
    if (instance.status !== 'IN_PROGRESS') return [];
    if (instance.changesRequested) return [{ action: 'submit', label: 'Submit again' }, { action: 'cancel', label: 'Cancel' }];
    const stage = stages.find((s) => s.id === instance.currentStageId);
    if (!stage) return [{ action: 'cancel', label: 'Cancel' }];
    const out: AvailableActionResponse[] = stage.actions.map((a) => {
      const to = a.nextStageId ? stages.find((s) => s.id === a.nextStageId) : a.action === 'APPROVE' || a.action === 'SUBMIT' ? (stage.isFinal ? undefined : laterStage(stages, stage) ?? undefined) : undefined;
      return { action: actionName(a.action), label: a.label, next_stage: to?.name, requires_comment: a.requireComment || stage.requireComment || undefined };
    });
    if (stage.canSkip) {
      const to = laterStage(stages, stage);
      if (to) out.push({ action: 'skip', label: `Skip to ${to.name}`, next_stage: to.name });
    }
    out.push({ action: 'cancel', label: 'Cancel' });
    return out;
  }

  private formatWorkflow(workflow: WorkflowDefinition): WorkflowDefinitionResponse {
    return {
      id: workflow.id,
      name: workflow.name,
      description: workflow.description,
      content_types: workflow.contentTypes.map(contentTypeName),
      is_default: workflow.isDefault,
      is_active: workflow.isActive,
      stages: stagesOf(workflow).map(stageToApi),
      created_at: workflow.createdAt.toISOString(),
      updated_at: workflow.updatedAt.toISOString(),
    };
  }

  private formatInstance(instance: InstanceWith, stages: WorkflowStage[], includeHistory = false): WorkflowInstanceResponse {
    const stage = stages.find((s) => s.id === instance.currentStageId);
    const name = (id: string | null) => (id ? stages.find((s) => s.id === id)?.name ?? id : null);
    return {
      id: instance.id,
      content: { type: contentTypeName(instance.contentType), id: instance.contentId },
      workflow: { id: instance.workflow.id, name: instance.workflow.name },
      current_stage: { id: instance.currentStageId, name: stage?.name ?? instance.currentStageId, entered_at: instance.stageEnteredAt.toISOString() },
      status: instance.changesRequested && instance.status === 'IN_PROGRESS' ? 'changes_requested' : statusName(instance.status),
      assigned_to: (instance.assignedTo as { id: string; email?: string } | null) ?? null,
      assigned_to_role: instance.assignedToRole,
      started_by: actorView(instance.startedBy),
      started_at: instance.startedAt.toISOString(),
      completed_at: instance.completedAt?.toISOString() ?? null,
      available_actions: this.availableActions(instance, stages),
      ...(includeHistory && {
        history: (instance.history ?? []).map((h) => ({
          from_stage: name(h.fromStageId),
          to_stage: name(h.toStageId) ?? h.toStageId,
          action: actionName(h.action),
          actor: actorView(h.actor),
          comment: h.comment,
          timestamp: h.createdAt.toISOString(),
        })),
      }),
    };
  }
}

const moved = () => ApiError.conflict('This item moved on while you were acting. Reload and try again.');

function nameTaken(error: unknown, name: string): unknown {
  if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') {
    return ApiError.conflict(`A workflow named "${name}" already exists`);
  }
  return error;
}

export const workflowService = new WorkflowService();
