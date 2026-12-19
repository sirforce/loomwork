/**
 * Bulk operations (spec 017; rebuilt on spec 051).
 *
 * - Who started an operation is a stored actor. Only that person, or an Admin, can cancel it.
 * - Every item is found inside the organization and changed through the same services as the single-item routes
 *   (content-by-id), so a bulk publish makes versions and fires webhooks like any other publish.
 * - Running is idempotent: an item's result is saved as soon as it is done, and a job that is retried after a
 *   crash carries on with the items still pending. Cancelling stops before the next item.
 */
import { gateContentChange } from '../content/hooks.js';
import { runWithHookActor } from '../../shared/hooks/context.js';
import { Prisma } from '@prisma/client';
import type { BulkOperation, BulkOperationType, ContentType } from '@prisma/client';
import { prisma } from '../../shared/database/client.js';
import { ApiError } from '../../shared/errors/index.js';
import { actorHasRole, actorView, readStoredActor, sameActor, storedActor, type Actor } from '../../shared/actor/index.js';
import { announcePostChange, checkPostFields, contentTypeName, copyLocaleById, deleteById, duplicateById, hardDeleteById, publishById, requireContent, selectorOf, unpublishById, updateFieldsById } from '../content/by-id.js';
import { exportPackage } from '../transfer/export.service.js';
import { workflowService } from '../workflow/workflow.service.js';
import { recordAuditEvent } from '../../shared/audit/writer.js';
import {
  ADMIN_OPERATIONS,
  BULK_OPERATION_LIMITS,
  BULK_OPERATIONS,
  POST_ONLY,
  type BulkOperationName,
  type BulkOperationResponse,
  type BulkResultItem,
  type CancelBulkOperationResponse,
  type CreateBulkOperationInput,
  type ListBulkOperationsOptions,
} from './bulk.types.js';

type Log = { error: (...args: unknown[]) => void };

const ENQUEUE_TIMEOUT_MS = 5000;

const text = (v: unknown): string => (typeof v === 'string' ? v : '');

/** The parameters each operation takes */
const PARAMETERS: Partial<Record<BulkOperationName, string[]>> = {
  add_tags: ['tags'],
  remove_tags: ['tags'],
  add_categories: ['categories'],
  change_author: ['author_id'],
  workflow_submit: ['workflow_id'],
  update_fields: ['fields', 'locale', 'publish'],
  move_locale: ['from_locale', 'to_locale'],
  hard_delete: ['confirm'],
};

const CONTENT_TO_DB: Record<string, ContentType> = { page: 'PAGE', post: 'POST', collection_item: 'COLLECTION_ITEM' };
const toDb = (name: BulkOperationName) => name.toUpperCase() as BulkOperationType;
const fromDb = (op: BulkOperationType) => op.toLowerCase();

/** How a new operation reaches the worker. Replaced in tests, which run operations inline. */
let enqueue: (bulkId: string) => Promise<unknown> = async (bulkId) => {
  const { queueBulkOperation } = await import('../../jobs/bulk/bulk.queue.js');
  return queueBulkOperation(bulkId);
};
export function setBulkEnqueue(fn: typeof enqueue): void {
  enqueue = fn;
}

