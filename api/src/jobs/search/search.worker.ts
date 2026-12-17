import { Worker, Job } from 'bullmq';
import { getRedisConnection, QUEUE_NAMES } from '../queue.config.js';
import { prisma } from '../../shared/database/client.js';
import type {
  SearchJobData,
  SearchJobResult,
  SearchIndexJob,
  SearchBulkReindexJob,
} from './search.types.js';

let searchWorker: Worker<SearchJobData, SearchJobResult> | null = null;

/**
 * Process search jobs
 */
async function processSearchJob(job: Job<SearchJobData>): Promise<SearchJobResult> {
  const data = job.data;

  console.log(`Processing search job: ${job.name}`, { jobId: job.id });

  try {
    if ('action' in data) {
      return await processIndexJob(data as SearchIndexJob);
    } else {
      return await processBulkReindexJob(data as SearchBulkReindexJob);
    }
  } catch (error) {
    const errorMessage = error instanceof Error ? error.message : 'Unknown error';
    console.error(`Failed to process search job: ${job.name}`, {
      jobId: job.id,
      error: errorMessage,
    });
    throw error;
  }
}

/**
 * Process individual index job
 */
async function processIndexJob(job: SearchIndexJob): Promise<SearchJobResult> {
  const { type, id, action } = job;

  switch (action) {
    case 'create':
    case 'update':
      return await indexContent(type, id);
    case 'delete':
      return await removeFromIndex(type, id);
    case 'reindex':
      return await indexContent(type, id);
    default:
      throw new Error(`Unknown search action: ${action}`);
  }
}

/**
 * Process bulk reindex job
 */
async function processBulkReindexJob(job: SearchBulkReindexJob): Promise<SearchJobResult> {
  const { type, organizationId, batchSize = 100 } = job;

  let indexed = 0;

  if (type === 'all' || type === 'page') {
    indexed += await reindexPages(organizationId, batchSize);
  }

  if (type === 'all' || type === 'post') {
    indexed += await reindexPosts(organizationId, batchSize);
  }

  if (type === 'all' || type === 'collection_item') {
    indexed += await reindexCollectionItems(organizationId, batchSize);
  }

  return { success: true, indexed };
}

/**
 * Index content for search
 * In a real implementation, this would index to Elasticsearch/Meilisearch/etc.
 */
async function indexContent(
  type: 'page' | 'post' | 'collection_item',
  id: string
): Promise<SearchJobResult> {
  // Get content based on type
  let content: Record<string, unknown> | null = null;

  switch (type) {
    case 'page': {
      const page = await prisma.page.findUnique({
        where: { id },
        include: {
          versions: {
            where: { isDraft: false },
            orderBy: { createdAt: 'desc' },
            take: 1,
          },
          pageType: true,
        },
      });
      if (page && page.versions[0]) {
        content = {
          id: page.id,
          type: 'page',
          slug: page.slug,
          title: page.versions[0].title,
          fields: page.versions[0].fields,
          pageType: page.pageType?.slug,
          status: page.status,
          publishedAt: page.publishedAt,
          organizationId: page.organizationId,
        };
      }
      break;
    }
    case 'post': {
      const post = await prisma.post.findUnique({
        where: { id },
        include: {
          versions: {
            where: { isDraft: false },
            orderBy: { createdAt: 'desc' },
            take: 1,
          },
          author: true,
          categories: { include: { category: true } },
          tags: { include: { tag: true } },
        },
      });
      if (post && post.versions[0]) {
        content = {
          id: post.id,
          type: 'post',
          slug: post.slug,
          title: post.versions[0].title,
          body: post.versions[0].body,
          summary: post.versions[0].summary,
          author: post.author?.slug,
          categories: post.categories.map((c) => c.category.slug),
          tags: post.tags.map((t) => t.tag.slug),
          status: post.status,
          publishedAt: post.publishedAt,
          organizationId: post.organizationId,
        };
      }
      break;
    }
    case 'collection_item': {
      const item = await prisma.collectionItem.findUnique({
        where: { id },
        include: {
          versions: {
            where: { isDraft: false },
            orderBy: { createdAt: 'desc' },
            take: 1,
          },
          collection: true,
        },
      });
      if (item && item.versions[0]) {
        content = {
          id: item.id,
          type: 'collection_item',
          numericId: item.numericId,
          collection: item.collection.key,
          fields: item.versions[0].fields,
          status: item.status,
          publishedAt: item.publishedAt,
          organizationId: item.organizationId,
        };
      }
      break;
    }
  }

  if (!content) {
    console.log(`Content not found for indexing: ${type}/${id}`);
    return { success: true, indexed: 0 };
  }

  // In a real implementation, send to search engine
  console.log(`Indexed ${type}/${id}`, { slug: content.slug || content.numericId });

  return { success: true, indexed: 1 };
}

