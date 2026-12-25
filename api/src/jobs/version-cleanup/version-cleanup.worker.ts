import { Worker, Job } from 'bullmq';
import { getRedisConnection, QUEUE_NAMES } from '../queue.config.js';
import { prisma } from '../../shared/database/client.js';
import type {
  VersionCleanupJobData,
  VersionCleanupJobResult,
  VersionRetentionConfig,
} from './version-cleanup.types.js';
import { DEFAULT_RETENTION_CONFIG } from './version-cleanup.types.js';

let versionCleanupWorker: Worker<VersionCleanupJobData, VersionCleanupJobResult> | null = null;

/**
 * Process version cleanup job
 */
async function processVersionCleanup(
  job: Job<VersionCleanupJobData>
): Promise<VersionCleanupJobResult> {
  const { organizationId } = job.data;

  let organizationsProcessed = 0;
  let versionsDeleted = 0;

  // Get organizations to process
  const where = organizationId ? { id: organizationId } : {};
  const organizations = await prisma.organization.findMany({
    where,
    select: { id: true, settings: true },
  });

  for (const org of organizations) {
    const settings = org.settings as Record<string, unknown> | null;
    const retentionConfig = parseRetentionConfig(settings?.versionRetention);

    const deleted = await cleanupOrganizationVersions(org.id, retentionConfig);
    versionsDeleted += deleted;
    organizationsProcessed++;

    // Log progress
    await job.updateProgress({
      organizationsProcessed,
      versionsDeleted,
    });
  }

  return { organizationsProcessed, versionsDeleted };
}

/**
 * Parse retention configuration from organization settings
 */
function parseRetentionConfig(config: unknown): VersionRetentionConfig {
  if (!config || typeof config !== 'object') {
    return DEFAULT_RETENTION_CONFIG;
  }

  const c = config as Record<string, unknown>;
  return {
    strategy: (c.strategy as 'count' | 'days' | 'published_only') || 'count',
    maxVersions: (c.maxVersions as number) || 50,
    retentionDays: (c.retentionDays as number) || 90,
    keepPublished: c.keepPublished !== false,
    keepFirst: c.keepFirst !== false,
  };
}

/**
 * Clean up versions for a single organization
 */
async function cleanupOrganizationVersions(
  organizationId: string,
  config: VersionRetentionConfig
): Promise<number> {
  let totalDeleted = 0;

  // Clean up page versions
  totalDeleted += await cleanupPageVersions(organizationId, config);

  // Clean up post versions
  totalDeleted += await cleanupPostVersions(organizationId, config);

  // Clean up collection item versions
  totalDeleted += await cleanupCollectionItemVersions(organizationId, config);

  return totalDeleted;
}

/**
 * Clean up page versions
 */
async function cleanupPageVersions(
  organizationId: string,
  config: VersionRetentionConfig
): Promise<number> {
  // Get all pages for this organization
  const pages = await prisma.page.findMany({
    where: { organizationId },
    select: { id: true },
  });

  let deleted = 0;

  for (const page of pages) {
    // Get all versions for this page, grouped by locale
    const versions = await prisma.pageVersion.findMany({
      where: { pageId: page.id },
      orderBy: { versionNumber: 'desc' },
    });

    // Group by locale
    const byLocale = new Map<string, typeof versions>();
    for (const v of versions) {
      if (!byLocale.has(v.locale)) {
        byLocale.set(v.locale, []);
      }
      byLocale.get(v.locale)!.push(v);
    }

    // Process each locale
    for (const localeVersions of byLocale.values()) {
      const toDelete = getVersionsToDelete(localeVersions, config);
      if (toDelete.length > 0) {
        await prisma.pageVersion.deleteMany({
          where: { id: { in: toDelete } },
        });
        deleted += toDelete.length;
      }
    }
  }

  return deleted;
}

/**
 * Clean up post versions
 */
async function cleanupPostVersions(
  organizationId: string,
  config: VersionRetentionConfig
): Promise<number> {
  const posts = await prisma.post.findMany({
    where: { organizationId },
    select: { id: true },
  });

  let deleted = 0;

  for (const post of posts) {
    const versions = await prisma.postVersion.findMany({
      where: { postId: post.id },
      orderBy: { versionNumber: 'desc' },
    });

    const byLocale = new Map<string, typeof versions>();
    for (const v of versions) {
      if (!byLocale.has(v.locale)) {
        byLocale.set(v.locale, []);
      }
      byLocale.get(v.locale)!.push(v);
    }

    for (const localeVersions of byLocale.values()) {
      const toDelete = getVersionsToDelete(localeVersions, config);
      if (toDelete.length > 0) {
        await prisma.postVersion.deleteMany({
          where: { id: { in: toDelete } },
        });
        deleted += toDelete.length;
      }
    }
  }

  return deleted;
}

