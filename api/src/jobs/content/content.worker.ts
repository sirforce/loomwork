import { Worker, Job } from 'bullmq';
import { requestShareCards } from '../../modules/share-cards/request.js';
import { getRedisConnection, QUEUE_NAMES } from '../queue.config.js';
import { prisma } from '../../shared/database/client.js';
import { getWebhookQueue } from '../webhooks/webhook.queue.js';
import { getSearchQueue } from '../search/search.queue.js';
import type { Prisma } from '@prisma/client';
import type { WebhookEventString } from '../../modules/webhooks/webhooks.types.js';
import type {
  ContentJobData,
  ContentJobResult,
  ContentCreateJob,
  ContentUpdateJob,
  ContentDeleteJob,
} from './content.types.js';

let contentWorker: Worker<ContentJobData, ContentJobResult> | null = null;

/**
 * Process content jobs
 */
async function processContentJob(job: Job<ContentJobData>): Promise<ContentJobResult> {
  const { type, action, requestId } = job.data;

  console.log(`Processing content job: ${type}.${action}`, { requestId, jobId: job.id });

  try {
    switch (action) {
      case 'create':
        return await processCreate(job.data);
      case 'update':
        return await processUpdate(job.data);
      case 'delete':
        return await processDelete(job.data);
      default:
        throw new Error(`Unknown action: ${action}`);
    }
  } catch (error) {
    const errorMessage = error instanceof Error ? error.message : 'Unknown error';
    console.error(`Failed to process content job: ${type}.${action}`, {
      requestId,
      jobId: job.id,
      error: errorMessage,
    });
    throw error;
  }
}

/**
 * Process content creation
 */
async function processCreate(job: ContentCreateJob): Promise<ContentJobResult> {
  const { type, organizationId, data } = job;

  switch (type) {
    case 'page':
      return await createPage(organizationId, data);
    case 'post':
      return await createPost(organizationId, data);
    case 'collection_item':
      return await createCollectionItem(organizationId, data);
    default:
      throw new Error(`Unknown content type: ${type}`);
  }
}

/**
 * Process content update
 */
async function processUpdate(job: ContentUpdateJob): Promise<ContentJobResult> {
  const { type, organizationId, contentId, data } = job;

  switch (type) {
    case 'page':
      return await updatePage(organizationId, contentId, data);
    case 'post':
      return await updatePost(organizationId, contentId, data);
    case 'collection_item':
      return await updateCollectionItem(organizationId, contentId, data);
    default:
      throw new Error(`Unknown content type: ${type}`);
  }
}

/**
 * Process content deletion
 */
async function processDelete(job: ContentDeleteJob): Promise<ContentJobResult> {
  const { type, organizationId, contentId } = job;

  switch (type) {
    case 'page':
      return await deletePage(organizationId, contentId);
    case 'post':
      return await deletePost(organizationId, contentId);
    case 'collection_item':
      return await deleteCollectionItem(organizationId, contentId);
    default:
      throw new Error(`Unknown content type: ${type}`);
  }
}

// Page operations
async function createPage(
  organizationId: string,
  data: ContentCreateJob['data']
): Promise<ContentJobResult> {
  const { slug, pageType, status, fields, locale = 'en' } = data;

  // Find page type
  const pageTypeRecord = pageType
    ? await prisma.pageType.findFirst({
        where: { slug: pageType, organizationId },
      })
    : null;

  // Create page with version
  const page = await prisma.page.create({
    data: {
      slug: slug || `page-${Date.now()}`,
      pageTypeId: pageTypeRecord?.id ?? null,
      status: status === 'published' ? 'PUBLISHED' : 'DRAFT',
      publishedAt: status === 'published' ? new Date() : null,
      organizationId,
      versions: {
        create: {
          locale,
          title: (fields.title as string) || slug || 'Untitled',
          fields: fields as Prisma.InputJsonValue,
          isDraft: status !== 'published',
        },
      },
    },
  });

  // Queue webhook if published
  if (status === 'published') {
    await queueWebhook(organizationId, 'page.published', { slug: page.slug, pageType });
  }

  // Queue search indexing
  await queueSearchIndex('page', page.id, 'create');

  return { success: true, contentId: page.id, slug: page.slug };
}