export class BulkService {
  async createBulkOperation(organizationId: string, actor: Actor, input: CreateBulkOperationInput): Promise<BulkOperationResponse> {
    if (!(BULK_OPERATIONS as readonly string[]).includes(input.operation)) {
      throw ApiError.badRequest(`operation must be one of: ${BULK_OPERATIONS.join(', ')}`);
    }
    const operation = input.operation as BulkOperationName;
    if (ADMIN_OPERATIONS.has(operation) && !actorHasRole(actor, 'ADMIN')) {
      throw ApiError.forbidden(`Admin role or higher is required for a bulk ${operation}`);
    }
    if (POST_ONLY.has(operation) && input.content_type !== 'post') {
      throw ApiError.badRequest(`"${operation}" is only available for posts`);
    }
    const parameters = input.parameters ?? {};
    // A parameter that the operation does not take is a mistake, not something to ignore
    const stray = Object.keys(parameters).filter((k) => !(PARAMETERS[operation] ?? []).includes(k));
    if (stray.length) throw ApiError.badRequest(`"${operation}" does not take ${stray.map((k) => `parameters.${k}`).join(', ')}`);
    if ((operation === 'add_tags' || operation === 'remove_tags') && !parameters.tags) throw ApiError.badRequest('parameters.tags is required');
    if (operation === 'add_categories' && !parameters.categories) throw ApiError.badRequest('parameters.categories is required');
    if (operation === 'change_author' && !parameters.author_id) throw ApiError.badRequest('parameters.author_id is required');
    if (operation === 'update_fields' && !parameters.fields) throw ApiError.badRequest('parameters.fields is required');
    // A post has a fixed set of fields: a wrong one is refused now, not once per item
    if (operation === 'update_fields' && input.content_type === 'post') checkPostFields(parameters.fields!);
    if (operation === 'move_locale' && (!parameters.from_locale || !parameters.to_locale)) throw ApiError.badRequest('parameters.from_locale and parameters.to_locale are required');
    if (operation === 'hard_delete' && parameters.confirm !== true) {
      throw ApiError.badRequest('A permanent delete cannot be undone. Send parameters.confirm: true to go ahead. Only items already in the trash are removed.');
    }

    const contentIds = [...new Set(input.content_ids)];
    const limit = BULK_OPERATION_LIMITS[operation];
    if (contentIds.length > limit) throw ApiError.badRequest(`At most ${limit} items in one "${operation}" operation`);

    const results: BulkResultItem[] = contentIds.map((id) => ({ content_id: id, status: 'pending' }));
    const created = await prisma.bulkOperation.create({
      data: {
        organizationId,
        operation: toDb(operation),
        contentType: CONTENT_TO_DB[input.content_type]!,
        contentIds,
        parameters: Object.keys(parameters).length > 0 ? (parameters as Prisma.InputJsonObject) : Prisma.DbNull,
        totalItems: contentIds.length,
        results,
        createdBy: storedActor(actor),
      },
    });

    try {
      // A queue that cannot be reached waits rather than fails: give it a few seconds, then say so
      await Promise.race([
        enqueue(created.id),
        new Promise((_, reject) => setTimeout(() => reject(new Error('The queue did not answer')), ENQUEUE_TIMEOUT_MS).unref()),
      ]);
    } catch (error) {
      // Nothing will ever pick it up: say so on the record instead of leaving it pending for ever
      const failed = await prisma.bulkOperation.update({
        where: { id: created.id },
        data: { status: 'FAILED', completedAt: new Date(), errorMessage: 'The operation could not be queued. Nothing was changed.' },
      });
      void error;
      return this.format(failed);
    }
    return this.format(created);
  }

  async getBulkOperation(organizationId: string, bulkId: string): Promise<BulkOperationResponse> {
    const operation = await prisma.bulkOperation.findFirst({ where: { id: bulkId, organizationId } });
    if (!operation) throw ApiError.notFound('Bulk operation');
    return this.format(operation);
  }

  async listBulkOperations(organizationId: string, options: ListBulkOperationsOptions = {}): Promise<{ operations: BulkOperationResponse[]; total: number }> {
    const page = options.page ?? 1;
    const pageSize = options.pageSize ?? 20;
    const where: Prisma.BulkOperationWhereInput = {
      organizationId,
      ...(options.status && { status: options.status }),
      ...(options.operation && { operation: options.operation }),
      ...(options.contentType && { contentType: options.contentType }),
    };
    const [operations, total] = await Promise.all([
      prisma.bulkOperation.findMany({ where, orderBy: { createdAt: 'desc' }, skip: (page - 1) * pageSize, take: pageSize }),
      prisma.bulkOperation.count({ where }),
    ]);
    // The list leaves per-item results out; fetch one operation for those
    return { operations: operations.map((op) => this.format(op, false)), total };
  }

