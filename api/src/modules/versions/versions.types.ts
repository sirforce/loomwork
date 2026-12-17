import { VersionStatus } from '@prisma/client';

export type ContentType = 'page' | 'post' | 'collection_item';

export interface VersionListItem {
  version_number: number;
  status: string;
  locale: string;
  change_summary: string | null;
  changed_fields: string[];
  created_at: string;
}

export interface VersionDetail {
  version_number: number;
  status: string;
  locale: string;
  data: Record<string, unknown>;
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
