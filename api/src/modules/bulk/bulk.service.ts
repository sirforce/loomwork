import { prisma } from '../../shared/database/client.js';
import { ApiError } from '../../shared/errors/index.js';
import { Prisma } from '@prisma/client';
import type { ContentType, BulkOperationType, BulkOperationStatus } from '@prisma/client';
import type {
  CreateBulkOperationInput,
  BulkOperationResponse,
  BulkResultItem,
  ListBulkOperationsOptions,
  CancelBulkOperationResponse,
} from './bulk.types.js';

// =============================================================================
// Constants
// =============================================================================

const RATE_LIMITS: Record<string, number> = {
  PUBLISH: 100,
  UNPUBLISH: 100,
  DELETE: 50,
  HARD_DELETE: 25,
  UPDATE_FIELDS: 100,
  ADD_TAGS: 100,
  REMOVE_TAGS: 100,
  ADD_CATEGORIES: 100,
  CHANGE_AUTHOR: 100,
  EXPORT: 500,
  DUPLICATE: 50,
  MOVE_LOCALE: 100,
  WORKFLOW_SUBMIT: 100,
};

// =============================================================================
// Helper Functions
// =============================================================================

function operationToDb(operation: string): BulkOperationType {
  return operation.toUpperCase() as BulkOperationType;
}

function operationFromDb(operation: BulkOperationType): string {
  return operation.toLowerCase();
}

function contentTypeToDb(type: string): ContentType {
  const map: Record<string, ContentType> = {
    page: 'PAGE',
    post: 'POST',
    collection_item: 'COLLECTION_ITEM',
  };
  return map[type.toLowerCase()] || 'PAGE';
}

function contentTypeFromDb(type: ContentType): string {
  return type.toLowerCase().replace('_', '_');
}

function statusFromDb(status: BulkOperationStatus): string {
  return status.toLowerCase();
}

// =============================================================================
// Bulk Operations Service
// =============================================================================

export class BulkService {
  /**
   * Create a new bulk operation
   */
  async createBulkOperation(
    organizationId: string,
    userId: string,
    input: CreateBulkOperationInput
  ): Promise<BulkOperationResponse> {
    const operation = operationToDb(input.operation);
    const contentType = contentTypeToDb(input.content_type);

    // Validate rate limit
    const limit = RATE_LIMITS[operation] || 100;
    if (input.content_ids.length > limit) {
      throw ApiError.badRequest(
        `Maximum ${limit} items allowed for ${input.operation} operation`
      );
    }

    // Validate content IDs are not empty
    if (input.content_ids.length === 0) {
      throw ApiError.badRequest('At least one content item required');
    }

    // Validate operation-specific parameters
    this.validateOperationParameters(operation, contentType, input.parameters);

    // Initialize results
    const results: BulkResultItem[] = input.content_ids.map((id) => ({
      content_id: id,
      status: 'pending' as const,
    }));

    const bulkOp = await prisma.bulkOperation.create({
      data: {
        organizationId,
        operation,
        contentType,
        contentIds: input.content_ids,
        parameters: input.parameters ? (input.parameters as Prisma.InputJsonObject) : Prisma.DbNull,
        totalItems: input.content_ids.length,
        results,
        createdById: userId,
      },
      include: {
        createdBy: true,
      },
    });

    // Queue the job for processing
    await this.queueBulkOperation(bulkOp.id);

    return this.formatBulkOperationResponse(bulkOp);
  }

  /**
   * Get a bulk operation by ID
   */
  async getBulkOperation(
    organizationId: string,
    bulkId: string
  ): Promise<BulkOperationResponse | null> {
    const bulkOp = await prisma.bulkOperation.findFirst({
      where: {
        id: bulkId,
        organizationId,
      },
      include: {
        createdBy: true,
      },
    });

    if (!bulkOp) {
      return null;
    }

    return this.formatBulkOperationResponse(bulkOp);
  }

