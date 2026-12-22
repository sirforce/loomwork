import { assertFits } from '../content-model/enforce.js';
import { savedByNow } from './stale.js';
import { gateContentChange } from '../content/hooks.js';
import { prisma } from '../../shared/database/client.js';
import { VersionStatus } from '@prisma/client';
import {
  ContentType,
  VersionListItem,
  VersionDetail,
  VersionListOptions,
  VersionComparison,
  FieldChange,
  ChangeDetectionResult,
  RestoreVersionRequest,
} from './versions.types.js';
import { ApiError } from '../../shared/errors/index.js';

export class VersionsService {
  /**
   * List all versions for a content item
   */
  async listVersions(
    organizationId: string,
    contentType: ContentType,
    contentId: string,
    options: VersionListOptions = {}
  ): Promise<{ versions: VersionListItem[]; total: number }> {
    await this.assertOwnedContent(organizationId, contentType, contentId);

    const { locale, status, page = 1, page_size = 20 } = options;
    const skip = (page - 1) * page_size;
    const take = Math.min(page_size, 100);

    const where = this.buildVersionWhere(contentType, contentId, { locale, status });

    const [versions, total] = await Promise.all([
      this.findVersions(contentType, contentId, where, skip, take),
      this.countVersions(contentType, contentId, where),
    ]);

    return {
      versions: versions.map((v) => this.mapToVersionListItem(v)),
      total,
    };
  }

  /**
   * Get a specific version by version number
   */
  async getVersion(
    organizationId: string,
    contentType: ContentType,
    contentId: string,
    versionNumber: number,
    locale: string = 'en'
  ): Promise<VersionDetail> {
    await this.assertOwnedContent(organizationId, contentType, contentId);

    const version = await this.findVersion(contentType, contentId, versionNumber, locale);

    if (!version) {
      throw ApiError.notFound(
        `Version ${versionNumber}`,
        `${contentType}/${contentId}`
      );
    }

    return this.mapToVersionDetail(version);
  }

  /**
   * Compare two versions of a content item
   */
  async compareVersions(
    organizationId: string,
    contentType: ContentType,
    contentId: string,
    fromVersion: number,
    toVersion: number,
    locale: string = 'en'
  ): Promise<VersionComparison> {
    await this.assertOwnedContent(organizationId, contentType, contentId);

    if (fromVersion === toVersion) {
      throw ApiError.badRequest('Cannot compare a version to itself', { code: 'SAME_VERSION' });
    }

    const [from, to] = await Promise.all([
      this.findVersion(contentType, contentId, fromVersion, locale),
      this.findVersion(contentType, contentId, toVersion, locale),
    ]);

    if (!from) {
      throw ApiError.notFound(
        `Version ${fromVersion}`,
        `${contentType}/${contentId}`
      );
    }

    if (!to) {
      throw ApiError.notFound(
        `Version ${toVersion}`,
        `${contentType}/${contentId}`
      );
    }

    const fromData = this.extractFields(from);
    const toData = this.extractFields(to);

    const changes = this.computeFieldChanges(fromData, toData);
    const summary = this.summarizeChanges(changes);

    return {
      from_version: fromVersion,
      to_version: toVersion,
      changes,
      summary,
    };
  }

  /**
   * Restore a specific version, creating a new version with the restored data
   */
  async restoreVersion(
    organizationId: string,
    contentType: ContentType,
    contentId: string,
    versionNumber: number,
    locale: string,
    request: RestoreVersionRequest
  ): Promise<{ newVersionNumber: number }> {
    await this.assertOwnedContent(organizationId, contentType, contentId);

    const versionToRestore = await this.findVersion(contentType, contentId, versionNumber, locale);

    if (!versionToRestore) {
      throw ApiError.notFound(
        `Version ${versionNumber}`,
        `${contentType}/${contentId}`
      );
    }

    if (request.restore_as === 'published') await this.assertRestorable(organizationId, contentType, contentId, locale, versionToRestore);
    // Spec 067: restoring a version as published puts that content live, so the publish gate is asked first
    if (request.restore_as === 'published') {
      const resource = contentType;
      const v = versionToRestore as unknown as Record<string, unknown>;
      const restored = resource === 'post' ? { title: v.title, body: v.body, summary: v.summary } : { fields: v.fields };
      await gateContentChange(resource, 'publish', organizationId, { type: resource, id: contentId }, { locale, status: 'published', restored_version: versionNumber, ...restored });
    }

    // Get the current highest version number
    const latestVersion = await this.getLatestVersionNumber(contentType, contentId, locale);
    const newVersionNumber = latestVersion + 1;

    // Create the new version with restored data
    await this.createRestoredVersion(
      contentType,
      contentId,
      locale,
      newVersionNumber,
      versionToRestore,
      request
    );

    // Update the content status if restoring as published
    if (request.restore_as === 'published') {
      await this.updateContentStatus(organizationId, contentType, contentId, 'PUBLISHED');
    }

    return { newVersionNumber };
  }

