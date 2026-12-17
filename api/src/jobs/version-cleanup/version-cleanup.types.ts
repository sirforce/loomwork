export interface VersionRetentionConfig {
  strategy: 'count' | 'days' | 'published_only';
  maxVersions?: number;
  retentionDays?: number;
  keepPublished: boolean;
  keepFirst: boolean;
}

export interface VersionCleanupJobData {
  organizationId?: string | undefined; // If not specified, cleanup all organizations
}

export interface VersionCleanupJobResult {
  organizationsProcessed: number;
  versionsDeleted: number;
}

export const DEFAULT_RETENTION_CONFIG: VersionRetentionConfig = {
  strategy: 'count',
  maxVersions: 50,
  keepPublished: true,
  keepFirst: true,
};