  /**
   * List bulk operations
   */
  async listBulkOperations(
    organizationId: string,
    options: ListBulkOperationsOptions = {}
  ): Promise<{ operations: BulkOperationResponse[]; total: number }> {
    const page = options.page || 1;
    const pageSize = options.pageSize || 20;

    const where: Record<string, unknown> = {
      organizationId,
    };

    if (options.status) {
      where.status = options.status;
    }
    if (options.operation) {
      where.operation = options.operation;
    }
    if (options.contentType) {
      where.contentType = options.contentType;
    }

    const [operations, total] = await Promise.all([
      prisma.bulkOperation.findMany({
        where,
        include: {
          createdBy: true,
        },
        orderBy: { createdAt: 'desc' },
        skip: (page - 1) * pageSize,
        take: pageSize,
      }),
      prisma.bulkOperation.count({ where }),
    ]);

    return {
      operations: operations.map((op) => this.formatBulkOperationResponse(op)),
      total,
    };
  }

  /**
   * Cancel a bulk operation
   */
  async cancelBulkOperation(
    organizationId: string,
    bulkId: string
  ): Promise<CancelBulkOperationResponse> {
    const bulkOp = await prisma.bulkOperation.findFirst({
      where: {
        id: bulkId,
        organizationId,
      },
    });

    if (!bulkOp) {
      throw ApiError.notFound('Bulk operation not found');
    }

    if (!['PENDING', 'IN_PROGRESS'].includes(bulkOp.status)) {
      throw ApiError.badRequest('Cannot cancel operation in current status');
    }

    const updated = await prisma.bulkOperation.update({
      where: { id: bulkId },
      data: {
        status: 'CANCELLED',
        completedAt: new Date(),
      },
    });

    return {
      id: updated.id,
      status: 'cancelled',
      processed_items: updated.processedItems,
      message: `Operation cancelled. ${updated.processedItems} items were processed before cancellation.`,
    };
  }

  /**
   * Process a single item in a bulk operation
   */
  async processItem(
    organizationId: string,
    operation: BulkOperationType,
    contentType: ContentType,
    contentId: string,
    parameters: Record<string, unknown> | null
  ): Promise<void> {
    // Every operation below addresses content by id; make sure it is ours first
    await this.assertOwnedContent(organizationId, contentType, contentId);

    switch (operation) {
      case 'PUBLISH':
        await this.publishContent(organizationId, contentType, contentId);
        break;
      case 'UNPUBLISH':
        await this.unpublishContent(organizationId, contentType, contentId);
        break;
      case 'DELETE':
        await this.softDeleteContent(organizationId, contentType, contentId);
        break;
      case 'HARD_DELETE':
        await this.hardDeleteContent(organizationId, contentType, contentId);
        break;
      case 'UPDATE_FIELDS':
        await this.updateContentFields(
          organizationId,
          contentType,
          contentId,
          parameters?.fields as Record<string, unknown>
        );
        break;
      case 'ADD_TAGS':
        await this.addTagsToPost(organizationId, contentId, parameters?.tags as string[]);
        break;
      case 'REMOVE_TAGS':
        await this.removeTagsFromPost(organizationId, contentId, parameters?.tags as string[]);
        break;
      case 'ADD_CATEGORIES':
        await this.addCategoriesToPost(
          organizationId,
          contentId,
          parameters?.categories as string[]
        );
        break;
      case 'CHANGE_AUTHOR':
        await this.changePostAuthor(organizationId, contentId, parameters?.author_id as string);
        break;
      case 'DUPLICATE':
        await this.duplicateContent(organizationId, contentType, contentId, parameters || {});
        break;
      case 'WORKFLOW_SUBMIT':
        await this.submitForReview(organizationId, contentType, contentId);
        break;
      default:
        throw new Error(`Unknown operation: ${operation}`);
    }
  }

  /**
   * Update bulk operation progress
   */
  async updateProgress(
    bulkId: string,
    processedItems: number,
    successCount: number,
    failureCount: number,
    results: BulkResultItem[]
  ): Promise<void> {
    await prisma.bulkOperation.update({
      where: { id: bulkId },
      data: {
        processedItems,
        successCount,
        failureCount,
        results,
      },
    });
  }