  /** Spec 079: an old version may not fit its type any more, and may not go live then */
  private async assertRestorable(organizationId: string, contentType: ContentType, contentId: string, locale: string, version: VersionRecord): Promise<void> {
    if (contentType === 'post') return;
    const where = { id: contentId, organizationId };
    const schema =
      contentType === 'page'
        ? (await prisma.page.findFirst({ where, select: { pageType: { select: { schema: true } } } }))?.pageType?.schema
        : (await prisma.collectionItem.findFirst({ where, select: { collection: { select: { schema: true } } } }))?.collection.schema;
    const fields = ((version as { fields?: unknown }).fields ?? {}) as Record<string, unknown>;
    await assertFits(organizationId, contentType, schema, [{ locale, fields, stored: fields }], true);
  }

  /**
   * Detect changes between old and new data
   */
  detectChanges(
    oldData: Record<string, unknown>,
    newData: Record<string, unknown>
  ): ChangeDetectionResult {
    const changedFields: string[] = [];

    const allKeys = new Set([...Object.keys(oldData), ...Object.keys(newData)]);

    for (const key of allKeys) {
      if (!this.deepEqual(oldData[key], newData[key])) {
        changedFields.push(key);
      }
    }

    const changeSummary =
      changedFields.length > 0
        ? `Updated ${changedFields.slice(0, 3).join(', ')}${changedFields.length > 3 ? ` and ${changedFields.length - 3} more` : ''}`
        : 'No changes';

    return { changedFields, changeSummary };
  }

  /**
   * Get the next version number for a content item
   */
  async getNextVersionNumber(
    contentType: ContentType,
    contentId: string,
    locale: string
  ): Promise<number> {
    const latest = await this.getLatestVersionNumber(contentType, contentId, locale);
    return latest + 1;
  }

  // Private helper methods

  /**
   * Versions carry no organization of their own: every operation first checks that the parent
   * content exists, is not deleted and belongs to the caller's organization. Content of another
   * organization answers "not found", the same as an id that does not exist.
   */
  private async assertOwnedContent(
    organizationId: string,
    contentType: ContentType,
    contentId: string
  ): Promise<void> {
    const where = { id: contentId, organizationId, deletedAt: null };
    const select = { id: true };
    let owned: { id: string } | null = null;

    switch (contentType) {
      case 'page':
        owned = await prisma.page.findFirst({ where, select });
        break;
      case 'post':
        owned = await prisma.post.findFirst({ where, select });
        break;
      case 'collection_item':
        owned = await prisma.collectionItem.findFirst({ where, select });
        break;
    }

    if (!owned) {
      throw ApiError.notFound(contentType, contentId);
    }
  }

  private buildVersionWhere(
    _contentType: ContentType,
    _contentId: string,
    filters: { locale?: string | undefined; status?: VersionStatus | undefined }
  ): Record<string, unknown> {
    const where: Record<string, unknown> = {};

    if (filters.locale) {
      where.locale = filters.locale;
    }

    if (filters.status) {
      where.status = filters.status;
    }

    return where;
  }

  private async findVersions(
    contentType: ContentType,
    contentId: string,
    where: Record<string, unknown>,
    skip: number,
    take: number
  ): Promise<VersionRecord[]> {
    switch (contentType) {
      case 'page':
        return prisma.pageVersion.findMany({
          where: { pageId: contentId, ...where },
          orderBy: { versionNumber: 'desc' },
          skip,
          take,
        });
      case 'post':
        return prisma.postVersion.findMany({
          where: { postId: contentId, ...where },
          orderBy: { versionNumber: 'desc' },
          skip,
          take,
        });
      case 'collection_item':
        return prisma.collectionItemVersion.findMany({
          where: { collectionItemId: contentId, ...where },
          orderBy: { versionNumber: 'desc' },
          skip,
          take,
        });
    }
  }

  private async countVersions(
    contentType: ContentType,
    contentId: string,
    where: Record<string, unknown>
  ): Promise<number> {
    switch (contentType) {
      case 'page':
        return prisma.pageVersion.count({
          where: { pageId: contentId, ...where },
        });
      case 'post':
        return prisma.postVersion.count({
          where: { postId: contentId, ...where },
        });
      case 'collection_item':
        return prisma.collectionItemVersion.count({
          where: { collectionItemId: contentId, ...where },
        });
    }
  }

