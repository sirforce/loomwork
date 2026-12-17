/**
 * Types for version-related operations
 */
export interface VersionedContent {
  id: string;
  locale: string;
  isDraft: boolean;
  createdAt: Date;
}

export interface VersionQuery {
  locale?: string;
  isDraft?: boolean;
}

export interface VersionWhereClause {
  locale: string;
  isDraft: boolean;
}

/**
 * Build a where clause for fetching versions based on preview mode
 */
export function getVersionWhere(options: {
  locale?: string;
  preview?: boolean;
}): VersionWhereClause {
  const { locale = 'en', preview = false } = options;
  return {
    locale,
    isDraft: preview,
  };
}

/**
 * Build an orderBy clause to get the most recent version first
 */
export function orderByLatest(): { createdAt: 'desc' } {
  return { createdAt: 'desc' };
}

/**
 * Build include clause for fetching content with its latest version
 */
export function includeLatestVersion(
  versionRelation: string,
  options: VersionQuery = {}
): Record<string, { where?: Record<string, unknown>; orderBy: { createdAt: 'desc' }; take: number }> {
  const { locale = 'en', isDraft } = options;

  const where: Record<string, unknown> = { locale };
  if (isDraft !== undefined) {
    where.isDraft = isDraft;
  }

  return {
    [versionRelation]: {
      where,
      orderBy: { createdAt: 'desc' as const },
      take: 1,
    },
  };
}

/**
 * Extract the first version from a versions array
 */
export function extractLatestVersion<T>(versions: T[]): T | undefined {
  return versions[0];
}