  /**
   * Complete a bulk operation
   */
  async completeBulkOperation(
    bulkId: string,
    successCount: number,
    failureCount: number,
    results: BulkResultItem[]
  ): Promise<void> {
    let status: BulkOperationStatus;
    if (failureCount === 0) {
      status = 'COMPLETED';
    } else if (successCount === 0) {
      status = 'FAILED';
    } else {
      status = 'PARTIALLY_COMPLETED';
    }

    await prisma.bulkOperation.update({
      where: { id: bulkId },
      data: {
        status,
        completedAt: new Date(),
        results,
      },
    });
  }

  /**
   * Start a bulk operation (mark as in progress)
   */
  async startBulkOperation(bulkId: string): Promise<void> {
    await prisma.bulkOperation.update({
      where: { id: bulkId },
      data: {
        status: 'IN_PROGRESS',
        startedAt: new Date(),
      },
    });
  }

  /**
   * Check if operation is cancelled
   */
  async isOperationCancelled(bulkId: string): Promise<boolean> {
    const op = await prisma.bulkOperation.findUnique({
      where: { id: bulkId },
      select: { status: true },
    });
    return op?.status === 'CANCELLED';
  }

  // =============================================================================
  // Private Helper Methods
  // =============================================================================

  private validateOperationParameters(
    operation: BulkOperationType,
    contentType: ContentType,
    parameters?: Record<string, unknown>
  ): void {
    switch (operation) {
      case 'UPDATE_FIELDS':
        if (!parameters?.fields || typeof parameters.fields !== 'object') {
          throw ApiError.badRequest('fields parameter required for update_fields operation');
        }
        break;
      case 'ADD_TAGS':
      case 'REMOVE_TAGS':
        if (contentType !== 'POST') {
          throw ApiError.badRequest('Tag operations only available for posts');
        }
        if (!parameters?.tags || !Array.isArray(parameters.tags)) {
          throw ApiError.badRequest('tags parameter required');
        }
        break;
      case 'ADD_CATEGORIES':
        if (contentType !== 'POST') {
          throw ApiError.badRequest('Category operations only available for posts');
        }
        if (!parameters?.categories || !Array.isArray(parameters.categories)) {
          throw ApiError.badRequest('categories parameter required');
        }
        break;
      case 'CHANGE_AUTHOR':
        if (contentType !== 'POST') {
          throw ApiError.badRequest('Change author only available for posts');
        }
        if (!parameters?.author_id) {
          throw ApiError.badRequest('author_id parameter required');
        }
        break;
      case 'EXPORT':
        if (parameters?.format && !['json', 'csv'].includes(parameters.format as string)) {
          throw ApiError.badRequest('format must be json or csv');
        }
        break;
      case 'MOVE_LOCALE':
        if (contentType === 'COLLECTION_ITEM') {
          throw ApiError.badRequest('Move locale not available for collection items');
        }
        if (!parameters?.target_locale) {
          throw ApiError.badRequest('target_locale parameter required');
        }
        break;
    }
  }

  /** Throw 404 unless the content exists in this organization. */
  private async assertOwnedContent(
    organizationId: string,
    contentType: ContentType,
    contentId: string
  ): Promise<void> {
    const where = { id: contentId, organizationId };
    const found =
      contentType === 'PAGE'
        ? await prisma.page.findFirst({ where, select: { id: true } })
        : contentType === 'POST'
          ? await prisma.post.findFirst({ where, select: { id: true } })
          : await prisma.collectionItem.findFirst({ where, select: { id: true } });
    if (!found) {
      throw ApiError.notFound(contentType.toLowerCase().replace('_', ' '), contentId);
    }
  }

  private async queueBulkOperation(bulkId: string): Promise<void> {
    // In production, this would add a job to BullMQ
    // For now, we'll process inline for simplicity
    // The actual worker implementation would be separate
    console.log(`Queued bulk operation: ${bulkId}`);
  }