  /** Stop before the next item. Items already done stay done. The person who started it, or an Admin. */
  async cancelBulkOperation(organizationId: string, bulkId: string, actor: Actor): Promise<CancelBulkOperationResponse> {
    const operation = await prisma.bulkOperation.findFirst({ where: { id: bulkId, organizationId } });
    if (!operation) throw ApiError.notFound('Bulk operation');
    if (!actorHasRole(actor, 'ADMIN') && !sameActor(storedActor(actor), readStoredActor(operation.createdBy))) {
      throw ApiError.forbidden('Only the person who started this operation, or an Admin, can cancel it');
    }
    const { count } = await prisma.bulkOperation.updateMany({
      where: { id: bulkId, organizationId, status: { in: ['PENDING', 'IN_PROGRESS'] } },
      data: { status: 'CANCELLED', completedAt: new Date() },
    });
    if (count === 0) throw ApiError.conflict('This operation has already finished');
    const after = await prisma.bulkOperation.findUniqueOrThrow({ where: { id: bulkId } });
    return {
      id: after.id,
      status: 'cancelled',
      processed_items: after.processedItems,
      message: `Cancelled. ${after.processedItems} of ${after.totalItems} items were already processed and stay as they are.`,
    };
  }

  /**
   * Run an operation (called by the worker). Safe to call again for the same operation: finished and cancelled
   * operations are left alone, and one that was interrupted carries on with the items still pending.
   */
  async run(bulkId: string, log: Log = console): Promise<{ status: string; processedItems: number; successCount: number; failureCount: number }> {
    await prisma.bulkOperation.updateMany({ where: { id: bulkId, status: 'PENDING' }, data: { status: 'IN_PROGRESS', startedAt: new Date() } });
    const operation = await prisma.bulkOperation.findUnique({ where: { id: bulkId } });
    if (!operation || operation.status !== 'IN_PROGRESS') {
      return { status: operation?.status ?? 'MISSING', processedItems: operation?.processedItems ?? 0, successCount: operation?.successCount ?? 0, failureCount: operation?.failureCount ?? 0 };
    }

    const saved = Array.isArray(operation.results) ? (operation.results as BulkResultItem[]) : [];
    const results: BulkResultItem[] = operation.contentIds.map((id) => saved.find((r) => r.content_id === id) ?? { content_id: id, status: 'pending' });
    const actor = this.actorOf(operation);
    const count = () => ({
      processedItems: results.filter((r) => r.status !== 'pending').length,
      successCount: results.filter((r) => r.status === 'success').length,
      failureCount: results.filter((r) => r.status === 'failed').length,
    });

    for (const result of results) {
      if (result.status !== 'pending') continue;
      try {
        // Spec 067: hooks are told who started the operation, not "system"
        const item = await runWithHookActor(actor, () => this.processItem(operation.organizationId, operation.operation, operation.contentType, result.content_id, operation.parameters as Record<string, unknown> | null, actor, log));
        result.status = 'success';
        if (item) result.item = item;
      } catch (error) {
        result.status = 'failed';
        // Our own errors are written for people; anything else is logged, not shown
        if (error instanceof ApiError) result.error = error.message;
        else {
          result.error = 'This item could not be processed';
          log.error({ err: error, bulkId, contentId: result.content_id }, 'Bulk operation item failed');
        }
      }
      // Saved only while still in progress: a cancel in between wins, and we stop
      const { count: still } = await prisma.bulkOperation.updateMany({ where: { id: bulkId, status: 'IN_PROGRESS' }, data: { ...count(), results } });
      if (still === 0) return { status: 'CANCELLED', ...count() };
    }

    const totals = count();
    const status = totals.failureCount === 0 ? 'COMPLETED' : totals.successCount === 0 ? 'FAILED' : 'PARTIALLY_COMPLETED';
    const { count: finished } = await prisma.bulkOperation.updateMany({
      where: { id: bulkId, status: 'IN_PROGRESS' },
      data: { ...totals, results, status, completedAt: new Date(), ...(status === 'FAILED' && { errorMessage: 'No item could be processed' }) },
    });
    if (finished > 0) {
      // What a background run changed is in the audit log once, with counts (the items are on the operation)
      recordAuditEvent({
        organizationId: operation.organizationId,
        actorType: 'system',
        actorLabel: 'bulk',
        action: `bulk.${status === 'FAILED' ? 'failed' : 'completed'}`,
        outcome: status === 'FAILED' ? 'failure' : 'success',
        resourceType: 'bulk_operation',
        resourceId: operation.id,
        metadata: { operation: fromDb(operation.operation), content_type: contentTypeName(operation.contentType), succeeded: totals.successCount, failed: totals.failureCount, started_by: readStoredActor(operation.createdBy).id },
      });
    }
    return { status: finished === 0 ? 'CANCELLED' : status, ...totals };
  }