/**
 * Clean up collection item versions
 */
async function cleanupCollectionItemVersions(
  organizationId: string,
  config: VersionRetentionConfig
): Promise<number> {
  const items = await prisma.collectionItem.findMany({
    where: { organizationId },
    select: { id: true },
  });

  let deleted = 0;

  for (const item of items) {
    const versions = await prisma.collectionItemVersion.findMany({
      where: { collectionItemId: item.id },
      orderBy: { versionNumber: 'desc' },
    });

    const byLocale = new Map<string, typeof versions>();
    for (const v of versions) {
      if (!byLocale.has(v.locale)) {
        byLocale.set(v.locale, []);
      }
      byLocale.get(v.locale)!.push(v);
    }

    for (const localeVersions of byLocale.values()) {
      const toDelete = getVersionsToDelete(localeVersions, config);
      if (toDelete.length > 0) {
        await prisma.collectionItemVersion.deleteMany({
          where: { id: { in: toDelete } },
        });
        deleted += toDelete.length;
      }
    }
  }

  return deleted;
}

/**
 * Determine which versions should be deleted based on retention config
 */
export function getVersionsToDelete<
  T extends {
    id: string;
    versionNumber: number;
    status: string;
    createdAt: Date;
    isDraft?: boolean;
  }
>(versions: T[], config: VersionRetentionConfig): string[] {
  const toDelete: string[] = [];
  // What a site is shown: the newest version that is not a draft. Its status is `PUBLISHED`, or `RESTORED` when
  // it went live by a restore (spec 083); whatever the status and the strategy, it is never removed.
  const live = versions.find((v) => v.isDraft === false);

  // Versions are already sorted by versionNumber desc
  for (const [i, version] of versions.entries()) {
    const isCurrent = i === 0;
    const isFirst = i === versions.length - 1;
    const isPublished = version.status === 'PUBLISHED';

    // Never delete the current version
    if (isCurrent) continue;

    // ...nor the one the site shows
    if (version === live) continue;

    // Keep first version if configured
    if (config.keepFirst && isFirst) continue;

    // Keep published versions if configured
    if (config.keepPublished && isPublished) continue;

    // Apply retention strategy
    let shouldDelete = false;

    switch (config.strategy) {
      case 'count':
        // Delete if beyond maxVersions
        shouldDelete = i >= (config.maxVersions ?? 50);
        break;

      case 'days': {
        // Delete if older than retentionDays
        const cutoffDate = new Date();
        cutoffDate.setDate(cutoffDate.getDate() - (config.retentionDays ?? 90));
        shouldDelete = version.createdAt < cutoffDate;
        break;
      }

      case 'published_only':
        // Delete all non-published versions (except current/first if configured)
        shouldDelete = !isPublished;
        break;
    }

    if (shouldDelete) {
      toDelete.push(version.id);
    }
  }

  return toDelete;
}

/**
 * Start the version cleanup worker
 */
export function startVersionCleanupWorker(): Worker<
  VersionCleanupJobData,
  VersionCleanupJobResult
> {
  if (versionCleanupWorker) {
    return versionCleanupWorker;
  }

  versionCleanupWorker = new Worker<VersionCleanupJobData, VersionCleanupJobResult>(
    QUEUE_NAMES.VERSION_CLEANUP,
    processVersionCleanup,
    {
      connection: getRedisConnection(),
      concurrency: 1, // Only one cleanup job at a time
    }
  );

  versionCleanupWorker.on('completed', (job, result) => {
    console.log(
      `Version cleanup job ${job.id} completed: ${result.versionsDeleted} versions deleted across ${result.organizationsProcessed} organizations`
    );
  });

  versionCleanupWorker.on('failed', (job, error) => {
    console.error(`Version cleanup job ${job?.id} failed:`, error);
  });

  return versionCleanupWorker;
}

/**
 * Stop the version cleanup worker
 */
export async function stopVersionCleanupWorker(): Promise<void> {
  if (versionCleanupWorker) {
    await versionCleanupWorker.close();
    versionCleanupWorker = null;
  }
}