  private async publishContent(
    _organizationId: string,
    contentType: ContentType,
    contentId: string
  ): Promise<void> {
    const now = new Date();

    switch (contentType) {
      case 'PAGE':
        await prisma.page.update({
          where: { id: contentId },
          data: { status: 'PUBLISHED', publishedAt: now },
        });
        break;
      case 'POST':
        await prisma.post.update({
          where: { id: contentId },
          data: { status: 'PUBLISHED', publishedAt: now },
        });
        break;
      case 'COLLECTION_ITEM':
        await prisma.collectionItem.update({
          where: { id: contentId },
          data: { status: 'PUBLISHED', publishedAt: now },
        });
        break;
    }
  }

  private async unpublishContent(
    _organizationId: string,
    contentType: ContentType,
    contentId: string
  ): Promise<void> {
    switch (contentType) {
      case 'PAGE':
        await prisma.page.update({
          where: { id: contentId },
          data: { status: 'DRAFT' },
        });
        break;
      case 'POST':
        await prisma.post.update({
          where: { id: contentId },
          data: { status: 'DRAFT' },
        });
        break;
      case 'COLLECTION_ITEM':
        await prisma.collectionItem.update({
          where: { id: contentId },
          data: { status: 'DRAFT' },
        });
        break;
    }
  }

  private async softDeleteContent(
    _organizationId: string,
    contentType: ContentType,
    contentId: string
  ): Promise<void> {
    const now = new Date();

    switch (contentType) {
      case 'PAGE':
        await prisma.page.update({
          where: { id: contentId },
          data: { deletedAt: now },
        });
        break;
      case 'POST':
        await prisma.post.update({
          where: { id: contentId },
          data: { deletedAt: now },
        });
        break;
      case 'COLLECTION_ITEM':
        await prisma.collectionItem.update({
          where: { id: contentId },
          data: { deletedAt: now },
        });
        break;
    }
  }

  private async hardDeleteContent(
    _organizationId: string,
    contentType: ContentType,
    contentId: string
  ): Promise<void> {
    switch (contentType) {
      case 'PAGE':
        await prisma.page.delete({ where: { id: contentId } });
        break;
      case 'POST':
        await prisma.post.delete({ where: { id: contentId } });
        break;
      case 'COLLECTION_ITEM':
        await prisma.collectionItem.delete({ where: { id: contentId } });
        break;
    }
  }

  private async updateContentFields(
    _organizationId: string,
    contentType: ContentType,
    contentId: string,
    fields: Record<string, unknown>
  ): Promise<void> {
    switch (contentType) {
      case 'PAGE': {
        const latestVersion = await prisma.pageVersion.findFirst({
          where: { pageId: contentId, isDraft: true },
          orderBy: { createdAt: 'desc' },
        });
        if (latestVersion) {
          const existingFields = latestVersion.fields as Record<string, unknown>;
          await prisma.pageVersion.update({
            where: { id: latestVersion.id },
            // Cast: merged JSON field maps are JSON-serialisable but typed as unknown values
            data: { fields: { ...existingFields, ...fields } as Prisma.InputJsonObject },
          });
        }
        break;
      }
      case 'POST': {
        // Update top-level post fields
        const postFields: Record<string, unknown> = {};
        if ('author_id' in fields) postFields.authorId = fields.author_id;

        if (Object.keys(postFields).length > 0) {
          await prisma.post.update({
            where: { id: contentId },
            data: postFields,
          });
        }

        // Update version fields
        const latestVersion = await prisma.postVersion.findFirst({
          where: { postId: contentId, isDraft: true },
          orderBy: { createdAt: 'desc' },
        });
        if (latestVersion) {
          const versionData: Record<string, unknown> = {};
          if ('title' in fields) versionData.title = fields.title;
          if ('body' in fields) versionData.body = fields.body;
          if ('summary' in fields) versionData.summary = fields.summary;
          if ('featured_image' in fields) versionData.featuredImage = fields.featured_image;
          if ('seo_title' in fields) versionData.seoTitle = fields.seo_title;
          if ('seo_description' in fields) versionData.seoDescription = fields.seo_description;

          if (Object.keys(versionData).length > 0) {
            await prisma.postVersion.update({
              where: { id: latestVersion.id },
              data: versionData,
            });
          }
        }
        break;
      }
      case 'COLLECTION_ITEM': {
        const latestVersion = await prisma.collectionItemVersion.findFirst({
          where: { collectionItemId: contentId, isDraft: true },
          orderBy: { createdAt: 'desc' },
        });
        if (latestVersion) {
          const existingFields = latestVersion.fields as Record<string, unknown>;
          await prisma.collectionItemVersion.update({
            where: { id: latestVersion.id },
            // Cast: merged JSON field maps are JSON-serialisable but typed as unknown values
            data: { fields: { ...existingFields, ...fields } as Prisma.InputJsonObject },
          });
        }
        break;
      }
    }
  }