/**
 * Remove content from search index
 */
async function removeFromIndex(
  type: 'page' | 'post' | 'collection_item',
  id: string
): Promise<SearchJobResult> {
  // In a real implementation, remove from search engine
  console.log(`Removed from index: ${type}/${id}`);

  return { success: true, deleted: 1 };
}

/**
 * Reindex all pages for an organization
 */
async function reindexPages(organizationId: string, batchSize: number): Promise<number> {
  let indexed = 0;
  let skip = 0;

  while (true) {
    const pages = await prisma.page.findMany({
      where: { organizationId, deletedAt: null, status: 'PUBLISHED' },
      select: { id: true },
      skip,
      take: batchSize,
    });

    if (pages.length === 0) break;

    for (const page of pages) {
      const result = await indexContent('page', page.id);
      indexed += result.indexed || 0;
    }

    skip += batchSize;
  }

  return indexed;
}

/**
 * Reindex all posts for an organization
 */
async function reindexPosts(organizationId: string, batchSize: number): Promise<number> {
  let indexed = 0;
  let skip = 0;

  while (true) {
    const posts = await prisma.post.findMany({
      where: { organizationId, deletedAt: null, status: 'PUBLISHED' },
      select: { id: true },
      skip,
      take: batchSize,
    });

    if (posts.length === 0) break;

    for (const post of posts) {
      const result = await indexContent('post', post.id);
      indexed += result.indexed || 0;
    }

    skip += batchSize;
  }

  return indexed;
}

/**
 * Reindex all collection items for an organization
 */
async function reindexCollectionItems(organizationId: string, batchSize: number): Promise<number> {
  let indexed = 0;
  let skip = 0;

  while (true) {
    const items = await prisma.collectionItem.findMany({
      where: { organizationId, deletedAt: null, status: 'PUBLISHED' },
      select: { id: true },
      skip,
      take: batchSize,
    });

    if (items.length === 0) break;

    for (const item of items) {
      const result = await indexContent('collection_item', item.id);
      indexed += result.indexed || 0;
    }

    skip += batchSize;
  }

  return indexed;
}

/**
 * Create the search worker
 */
export function createSearchWorker(): Worker<SearchJobData, SearchJobResult> {
  if (searchWorker) {
    return searchWorker;
  }

  searchWorker = new Worker<SearchJobData, SearchJobResult>(
    QUEUE_NAMES.SEARCH,
    processSearchJob,
    {
      connection: getRedisConnection(),
      concurrency: 10,
    }
  );

  searchWorker.on('completed', (job) => {
    console.log(`Search job completed: ${job.id}`);
  });

  searchWorker.on('failed', (job, err) => {
    console.error(`Search job failed: ${job?.id}`, err.message);
  });

  return searchWorker;
}

/**
 * Close the search worker
 */
export async function closeSearchWorker(): Promise<void> {
  if (searchWorker) {
    await searchWorker.close();
    searchWorker = null;
  }
}