  /**
   * The package of an export operation: the items it found, as they are now. Built on request, never stored.
   * Media are referenced, not embedded (use the export routes for a package with files).
   */
  async exportDownload(organizationId: string, bulkId: string) {
    const operation = await prisma.bulkOperation.findFirst({ where: { id: bulkId, organizationId } });
    if (!operation || operation.operation !== 'EXPORT') throw ApiError.notFound('Bulk operation');
    if (['PENDING', 'IN_PROGRESS'].includes(operation.status)) throw ApiError.conflict('This export has not finished yet');
    const items = (Array.isArray(operation.results) ? (operation.results as BulkResultItem[]) : []).filter((r) => r.status === 'success' && r.item).map((r) => r.item!);
    if (items.length === 0) throw ApiError.conflict('This export found nothing to package');
    return exportPackage(organizationId, { items, includeMedia: 'reference' });
  }

  /** The job gave up (every attempt threw): say so on the operation instead of leaving it in progress. */
  async abandon(bulkId: string): Promise<void> {
    await prisma.bulkOperation.updateMany({
      where: { id: bulkId, status: { in: ['PENDING', 'IN_PROGRESS'] } },
      data: { status: 'FAILED', completedAt: new Date(), errorMessage: 'The operation stopped before it finished. Items already processed stay as they are; start it again for the rest.' },
    });
  }

  /** One item, inside its organization, through the same code as the single-item routes. */
  async processItem(
    organizationId: string,
    operation: BulkOperationType,
    contentType: ContentType,
    contentId: string,
    parameters: Record<string, unknown> | null,
    actor: Actor = { type: 'system', id: 'bulk' },
    log?: Log
  ): Promise<string | void> {
    switch (operation) {
      case 'UPDATE_FIELDS':
        await updateFieldsById(organizationId, contentType, contentId, { fields: (parameters?.fields ?? {}) as Record<string, unknown>, locale: parameters?.locale as string | undefined, publish: parameters?.publish === true }, log);
        return;
      case 'DUPLICATE':
        return duplicateById(organizationId, contentType, contentId, log);
      case 'MOVE_LOCALE':
        await copyLocaleById(organizationId, contentType, contentId, text(parameters?.from_locale), text(parameters?.to_locale), log);
        return;
      case 'HARD_DELETE':
        await hardDeleteById(organizationId, contentType, contentId);
        return;
      case 'EXPORT':
        // Checked now, packaged when it is downloaded: nothing is stored
        return selectorOf(await requireContent(organizationId, contentType, contentId));
      case 'PUBLISH':
        await publishById(organizationId, contentType, contentId, log);
        return;
      case 'UNPUBLISH':
        await unpublishById(organizationId, contentType, contentId, log);
        return;
      case 'DELETE':
        await deleteById(organizationId, contentType, contentId, log);
        return;
      case 'WORKFLOW_SUBMIT':
        await workflowService.startWorkflow(organizationId, contentType, contentId, actor, { workflow_id: parameters?.workflow_id as string | undefined }, log);
        return;
      case 'ADD_TAGS':
      case 'REMOVE_TAGS':
      case 'ADD_CATEGORIES':
      case 'CHANGE_AUTHOR': {
        if (contentType !== 'POST') throw ApiError.badRequest('This operation is only available for posts');
        const post = await requireContent(organizationId, 'POST', contentId);
        // Spec 067: these change a post without going through its update, so the gates are asked here
        if (post.kind === 'post') await gateContentChange('post', 'update', organizationId, { type: 'post', id: post.id, slug: post.slug }, operation === 'CHANGE_AUTHOR' ? { author_id: parameters?.author_id } : operation === 'ADD_CATEGORIES' ? { add_categories: parameters?.categories } : { [operation === 'ADD_TAGS' ? 'add_tags' : 'remove_tags']: parameters?.tags });
        if (operation === 'CHANGE_AUTHOR') await this.changeAuthor(organizationId, post.id, String(parameters?.author_id ?? ''));
        else if (operation === 'ADD_CATEGORIES') await this.addCategories(organizationId, post.id, (parameters?.categories as string[]) ?? []);
        else await this.changeTags(organizationId, post.id, (parameters?.tags as string[]) ?? [], operation === 'ADD_TAGS');
        await announcePostChange(organizationId, post, log);
        return;
      }
      default:
        throw ApiError.badRequest(`The "${fromDb(operation)}" bulk operation is not available`);
    }
  }

