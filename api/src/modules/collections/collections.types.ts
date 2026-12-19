import type { AccessInput, ContentAccess } from '../visitor-access/access.js';
import type { Collection, CollectionItem, CollectionItemVersion } from '@prisma/client';
import type { ResolvedSeo, SeoFields } from '../seo/seo.types.js';
import type { SeoFieldsInput } from '../seo/seo.schemas.js';

/**
 * Collection item with its versions included
 */
export interface CollectionItemWithVersions extends CollectionItem {
  collection: Collection;
  versions: CollectionItemVersion[];
}

/**
 * Options for listing collection items
 */
export interface ListCollectionOptions {
  page: number;
  pageSize: number;
  locale: string;
  preview: boolean;
  levels?: number | undefined;
  fieldFilters?: Record<string, string> | undefined;
  order?: string | undefined;
  /** Add `meta.seo` and `meta.seo_fields` (spec 039). */
  seo?: boolean | undefined;
}

/**
 * Input for creating a collection item
 */
export interface CreateCollectionItemInput {
  /** Who among the site's visitors may read it (spec 073). Public when left out. */
  access?: AccessInput | undefined;
  key: string;
  status: 'draft' | 'published';
  fields: Record<string, unknown>;
  locale?: string;
  seo?: SeoFieldsInput | undefined;
}

/**
 * Input for updating a collection item
 */
export interface UpdateCollectionItemInput {
  /** Spec 076: the version this save started from (a number, or one per locale). A newer one: 409 STALE_DRAFT. */
  base_version?: number | Record<string, number> | undefined;
  /** Who among the site's visitors may read it (spec 073). Left out: unchanged. */
  access?: AccessInput | undefined;
  status?: 'draft' | 'published' | undefined;
  fields?: Record<string, unknown> | undefined;
  locale?: string | undefined;
  seo?: SeoFieldsInput | undefined;
}

/**
 * Paginated result for collections
 */
export interface CollectionPaginatedResult {
  meta: {
    count: number;
    previous_page: number | null;
    next_page: number | null;
  };
  data: Record<string, CollectionItemResponse[]>;
}

/**
 * API response format for a collection item
 */
export interface CollectionItemResponse {
  meta: {
    id: number;
    /** Who among the site's visitors may read it (spec 073) */
    access?: ContentAccess;
    locale?: string;
    locale_fallback?: boolean;
    requested_locale?: string;
    /** Preview only: `published` or `draft` */
    status?: 'published' | 'draft';
    /** Preview only: the item is published and its newest version is a draft that is not live yet */
    has_unpublished_changes?: boolean;
    /** Preview only (spec 076) */
    version?: number;
    version_saved_at?: string | null;
    version_saved_by?: { type: string; name: string } | null;
    /** In meta so it can't collide with a collection field named "seo" (spec 039). */
    seo?: ResolvedSeo;
    seo_fields?: SeoFields | null;
  };
  [key: string]: unknown;
}

/**
 * Parse collection keys from query param
 */
export function parseCollectionKeys(keys: string | undefined): string[] {
  if (!keys) return [];
  return keys.split(',').map((k) => k.trim()).filter(Boolean);
}

/**
 * Parse field filters from query params
 * Supports: fields.name=value, fields.price[gte]=100
 */
export function parseFieldFilters(
  query: Record<string, unknown>
): Record<string, string> {
  const filters: Record<string, string> = {};

  for (const [key, value] of Object.entries(query)) {
    if (key.startsWith('fields.') && typeof value === 'string') {
      const fieldName = key.slice(7); // Remove "fields." prefix
      filters[fieldName] = value;
    }
  }

  return filters;
}

/**
 * Parse sort order from order string
 */
export function parseSortOrder(order: string): { field: string; direction: 'asc' | 'desc' } {
  if (order.startsWith('-')) {
    return { field: order.slice(1), direction: 'desc' };
  }
  return { field: order, direction: 'asc' };
}
