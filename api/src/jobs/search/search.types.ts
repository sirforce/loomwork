/**
 * Search job types and interfaces
 */

export type SearchAction = 'create' | 'update' | 'delete' | 'reindex';

/**
 * Search index job data
 */
export interface SearchIndexJob {
  type: 'page' | 'post' | 'collection_item';
  id: string;
  action: SearchAction;
  organizationId?: string;
}

/**
 * Bulk reindex job data
 */
export interface SearchBulkReindexJob {
  type: 'page' | 'post' | 'collection_item' | 'all';
  organizationId: string;
  batchSize?: number;
}

export type SearchJobData = SearchIndexJob | SearchBulkReindexJob;

/**
 * Search job result
 */
export interface SearchJobResult {
  success: boolean;
  indexed?: number;
  deleted?: number;
  error?: string;
}
