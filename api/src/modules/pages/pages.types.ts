import type { AccessInput, ContentAccess } from '../visitor-access/access.js';
import type { Page, PageVersion, PageType } from '@prisma/client';
import type { ResolvedSeo, SeoFields } from '../seo/seo.types.js';
import type { SeoFieldsInput } from '../seo/seo.schemas.js';

/**
 * Page with its versions included
 */
export interface PageWithVersions extends Page {
  pageType: PageType | null;
  versions: PageVersion[];
}

/**
 * Options for listing pages
 */
export interface ListPagesOptions {
  page: number;
  pageSize: number;
  locale: string;
  preview: boolean;
  levels?: number | undefined;
  fieldFilters?: Record<string, string> | undefined;
  order?: string | undefined;
  /** Add the resolved `seo` block and raw `seo_fields` (spec 039). */
  seo?: boolean | undefined;
}

/**
 * Options for getting a single page
 */
export interface GetPageOptions {
  locale: string;
  preview: boolean;
  levels: number;
  /** Add the resolved `seo` block and raw `seo_fields` (spec 039). */
  seo?: boolean | undefined;
  /** Spec 072: for `{page_number}` */
  pageNumber?: number | undefined;
}

/**
 * Options for searching pages
 */
export interface SearchPagesOptions {
  page: number;
  pageSize: number;
  locale: string;
  pageType?: string | undefined;
  preview?: boolean | undefined;
}

/**
 * Input for creating a page
 */
export interface CreatePageInput {
  page_type: string | null;
  slug: string;
  status: 'draft' | 'published';
  fields: Record<string, unknown>;
  locale?: string;
  /** SEO values (spec 039); with localized fields they apply to every locale given. */
  seo?: SeoFieldsInput | undefined;
  /** Who among the site's visitors may read it (spec 073). Public when left out. */
  access?: AccessInput | undefined;
}

/**
 * Input for updating a page
 */
export interface UpdatePageInput {
  /** Spec 076: the version this save started from (a number, or one per locale). A newer one: 409 STALE_DRAFT. */
  base_version?: number | Record<string, number> | undefined;
  status?: 'draft' | 'published' | undefined;
  fields?: Record<string, unknown> | undefined;
  locale?: string | undefined;
  /** Merged into the stored SEO values; null clears a key (spec 039). */
  seo?: SeoFieldsInput | undefined;
  /** New slug; a published page that moves gets a 301 from its old URL. */
  slug?: string | undefined;
  /** Who among the site's visitors may read it (spec 073). Left out: unchanged. */
  access?: AccessInput | undefined;
}

/**
 * Paginated result
 */
export interface PaginatedResult<T> {
  meta: {
    count: number;
    previous_page: number | null;
    next_page: number | null;
  };
  data: T[];
}

/**
 * API response format for a page
 */
export interface PageResponse {
  slug: string;
  /** The version's title (for navigation, listings and headings) */
  title?: string;
  page_type: string | null;
  status: string;
  published: string | null;
  updated: string;
  /** Who among the site's visitors may read it (spec 073) */
  access?: ContentAccess;
  fields: Record<string, unknown>;
  locale?: string;
  locale_fallback?: boolean;
  requested_locale?: string;
  seo?: ResolvedSeo;
  seo_fields?: SeoFields | null;
  /** Preview only: the page is published and its newest version is a draft that is not live yet */
  has_unpublished_changes?: boolean;
  /** Preview only (spec 076): the newest version of the text shown, and who saved it. `base_version` of a save. */
  version?: number;
  version_saved_at?: string | null;
  version_saved_by?: { type: string; name: string } | null;
  /** Preview only, doc pages only (spec 075): where the page is in the documentation */
  doc?: { workspace: string; version: string; slug: string; path: string };
}

/**
 * Reference resolution levels
 */
export type ReferenceLevel = 1 | 2 | 3 | 4 | 5;

/**
 * Field filter format
 */
export interface FieldFilter {
  field: string;
  value: string;
}

/**
 * Sort order
 */
export interface SortOrder {
  field: string;
  direction: 'asc' | 'desc';
}

/**
 * Parse sort order from order string
 * e.g., "-published" => { field: "published", direction: "desc" }
 */
export function parseSortOrder(order: string): SortOrder {
  if (order.startsWith('-')) {
    return { field: order.slice(1), direction: 'desc' };
  }
  return { field: order, direction: 'asc' };
}

/**
 * Parse field filters from query params
 * e.g., { "fields.category": "tech" } => { category: "tech" }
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
