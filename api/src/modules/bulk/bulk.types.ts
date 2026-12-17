import type { ContentType, BulkOperationType, BulkOperationStatus } from '@prisma/client';

// =============================================================================
// API Input Types
// =============================================================================

export interface CreateBulkOperationInput {
  operation: string;
  content_type: string;
  content_ids: string[];
  parameters?: Record<string, unknown>;
}

export interface ExportParameters {
  format: 'json' | 'csv';
  include_versions?: boolean;
  include_media?: boolean;
}

export interface DuplicateParameters {
  suffix?: string;
  status?: 'draft' | 'published';
}

export interface UpdateFieldsParameters {
  fields: Record<string, unknown>;
}

export interface TagParameters {
  tags: string[];
}

export interface CategoryParameters {
  categories: string[];
}

export interface AuthorParameters {
  author_id: string;
}

export interface LocaleParameters {
  target_locale: string;
}

// =============================================================================
// API Response Types
// =============================================================================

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
  error_message?: string | null;
  download_url?: string;
  created_at: string;
  started_at: string | null;
  completed_at: string | null;
  created_by: {
    id: string;
    name: string;
  };
}

// A type alias (not an interface) so it is assignable to Prisma's JSON input types
export type BulkResultItem = {
  content_id: string;
  status: 'pending' | 'success' | 'failed';
  error?: string;
  new_id?: string; // For duplicate operations
};

export interface BulkOperationSummaryResponse {
  id: string;
  operation: string;
  content_type: string;
  total_items: number;
  status: string;
  created_at: string;
}

export interface CancelBulkOperationResponse {
  id: string;
  status: string;
  processed_items: number;
  message: string;
}

// =============================================================================
// List Options
// =============================================================================

export interface ListBulkOperationsOptions {
  status?: BulkOperationStatus | undefined;
  operation?: BulkOperationType | undefined;
  contentType?: ContentType | undefined;
  page?: number | undefined;
  pageSize?: number | undefined;
}

// =============================================================================
// Internal Types
// =============================================================================

export interface BulkOperationJobData {
  bulkOperationId: string;
}

export interface BulkOperationJobResult {
  status: BulkOperationStatus;
  processedItems: number;
  successCount: number;
  failureCount: number;
}

// =============================================================================
// Rate Limits
// =============================================================================

export const BULK_OPERATION_LIMITS: Record<BulkOperationType, number> = {
  PUBLISH: 100,
  UNPUBLISH: 100,
  DELETE: 50,
  HARD_DELETE: 25,
  UPDATE_FIELDS: 100,
  ADD_TAGS: 100,
  REMOVE_TAGS: 100,
  ADD_CATEGORIES: 100,
  CHANGE_AUTHOR: 100,
  EXPORT: 500,
  DUPLICATE: 50,
  MOVE_LOCALE: 100,
  WORKFLOW_SUBMIT: 100,
};
