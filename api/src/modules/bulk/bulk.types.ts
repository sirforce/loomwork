/**
 * Bulk operations (spec 017; identities and real content actions from spec 051): one action applied to many
 * items in the background, with per-item results.
 */
import { z } from 'zod';
import type { BulkOperationType, BulkOperationStatus, ContentType } from '@prisma/client';

/** What can be run. Each goes through the same services as the single-item routes. */
export const BULK_OPERATIONS = [
  'publish', 'unpublish', 'delete', 'hard_delete', 'update_fields', 'duplicate', 'move_locale', 'export',
  'add_tags', 'remove_tags', 'add_categories', 'change_author', 'workflow_submit',
] as const;
export type BulkOperationName = (typeof BULK_OPERATIONS)[number];

/** Operations that only make sense for posts */
export const POST_ONLY: ReadonlySet<BulkOperationName> = new Set(['add_tags', 'remove_tags', 'add_categories', 'change_author']);
/** Operations that need the Admin role (the rest need Editor): what removes content, and what takes it out */
export const ADMIN_OPERATIONS: ReadonlySet<BulkOperationName> = new Set(['delete', 'hard_delete', 'export']);

export const BULK_OPERATION_LIMITS: Record<BulkOperationName, number> = {
  publish: 100,
  unpublish: 100,
  delete: 50,
  hard_delete: 25,
  update_fields: 100,
  duplicate: 50,
  move_locale: 100,
  export: 100,
  add_tags: 100,
  remove_tags: 100,
  add_categories: 100,
  change_author: 100,
  workflow_submit: 100,
};

const slug = z.string().regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/).max(255);
const id = z.string().regex(/^[A-Za-z0-9_-]{1,64}$/);
const locale = z.string().regex(/^[a-zA-Z]{2,3}(?:-[a-zA-Z0-9]{2,8})*$/);

export const createBulkSchema = z
  .object({
    operation: z.string().max(40),
    content_type: z.enum(['page', 'post', 'collection_item']),
    content_ids: z.array(id).min(1).max(500),
    parameters: z
      .object({
        tags: z.array(slug).min(1).max(50).optional(),
        categories: z.array(slug).min(1).max(50).optional(),
        author_id: id.optional(),
        workflow_id: id.optional(),
        /** update_fields: the fields to set, checked against each item's type by the content service */
        fields: z.record(z.string().regex(/^[a-z][a-z0-9_]{0,99}$/i), z.unknown()).refine((v) => Object.keys(v).length >= 1 && Object.keys(v).length <= 50, 'between 1 and 50 fields').optional(),
        locale: locale.optional(),
        /** update_fields: publish the change; by default it is saved as a draft */
        publish: z.boolean().optional(),
        /** move_locale */
        from_locale: locale.optional(),
        to_locale: locale.optional(),
        /** hard_delete: must be true */
        confirm: z.boolean().optional(),
      })
      .strict()
      .optional(),
  })
  .strict();

export const listBulkQuery = z.object({
  status: z.enum(['pending', 'in_progress', 'completed', 'failed', 'cancelled', 'partially_completed']).optional(),
  operation: z.enum(BULK_OPERATIONS).optional(),
  content_type: z.enum(['page', 'post', 'collection_item']).optional(),
  page: z.coerce.number().int().min(1).max(10_000).default(1),
  page_size: z.coerce.number().int().min(1).max(100).default(20),
});

export type CreateBulkOperationInput = z.infer<typeof createBulkSchema>;

export type BulkResultItem = {
  content_id: string;
  status: 'pending' | 'success' | 'failed';
  error?: string;
  /** duplicate: the copy; export: the item, as an export names it (`page:landing/home`) */
  item?: string;
};

export interface BulkOperationResponse {
  id: string;
  operation: string;
  content_type: string;
  total_items: number;
  processed_items: number;
  success_count: number;
  failure_count: number;
  status: string;
  progress_percent: number;
  results?: BulkResultItem[];
  error_message: string | null;
  created_at: string;
  started_at: string | null;
  completed_at: string | null;
  created_by: { type: string; id: string; email?: string; label?: string };
}

export interface CancelBulkOperationResponse {
  id: string;
  status: string;
  processed_items: number;
  message: string;
}

export interface ListBulkOperationsOptions {
  status?: BulkOperationStatus | undefined;
  operation?: BulkOperationType | undefined;
  contentType?: ContentType | undefined;
  page?: number | undefined;
  pageSize?: number | undefined;
}
