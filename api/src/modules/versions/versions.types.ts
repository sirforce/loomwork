import { VersionStatus } from '@prisma/client';
import type { BaseVersion } from './stale.js';

/** Who saved a version: what kind of actor and a name to show (a person's address). Null before spec 076. */
export type VersionSavedBy = { type: string; name: string } | null;

export type ContentType = 'page' | 'post' | 'collection_item';

export interface VersionListItem {
  version_number: number;
  status: string;
  /** Not on the site: a saved draft, or a version restored as one */
  is_draft: boolean;
  /** What a site is shown in this locale now */
  live: boolean;
  saved_by: VersionSavedBy;
  locale: string;
  change_summary: string | null;
  changed_fields: string[];
  created_at: string;
}

export interface VersionDetail {
  version_number: number;
  status: string;
  /** Not on the site: a saved draft, or a version restored as one */
  is_draft: boolean;
  /** What a site is shown in this locale now */
  live: boolean;
  saved_by: VersionSavedBy;
  locale: string;
  data: Record<string, unknown>;
  /** The SEO fields saved with it (spec 039), restored with it */
  seo: Record<string, unknown> | null;
  change_summary: string | null;
  changed_fields: string[];
  created_at: string;
}

export interface VersionListResponse {
  data: VersionListItem[];
  meta: {
    count: number;
    current_page: number;
    total_pages: number;
  };
}

export interface VersionDetailResponse {
  data: VersionDetail;
}

export interface FieldChange {
  field: string;
  type: 'added' | 'modified' | 'removed';
  from: unknown;
  to: unknown;
}

export interface VersionComparison {
  from_version: number;
  to_version: number;
  changes: FieldChange[];
  summary: {
    added: number;
    modified: number;
    removed: number;
  };
}

export interface VersionCompareResponse {
  data: VersionComparison;
}

export interface RestoreVersionRequest {
  restore_as: 'draft' | 'published';
  change_summary?: string | undefined;
  /** The newest version the caller has seen (spec 076): a newer one refuses the restore with 409 STALE_DRAFT */
  base_version?: BaseVersion | undefined;
}

export interface RestoreVersionResponse {
  status: 'accepted';
  message: string;
  new_version_number: number;
}

export interface VersionListOptions {
  locale?: string | undefined;
  status?: VersionStatus | undefined;
  page?: number | undefined;
  page_size?: number | undefined;
}

export interface VersionRetentionConfig {
  strategy: 'count' | 'days' | 'published_only';
  maxVersions?: number;
  retentionDays?: number;
  keepPublished: boolean;
  keepFirst: boolean;
}

export interface ChangeDetectionResult {
  changedFields: string[];
  changeSummary: string;
}