  private async changeTags(organizationId: string, postId: string, slugs: string[], add: boolean): Promise<void> {
    const tags = await prisma.tag.findMany({ where: { organizationId, slug: { in: slugs } }, select: { id: true, slug: true } });
    const missing = slugs.filter((s) => !tags.some((t) => t.slug === s));
    if (add && missing.length > 0) throw ApiError.badRequest(`No tag ${missing.map((s) => `"${s}"`).join(', ')}`);
    if (add) {
      await prisma.postTag.createMany({ data: tags.map((t) => ({ postId, tagId: t.id })), skipDuplicates: true });
    } else {
      await prisma.postTag.deleteMany({ where: { postId, tagId: { in: tags.map((t) => t.id) } } });
    }
  }

  private async addCategories(organizationId: string, postId: string, slugs: string[]): Promise<void> {
    const categories = await prisma.category.findMany({ where: { organizationId, slug: { in: slugs } }, select: { id: true, slug: true } });
    const missing = slugs.filter((s) => !categories.some((c) => c.slug === s));
    if (missing.length > 0) throw ApiError.badRequest(`No category ${missing.map((s) => `"${s}"`).join(', ')}`);
    await prisma.postCategory.createMany({ data: categories.map((c) => ({ postId, categoryId: c.id })), skipDuplicates: true });
  }

  private async changeAuthor(organizationId: string, postId: string, authorId: string): Promise<void> {
    const author = await prisma.author.findFirst({ where: { id: authorId, organizationId }, select: { id: true } });
    if (!author) throw ApiError.badRequest('No such author');
    await prisma.post.updateMany({ where: { id: postId, organizationId }, data: { authorId: author.id } });
  }

  /** The person or key that started the operation, for actions that record one (sending for review). */
  private actorOf(operation: BulkOperation): Actor {
    const by = readStoredActor(operation.createdBy);
    if (by.type === 'admin_user') return { type: 'admin_user', id: by.id, email: by.email, role: 'EDITOR' };
    return by;
  }

  private format(operation: BulkOperation, withResults = true): BulkOperationResponse {
    const results = Array.isArray(operation.results) ? (operation.results as BulkResultItem[]) : [];
    return {
      id: operation.id,
      operation: fromDb(operation.operation),
      content_type: contentTypeName(operation.contentType),
      total_items: operation.totalItems,
      processed_items: operation.processedItems,
      success_count: operation.successCount,
      failure_count: operation.failureCount,
      status: operation.status.toLowerCase(),
      progress_percent: operation.totalItems > 0 ? Math.round((operation.processedItems / operation.totalItems) * 100) : 0,
      ...(withResults && { results }),
      error_message: operation.errorMessage,
      created_at: operation.createdAt.toISOString(),
      started_at: operation.startedAt?.toISOString() ?? null,
      completed_at: operation.completedAt?.toISOString() ?? null,
      created_by: actorView(operation.createdBy),
    };
  }
}

export const bulkService = new BulkService();