  private async findVersion(
    contentType: ContentType,
    contentId: string,
    versionNumber: number,
    locale: string
  ): Promise<VersionRecord | null> {
    switch (contentType) {
      case 'page':
        return prisma.pageVersion.findUnique({
          where: {
            pageId_locale_versionNumber: {
              pageId: contentId,
              locale,
              versionNumber,
            },
          },
        });
      case 'post':
        return prisma.postVersion.findUnique({
          where: {
            postId_locale_versionNumber: {
              postId: contentId,
              locale,
              versionNumber,
            },
          },
        });
      case 'collection_item':
        return prisma.collectionItemVersion.findUnique({
          where: {
            collectionItemId_locale_versionNumber: {
              collectionItemId: contentId,
              locale,
              versionNumber,
            },
          },
        });
    }
  }

  private async getLatestVersionNumber(
    contentType: ContentType,
    contentId: string,
    locale: string
  ): Promise<number> {
    let latest: { versionNumber: number } | null = null;

    switch (contentType) {
      case 'page':
        latest = await prisma.pageVersion.findFirst({
          where: { pageId: contentId, locale },
          orderBy: { versionNumber: 'desc' },
          select: { versionNumber: true },
        });
        break;
      case 'post':
        latest = await prisma.postVersion.findFirst({
          where: { postId: contentId, locale },
          orderBy: { versionNumber: 'desc' },
          select: { versionNumber: true },
        });
        break;
      case 'collection_item':
        latest = await prisma.collectionItemVersion.findFirst({
          where: { collectionItemId: contentId, locale },
          orderBy: { versionNumber: 'desc' },
          select: { versionNumber: true },
        });
        break;
    }

    return latest?.versionNumber ?? 0;
  }

  private async createRestoredVersion(
    contentType: ContentType,
    contentId: string,
    locale: string,
    newVersionNumber: number,
    versionToRestore: VersionRecord,
    request: RestoreVersionRequest
  ): Promise<void> {
    const changeSummary =
      request.change_summary ??
      `Restored from version ${versionToRestore.versionNumber}`;

    const isDraft = request.restore_as === 'draft';
    const status: VersionStatus = 'RESTORED';

    switch (contentType) {
      case 'page': {
        const pageVersion = versionToRestore as PageVersionRecord;
        await prisma.pageVersion.create({
          data: {
            pageId: contentId,
            locale,
            versionNumber: newVersionNumber,
            ...savedByNow(),
            status,
            title: pageVersion.title,
            fields: pageVersion.fields as object,
            ...(pageVersion.seo ? { seo: pageVersion.seo } : {}),
            changeSummary,
            changedFields: [],
            isDraft,
          },
        });
        break;
      }
      case 'post': {
        const postVersion = versionToRestore as PostVersionRecord;
        await prisma.postVersion.create({
          data: {
            postId: contentId,
            locale,
            versionNumber: newVersionNumber,
            ...savedByNow(),
            status,
            title: postVersion.title,
            body: postVersion.body,
            summary: postVersion.summary,
            featuredImage: postVersion.featuredImage,
            featuredImageAlt: postVersion.featuredImageAlt,
            seoTitle: postVersion.seoTitle,
            seoDescription: postVersion.seoDescription,
            ...(postVersion.seo ? { seo: postVersion.seo } : {}),
            changeSummary,
            changedFields: [],
            isDraft,
          },
        });
        break;
      }
      case 'collection_item': {
        const itemVersion = versionToRestore as CollectionItemVersionRecord;
        await prisma.collectionItemVersion.create({
          data: {
            collectionItemId: contentId,
            locale,
            versionNumber: newVersionNumber,
            ...savedByNow(),
            status,
            fields: itemVersion.fields as object,
            ...(itemVersion.seo ? { seo: itemVersion.seo } : {}),
            changeSummary,
            changedFields: [],
            isDraft,
          },
        });
        break;
      }
    }
  }

  private async updateContentStatus(
    organizationId: string,
    contentType: ContentType,
    contentId: string,
    status: 'DRAFT' | 'PUBLISHED'
  ): Promise<void> {
    const data = {
      status,
      publishedAt: status === 'PUBLISHED' ? new Date() : null,
    };
    // Scoped by organization as well as id: the update can never reach another tenant's content
    const where = { id: contentId, organizationId, deletedAt: null };

    switch (contentType) {
      case 'page':
        await prisma.page.updateMany({ where, data });
        break;
      case 'post':
        await prisma.post.updateMany({ where, data });
        break;
      case 'collection_item':
        await prisma.collectionItem.updateMany({ where, data });
        break;
    }
  }