  private async addTagsToPost(
    organizationId: string,
    postId: string,
    tagSlugs: string[]
  ): Promise<void> {
    for (const slug of tagSlugs) {
      const tag = await prisma.tag.findFirst({
        where: { slug, organizationId },
      });

      if (tag) {
        await prisma.postTag.upsert({
          where: { postId_tagId: { postId, tagId: tag.id } },
          create: { postId, tagId: tag.id },
          update: {},
        });
      }
    }
  }

  private async removeTagsFromPost(
    organizationId: string,
    postId: string,
    tagSlugs: string[]
  ): Promise<void> {
    const tags = await prisma.tag.findMany({
      where: { slug: { in: tagSlugs }, organizationId },
    });

    await prisma.postTag.deleteMany({
      where: {
        postId,
        tagId: { in: tags.map((t) => t.id) },
      },
    });
  }

  private async addCategoriesToPost(
    organizationId: string,
    postId: string,
    categorySlugs: string[]
  ): Promise<void> {
    for (const slug of categorySlugs) {
      const category = await prisma.category.findFirst({
        where: { slug, organizationId },
      });

      if (category) {
        await prisma.postCategory.upsert({
          where: { postId_categoryId: { postId, categoryId: category.id } },
          create: { postId, categoryId: category.id },
          update: {},
        });
      }
    }
  }

  private async changePostAuthor(
    organizationId: string,
    postId: string,
    authorId: string
  ): Promise<void> {
    // Verify author exists
    const author = await prisma.author.findFirst({
      where: { id: authorId, organizationId },
    });

    if (!author) {
      throw new Error('Author not found');
    }

    await prisma.post.update({
      where: { id: postId },
      data: { authorId },
    });
  }

