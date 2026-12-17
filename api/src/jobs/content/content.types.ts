/**
 * Content job types and interfaces
 */

export type ContentType = 'page' | 'post' | 'collection_item';
export type ContentAction = 'create' | 'update' | 'delete';

/**
 * Base content job data
 */
export interface ContentJobBase {
  type: ContentType;
  action: ContentAction;
  organizationId: string;
  requestId: string;
}

/**
 * Content create job data
 */
export interface ContentCreateJob extends ContentJobBase {
  action: 'create';
  data: {
    slug?: string;
    pageType?: string;
    collectionKey?: string;
    status: 'draft' | 'published';
    fields: Record<string, unknown>;
    locale?: string;
    // Post-specific fields
    author?: string;
    categories?: string[];
    tags?: string[];
  };
}

/**
 * Content update job data
 */
export interface ContentUpdateJob extends ContentJobBase {
  action: 'update';
  contentId: string;
  data: {
    status?: 'draft' | 'published';
    fields?: Record<string, unknown>;
    locale?: string;
    // Post-specific fields
    author?: string;
    categories?: string[];
    tags?: string[];
  };
}

/**
 * Content delete job data
 */
export interface ContentDeleteJob extends ContentJobBase {
  action: 'delete';
  contentId: string;
  slug?: string;
}

export type ContentJobData = ContentCreateJob | ContentUpdateJob | ContentDeleteJob;

/**
 * Content job result
 */
export interface ContentJobResult {
  success: boolean;
  contentId?: string;
  slug?: string;
  message?: string;
  error?: string;
}