  private mapToVersionListItem(version: VersionRecord): VersionListItem {
    return {
      version_number: version.versionNumber,
      status: version.status.toLowerCase(),
      locale: version.locale,
      change_summary: version.changeSummary,
      changed_fields: version.changedFields,
      created_at: version.createdAt.toISOString(),
    };
  }

  private mapToVersionDetail(version: VersionRecord): VersionDetail {
    return {
      version_number: version.versionNumber,
      status: version.status.toLowerCase(),
      locale: version.locale,
      data: this.extractFields(version),
      change_summary: version.changeSummary,
      changed_fields: version.changedFields,
      created_at: version.createdAt.toISOString(),
    };
  }

  private extractFields(version: VersionRecord): Record<string, unknown> {
    if ('fields' in version && version.fields) {
      // Page or Collection Item version
      const data = version.fields as Record<string, unknown>;
      if ('title' in version) {
        return { title: version.title, ...data };
      }
      return data;
    } else if ('title' in version) {
      // Post version
      const postVersion = version as PostVersionRecord;
      return {
        title: postVersion.title,
        body: postVersion.body,
        summary: postVersion.summary,
        featured_image: postVersion.featuredImage,
        featured_image_alt: postVersion.featuredImageAlt,
        seo_title: postVersion.seoTitle,
        seo_description: postVersion.seoDescription,
      };
    }
    return {};
  }

  private computeFieldChanges(
    fromData: Record<string, unknown>,
    toData: Record<string, unknown>
  ): FieldChange[] {
    const changes: FieldChange[] = [];
    const allKeys = new Set([...Object.keys(fromData), ...Object.keys(toData)]);

    for (const key of allKeys) {
      const fromValue = fromData[key];
      const toValue = toData[key];

      if (fromValue === undefined && toValue !== undefined) {
        changes.push({ field: key, type: 'added', from: null, to: toValue });
      } else if (fromValue !== undefined && toValue === undefined) {
        changes.push({ field: key, type: 'removed', from: fromValue, to: null });
      } else if (!this.deepEqual(fromValue, toValue)) {
        changes.push({ field: key, type: 'modified', from: fromValue, to: toValue });
      }
    }

    return changes;
  }

  private summarizeChanges(changes: FieldChange[]): {
    added: number;
    modified: number;
    removed: number;
  } {
    return {
      added: changes.filter((c) => c.type === 'added').length,
      modified: changes.filter((c) => c.type === 'modified').length,
      removed: changes.filter((c) => c.type === 'removed').length,
    };
  }

  private deepEqual(a: unknown, b: unknown): boolean {
    if (a === b) return true;
    if (a === null || b === null) return false;
    if (typeof a !== typeof b) return false;

    if (typeof a === 'object') {
      if (Array.isArray(a) && Array.isArray(b)) {
        if (a.length !== b.length) return false;
        return a.every((item, index) => this.deepEqual(item, b[index]));
      }

      if (Array.isArray(a) || Array.isArray(b)) return false;

      const aObj = a as Record<string, unknown>;
      const bObj = b as Record<string, unknown>;
      const aKeys = Object.keys(aObj);
      const bKeys = Object.keys(bObj);

      if (aKeys.length !== bKeys.length) return false;

      return aKeys.every((key) => this.deepEqual(aObj[key], bObj[key]));
    }

    return false;
  }
}

// Type definitions for version records
interface BaseVersionRecord {
  versionNumber: number;
  status: VersionStatus;
  locale: string;
  changeSummary: string | null;
  changedFields: string[];
  isDraft: boolean;
  createdAt: Date;
  /** SEO values (spec 039), restored with the content */
  seo?: unknown;
}

interface PageVersionRecord extends BaseVersionRecord {
  pageId: string;
  title: string;
  fields: unknown;
}

interface PostVersionRecord extends BaseVersionRecord {
  postId: string;
  title: string;
  body: string;
  summary: string | null;
  featuredImage: string | null;
  featuredImageAlt: string | null;
  seoTitle: string | null;
  seoDescription: string | null;
}

interface CollectionItemVersionRecord extends BaseVersionRecord {
  collectionItemId: string;
  fields: unknown;
}

type VersionRecord = PageVersionRecord | PostVersionRecord | CollectionItemVersionRecord;

export const versionsService = new VersionsService();