async function updatePage(
  organizationId: string,
  pageId: string,
  data: ContentUpdateJob['data']
): Promise<ContentJobResult> {
  const page = await prisma.page.findFirst({
    where: { id: pageId, organizationId, deletedAt: null },
  });

  if (!page) {
    return { success: false, error: 'Page not found' };
  }

  const updateData: Record<string, unknown> = {};
  if (data.status) {
    updateData.status = data.status === 'published' ? 'PUBLISHED' : 'DRAFT';
    if (data.status === 'published' && !page.publishedAt) {
      updateData.publishedAt = new Date();
    }
  }

  await prisma.page.update({
    where: { id: pageId },
    data: updateData,
  });

  // Create new version if fields provided
  if (data.fields) {
    await prisma.pageVersion.create({
      data: {
        pageId,
        locale: data.locale || 'en',
        title: (data.fields.title as string) || page.slug,
        fields: data.fields as Prisma.InputJsonValue,
        isDraft: data.status !== 'published',
      },
    });
  }

  // Queue webhook
  if (data.status === 'published') {
    await queueWebhook(organizationId, 'page.published', { slug: page.slug });
  }

  // Queue search indexing
  await queueSearchIndex('page', pageId, 'update');

  return { success: true, contentId: pageId, slug: page.slug };
}

async function deletePage(
  organizationId: string,
  pageId: string
): Promise<ContentJobResult> {
  const page = await prisma.page.findFirst({
    where: { id: pageId, organizationId, deletedAt: null },
  });

  if (!page) {
    return { success: false, error: 'Page not found' };
  }

  await prisma.page.update({
    where: { id: pageId },
    data: { deletedAt: new Date() },
  });

  // Queue webhook
  await queueWebhook(organizationId, 'page.deleted', { slug: page.slug });

  // Queue search removal
  await queueSearchIndex('page', pageId, 'delete');

  return { success: true, contentId: pageId, slug: page.slug };
}

// Post operations
async function createPost(
  organizationId: string,
  data: ContentCreateJob['data']
): Promise<ContentJobResult> {
  const { slug, status, fields, locale = 'en', author, categories = [], tags = [] } = data;

  // Find author
  const authorRecord = author
    ? await prisma.author.findFirst({
        where: { organizationId, OR: [{ slug: author }, { email: author }] },
      })
    : null;

  if (!authorRecord) {
    return { success: false, error: 'Author not found' };
  }

  // Create post
  const post = await prisma.post.create({
    data: {
      slug: slug || `post-${Date.now()}`,
      status: status === 'published' ? 'PUBLISHED' : 'DRAFT',
      publishedAt: status === 'published' ? new Date() : null,
      authorId: authorRecord.id,
      organizationId,
      versions: {
        create: {
          locale,
          title: (fields.title as string) || slug || 'Untitled',
          body: (fields.body as string) || '',
          summary: (fields.summary as string) || null,
          featuredImage: (fields.featured_image as string) || null,
          isDraft: status !== 'published',
        },
      },
    },
  });

  // Link categories and tags
  for (const catSlug of categories) {
    const category = await prisma.category.upsert({
      where: { slug_organizationId: { slug: catSlug, organizationId } },
      create: { slug: catSlug, name: catSlug, organizationId },
      update: {},
    });
    await prisma.postCategory.create({
      data: { postId: post.id, categoryId: category.id },
    });
  }

  for (const tagSlug of tags) {
    const tag = await prisma.tag.upsert({
      where: { slug_organizationId: { slug: tagSlug, organizationId } },
      create: { slug: tagSlug, name: tagSlug, organizationId },
      update: {},
    });
    await prisma.postTag.create({
      data: { postId: post.id, tagId: tag.id },
    });
  }

  // Queue webhook if published
  if (status === 'published') {
    await queueWebhook(organizationId, 'post.published', { slug: post.slug });
  }

  // Queue search indexing
  await queueSearchIndex('post', post.id, 'create');

  return { success: true, contentId: post.id, slug: post.slug };
}