  private async duplicateContent(
    organizationId: string,
    contentType: ContentType,
    contentId: string,
    parameters: Record<string, unknown>
  ): Promise<string> {
    const suffix = (parameters.suffix as string) || ' (Copy)';

    switch (contentType) {
      case 'PAGE': {
        const original = await prisma.page.findUnique({
          where: { id: contentId },
          include: { versions: { where: { isDraft: true }, take: 1 } },
        });
        if (!original) throw new Error('Page not found');

        const newSlug = `${original.slug}-copy-${Date.now()}`;
        const newPage = await prisma.page.create({
          data: {
            organizationId,
            slug: newSlug,
            pageTypeId: original.pageTypeId,
            status: 'DRAFT',
          },
        });

        if (original.versions[0]) {
          await prisma.pageVersion.create({
            data: {
              pageId: newPage.id,
              locale: original.versions[0].locale,
              title: original.versions[0].title + suffix,
              fields: original.versions[0].fields as object,
              ...(original.versions[0].seo ? { seo: original.versions[0].seo as object } : {}),
            },
          });
        }

        return newPage.id;
      }
      case 'POST': {
        const original = await prisma.post.findUnique({
          where: { id: contentId },
          include: { versions: { where: { isDraft: true }, take: 1 } },
        });
        if (!original) throw new Error('Post not found');

        const newSlug = `${original.slug}-copy-${Date.now()}`;
        const newPost = await prisma.post.create({
          data: {
            organizationId,
            slug: newSlug,
            authorId: original.authorId,
            status: 'DRAFT',
          },
        });

        if (original.versions[0]) {
          await prisma.postVersion.create({
            data: {
              postId: newPost.id,
              locale: original.versions[0].locale,
              title: original.versions[0].title + suffix,
              body: original.versions[0].body,
              summary: original.versions[0].summary,
              featuredImage: original.versions[0].featuredImage,
              featuredImageAlt: original.versions[0].featuredImageAlt,
              seoTitle: original.versions[0].seoTitle,
              seoDescription: original.versions[0].seoDescription,
              ...(original.versions[0].seo ? { seo: original.versions[0].seo as object } : {}),
            },
          });
        }

        return newPost.id;
      }
      case 'COLLECTION_ITEM': {
        const original = await prisma.collectionItem.findUnique({
          where: { id: contentId },
          include: { versions: { where: { isDraft: true }, take: 1 } },
        });
        if (!original) throw new Error('Collection item not found');

        // Get next numeric ID
        const org = await prisma.organization.update({
          where: { id: organizationId },
          data: { collectionItemCounter: { increment: 1 } },
        });

        const newItem = await prisma.collectionItem.create({
          data: {
            organizationId,
            collectionId: original.collectionId,
            numericId: org.collectionItemCounter,
            status: 'DRAFT',
          },
        });

        if (original.versions[0]) {
          const existingFields = original.versions[0].fields as Record<string, unknown>;
          const newFields = { ...existingFields };
          if (newFields.title) {
            newFields.title = (newFields.title as string) + suffix;
          } else if (newFields.name) {
            newFields.name = (newFields.name as string) + suffix;
          }

          await prisma.collectionItemVersion.create({
            data: {
              collectionItemId: newItem.id,
              locale: original.versions[0].locale,
              // Cast: copied JSON field map is JSON-serialisable but typed as unknown values
              fields: newFields as Prisma.InputJsonObject,
              ...(original.versions[0].seo ? { seo: original.versions[0].seo as object } : {}),
            },
          });
        }

        return newItem.id;
      }
    }
  }

  private async submitForReview(
    _organizationId: string,
    contentType: ContentType,
    contentId: string
  ): Promise<void> {
    // This would integrate with the workflow service
    // For now, just mark as requiring workflow
    console.log(`Submit for review: ${contentType} ${contentId}`);
  }

  private formatBulkOperationResponse(bulkOp: {
    id: string;
    operation: BulkOperationType;
    contentType: ContentType;
    totalItems: number;
    processedItems: number;
    successCount: number;
    failureCount: number;
    status: BulkOperationStatus;
    results: unknown;
    errorMessage: string | null;
    createdAt: Date;
    startedAt: Date | null;
    completedAt: Date | null;
    createdBy: { id: string; name: string };
  }): BulkOperationResponse {
    const progressPercent =
      bulkOp.totalItems > 0
        ? Math.round((bulkOp.processedItems / bulkOp.totalItems) * 100)
        : 0;

    const response: BulkOperationResponse = {
      id: bulkOp.id,
      operation: operationFromDb(bulkOp.operation),
      content_type: contentTypeFromDb(bulkOp.contentType),
      total_items: bulkOp.totalItems,
      processed_items: bulkOp.processedItems,
      success_count: bulkOp.successCount,
      failure_count: bulkOp.failureCount,
      status: statusFromDb(bulkOp.status),
      progress_percent: progressPercent,
      error_message: bulkOp.errorMessage,
      created_at: bulkOp.createdAt.toISOString(),
      started_at: bulkOp.startedAt?.toISOString() || null,
      completed_at: bulkOp.completedAt?.toISOString() || null,
      created_by: {
        id: bulkOp.createdBy.id,
        name: bulkOp.createdBy.name,
      },
    };

    if (bulkOp.results) {
      const results = bulkOp.results as BulkResultItem[] | { download_url?: string };
      if (Array.isArray(results)) {
        response.results = results;
      } else if (results.download_url) {
        response.download_url = results.download_url;
      }
    }

    return response;
  }
}

export const bulkService = new BulkService();