async function updatePost(
  organizationId: string,
  postId: string,
  data: ContentUpdateJob['data']
): Promise<ContentJobResult> {
  const post = await prisma.post.findFirst({
    where: { id: postId, organizationId, deletedAt: null },
  });

  if (!post) {
    return { success: false, error: 'Post not found' };
  }

  const updateData: Record<string, unknown> = {};
  if (data.status) {
    updateData.status = data.status === 'published' ? 'PUBLISHED' : 'DRAFT';
    if (data.status === 'published' && !post.publishedAt) {
      updateData.publishedAt = new Date();
    }
  }

  await prisma.post.update({
    where: { id: postId },
    data: updateData,
  });

  // Create new version if fields provided
  if (data.fields) {
    await prisma.postVersion.create({
      data: {
        postId,
        locale: data.locale || 'en',
        title: (data.fields.title as string) || post.slug,
        body: (data.fields.body as string) || '',
        summary: (data.fields.summary as string) || null,
        featuredImage: (data.fields.featured_image as string) || null,
        isDraft: data.status !== 'published',
      },
    });
  }

  // Queue webhook
  if (data.status === 'published') {
    await queueWebhook(organizationId, 'post.published', { slug: post.slug });
  }

  // Queue search indexing
  await queueSearchIndex('post', postId, 'update');

  return { success: true, contentId: postId, slug: post.slug };
}

async function deletePost(
  organizationId: string,
  postId: string
): Promise<ContentJobResult> {
  const post = await prisma.post.findFirst({
    where: { id: postId, organizationId, deletedAt: null },
  });

  if (!post) {
    return { success: false, error: 'Post not found' };
  }

  await prisma.post.update({
    where: { id: postId },
    data: { deletedAt: new Date() },
  });

  // Queue webhook
  await queueWebhook(organizationId, 'post.deleted', { slug: post.slug });

  // Queue search removal
  await queueSearchIndex('post', postId, 'delete');

  return { success: true, contentId: postId, slug: post.slug };
}

// Collection item operations
async function createCollectionItem(
  organizationId: string,
  data: ContentCreateJob['data']
): Promise<ContentJobResult> {
  const { collectionKey, status, fields, locale = 'en' } = data;

  if (!collectionKey) {
    return { success: false, error: 'Collection key is required' };
  }

  const collection = await prisma.collection.findFirst({
    where: { key: collectionKey, organizationId },
  });

  if (!collection) {
    return { success: false, error: 'Collection not found' };
  }

  // Get next numeric ID
  const org = await prisma.organization.update({
    where: { id: organizationId },
    data: { collectionItemCounter: { increment: 1 } },
  });

  const item = await prisma.collectionItem.create({
    data: {
      numericId: org.collectionItemCounter,
      collectionId: collection.id,
      status: status === 'published' ? 'PUBLISHED' : 'DRAFT',
      publishedAt: status === 'published' ? new Date() : null,
      organizationId,
      versions: {
        create: {
          locale,
          fields: fields as Prisma.InputJsonValue,
          isDraft: status !== 'published',
        },
      },
    },
  });

  // Queue webhook if published
  if (status === 'published') {
    await queueWebhook(organizationId, 'collection_item.published', {
      collection: collectionKey,
      id: item.numericId,
    });
  }

  // Queue search indexing
  await queueSearchIndex('collection_item', item.id, 'create');

  return { success: true, contentId: item.id };
}

async function updateCollectionItem(
  organizationId: string,
  itemId: string,
  data: ContentUpdateJob['data']
): Promise<ContentJobResult> {
  const item = await prisma.collectionItem.findFirst({
    where: { id: itemId, organizationId, deletedAt: null },
    include: { collection: true },
  });

  if (!item) {
    return { success: false, error: 'Collection item not found' };
  }

  const updateData: Record<string, unknown> = {};
  if (data.status) {
    updateData.status = data.status === 'published' ? 'PUBLISHED' : 'DRAFT';
    if (data.status === 'published' && !item.publishedAt) {
      updateData.publishedAt = new Date();
    }
  }

  await prisma.collectionItem.update({
    where: { id: itemId },
    data: updateData,
  });

  // Create new version if fields provided
  if (data.fields) {
    await prisma.collectionItemVersion.create({
      data: {
        collectionItemId: itemId,
        locale: data.locale || 'en',
        fields: data.fields as Prisma.InputJsonValue,
        isDraft: data.status !== 'published',
      },
    });
  }

  // Queue webhook
  if (data.status === 'published') {
    await queueWebhook(organizationId, 'collection_item.published', {
      collection: item.collection.key,
      id: item.numericId,
    });
  }

  // Queue search indexing
  await queueSearchIndex('collection_item', itemId, 'update');

  return { success: true, contentId: itemId };
}

async function deleteCollectionItem(
  organizationId: string,
  itemId: string
): Promise<ContentJobResult> {
  const item = await prisma.collectionItem.findFirst({
    where: { id: itemId, organizationId, deletedAt: null },
    include: { collection: true },
  });

  if (!item) {
    return { success: false, error: 'Collection item not found' };
  }

  await prisma.collectionItem.update({
    where: { id: itemId },
    data: { deletedAt: new Date() },
  });

  // Queue webhook
  await queueWebhook(organizationId, 'collection_item.deleted', {
    collection: item.collection.key,
    id: item.numericId,
  });

  // Queue search removal
  await queueSearchIndex('collection_item', itemId, 'delete');

  return { success: true, contentId: itemId };
}

// Helper functions
async function queueWebhook(
  organizationId: string,
  event: WebhookEventString,
  data: Record<string, unknown>
): Promise<void> {
  // Spec 070: the write is done; the item's share card may need drawing
  void requestShareCards(organizationId);
  try {
    const queue = getWebhookQueue();
    // Note: The webhook service handles finding matching webhooks
    // This is just queuing a general event that will be processed
    const webhooks = await prisma.webhook.findMany({
      where: { organizationId, isActive: true },
    });

    for (const webhook of webhooks) {
      await queue.add('deliver', {
        webhookId: webhook.id,
        event,
        payload: {
          event,
          timestamp: new Date().toISOString(),
          data,
        },
        isTest: false,
      });
    }
  } catch (error) {
    console.error('Failed to queue webhook', { event, error });
  }
}

async function queueSearchIndex(
  type: 'page' | 'post' | 'collection_item',
  id: string,
  action: 'create' | 'update' | 'delete'
): Promise<void> {
  try {
    const queue = getSearchQueue();
    await queue.add('index', { type, id, action });
  } catch (error) {
    console.error('Failed to queue search index', { type, id, action, error });
  }
}

/**
 * Create the content worker
 */
export function createContentWorker(): Worker<ContentJobData, ContentJobResult> {
  if (contentWorker) {
    return contentWorker;
  }

  contentWorker = new Worker<ContentJobData, ContentJobResult>(
    QUEUE_NAMES.CONTENT,
    processContentJob,
    {
      connection: getRedisConnection(),
      concurrency: 5,
    }
  );

  contentWorker.on('completed', (job) => {
    console.log(`Content job completed: ${job.id}`);
  });

  contentWorker.on('failed', (job, err) => {
    console.error(`Content job failed: ${job?.id}`, err.message);
  });

  return contentWorker;
}

/**
 * Close the content worker
 */
export async function closeContentWorker(): Promise<void> {
  if (contentWorker) {
    await contentWorker.close();
    contentWorker = null;
  }
}
