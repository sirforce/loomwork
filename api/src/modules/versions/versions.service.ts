import { assertFits } from '../content-model/enforce.js';
import { assertFresh, guarded, savedByNow, savedByView } from './stale.js';
import { afterContent, gateContentChange } from '../content/hooks.js';
import { prisma } from '../../shared/database/client.js';
import { Prisma, VersionStatus } from '@prisma/client';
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

/** The database, or a transaction on it */
type Db = Prisma.TransactionClient;

/** What a list of versions shows: never the text itself */
const LIST_COLUMNS = { versionNumber: true, status: true, locale: true, changeSummary: true, changedFields: true, isDraft: true, createdAt: true, savedBy: true } as const;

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
    const item = await this.assertOwnedContent(organizationId, contentType, contentId);

    const { locale, status, page = 1, page_size = 20 } = options;
    const skip = (page - 1) * page_size;
    const take = Math.min(page_size, 100);

    const where = this.buildVersionWhere(contentType, contentId, { locale, status });

    const [versions, total, live] = await Promise.all([
      this.findVersions(contentType, contentId, where, skip, take, LIST_COLUMNS),
      this.countVersions(contentType, contentId, where),
      this.liveVersionNumber(contentType, contentId, item.status, locale ?? 'en'),
    ]);

    return {
      versions: versions.map((v) => this.mapToVersionListItem(v, live)),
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
    const item = await this.assertOwnedContent(organizationId, contentType, contentId);

    const version = await this.findVersion(contentType, contentId, versionNumber, locale);

    if (!version) {
      throw ApiError.notFound(
        `Version ${versionNumber}`,
        `${contentType}/${contentId}`
      );
    }

    return this.mapToVersionDetail(version, await this.liveVersionNumber(contentType, contentId, item.status, locale));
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

    // Spec 083: the SEO fields are restored with a version, so a comparison names them too (`seo.title`, ...)
    const fromData = this.comparable(from);
    const toData = this.comparable(to);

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
   * Restore a specific version, creating a new version with the restored data.
   *
   * A restore is a save like any other (specs 076 and 083): it is written on top of the newest version, read in
   * the same step that gives it its number, so that of two writers from one base exactly one is written; with
   * `base_version` it is refused as stale when something newer was saved meanwhile. The item's own row is changed
   * after the version is in, so a refused restore leaves nothing behind.
   */
  async restoreVersion(
    organizationId: string,
    contentType: ContentType,
    contentId: string,
    versionNumber: number,
    locale: string,
    request: RestoreVersionRequest
  ): Promise<{ newVersionNumber: number; changedFields: string[]; savedBy: ReturnType<typeof savedByView> }> {
    const item = await this.assertOwnedContent(organizationId, contentType, contentId);

    const versionToRestore = await this.findVersion(contentType, contentId, versionNumber, locale);

    if (!versionToRestore) {
      throw ApiError.notFound(
        `Version ${versionNumber}`,
        `${contentType}/${contentId}`
      );
    }

    const publishes = request.restore_as === 'published';
    const target = { type: contentType, id: contentId };
    if (publishes) {
      await this.assertRestorable(organizationId, contentType, contentId, locale, versionToRestore);
      // An item that is not live goes live in every language it has: the others are checked first, as Publish
      // does (`setStatus` in content/by-id.ts). This language's own newest version is not what goes live.
      if (item.status !== 'PUBLISHED') await this.assertOtherLocalesFit(organizationId, contentType, contentId, locale);
      // Spec 067: restoring a version as published puts that content live, so the publish gate is asked first,
      // with everything that goes live: the fields and the SEO fields
      const v = versionToRestore as unknown as Record<string, unknown>;
      const restored = contentType === 'post' ? { title: v.title, body: v.body, summary: v.summary } : { fields: v.fields };
      const seo = versionToRestore.seo && typeof versionToRestore.seo === 'object' ? { seo: versionToRestore.seo } : {};
      await gateContentChange(contentType, 'publish', organizationId, target, { locale, status: 'published', restored_version: versionNumber, ...restored, ...seo });
    }

    const result = await guarded(async () => {
      const [newest] = await this.findVersions(contentType, contentId, { locale }, 0, 1);
      await assertFresh(contentType, contentId, locale, request.base_version, newest);
      const newVersionNumber = (newest?.versionNumber ?? 0) + 1;
      // The names of what a restore changes, against what was newest: for the history, the stale-draft answer
      // and the audit log. Never values.
      const changedFields = newest ? this.detectChanges(this.comparable(newest), this.comparable(versionToRestore)).changedFields : [];

      // All or nothing: the version, what it supersedes and the item's row. (A lost race for the version number
      // fails the insert, rolls back, and `guarded` runs this again.)
      await prisma.$transaction(async (tx) => {
        await this.createRestoredVersion(contentType, contentId, locale, newVersionNumber, versionToRestore, request, changedFields, tx);
        if (publishes) {
          // What was live until now is superseded (after the new one is in, as on a publish)
          await this.supersedeLive(contentType, contentId, locale, newVersionNumber, tx);
          await this.updateContentStatus(organizationId, contentType, contentId, 'PUBLISHED', tx);
        }
      });

      return { newVersionNumber, changedFields, savedBy: savedByView(savedByNow().savedBy) };
    });
    // The announce hooks hear of a publish, as of one from the editor. (A draft restore runs no write hooks,
    // on purpose: it is a copy of what was saved before, and changes nothing that is public.)
    if (publishes) afterContent(contentType, ['publish'], organizationId, target);
    return result;
  }

  /** The newest version of every other language fits the type, before an item that is not live goes live */
  private async assertOtherLocalesFit(organizationId: string, contentType: ContentType, contentId: string, locale: string): Promise<void> {
    if (contentType === 'post') return;
    const where = { id: contentId, organizationId, deletedAt: null };
    const versions = { where: { locale: { not: locale } }, select: { locale: true, fields: true }, orderBy: { versionNumber: 'desc' as const } };
    const found =
      contentType === 'page'
        ? await prisma.page.findFirst({ where, select: { pageType: { select: { schema: true } }, versions } })
        : await prisma.collectionItem.findFirst({ where, select: { collection: { select: { schema: true } }, versions } });
    if (!found) return;
    const schema = 'pageType' in found ? found.pageType?.schema : found.collection.schema;
    // (Newest first: the first of each language is its newest)
    const newest = new Map<string, Record<string, unknown>>();
    for (const v of found.versions) if (!newest.has(v.locale)) newest.set(v.locale, (v.fields ?? {}) as Record<string, unknown>);
    if (!newest.size) return;
    await assertFits(organizationId, contentType, schema, [...newest].map(([l, fields]) => ({ locale: l, fields, stored: fields })), true);
  }

  /** An item's address and status, for the event of a change made by id. Nothing of its text is read. */
  async addressOf(organizationId: string, contentType: ContentType, contentId: string): Promise<{ status: 'draft' | 'published'; data: Record<string, unknown> } | null> {
    const where = { id: contentId, organizationId, deletedAt: null };
    const status = (s: string) => (s === 'PUBLISHED' ? ('published' as const) : ('draft' as const));
    if (contentType === 'page') {
      const page = await prisma.page.findFirst({ where, select: { status: true, slug: true, pageType: { select: { slug: true } } } });
      return page && { status: status(page.status), data: { slug: page.slug, page_type: page.pageType?.slug ?? '*' } };
    }
    if (contentType === 'post') {
      const post = await prisma.post.findFirst({ where, select: { status: true, slug: true } });
      return post && { status: status(post.status), data: { slug: post.slug } };
    }
    const item = await prisma.collectionItem.findFirst({ where, select: { status: true, numericId: true, collection: { select: { key: true } } } });
    return item && { status: status(item.status), data: { collection: item.collection.key, id: item.numericId } };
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
  ): Promise<{ id: string; status: string }> {
    const where = { id: contentId, organizationId, deletedAt: null };
    const select = { id: true, status: true };
    let owned: { id: string; status: string } | null = null;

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
    return owned;
  }

  /** The version of a locale that a site is shown: the newest that is not a draft, while the item is published */
  private async liveVersionNumber(contentType: ContentType, contentId: string, itemStatus: string, locale: string): Promise<number | null> {
    if (itemStatus !== 'PUBLISHED') return null;
    const [live] = await this.findVersions(contentType, contentId, { locale, isDraft: false }, 0, 1, { versionNumber: true });
    return live?.versionNumber ?? null;
  }

  /** Versions that were published before `keep` are no longer what is live */
  private async supersedeLive(contentType: ContentType, contentId: string, locale: string, keep: number, db: Db = prisma): Promise<void> {
    const which = { locale, status: 'PUBLISHED' as const, versionNumber: { lt: keep } };
    const data = { status: 'SUPERSEDED' as const };
    switch (contentType) {
      case 'page':
        await db.pageVersion.updateMany({ where: { pageId: contentId, ...which }, data });
        break;
      case 'post':
        await db.postVersion.updateMany({ where: { postId: contentId, ...which }, data });
        break;
      case 'collection_item':
        await db.collectionItemVersion.updateMany({ where: { collectionItemId: contentId, ...which }, data });
        break;
    }
  }

  /** A version's fields, and its SEO fields as `seo.<name>`: what a comparison and a restore's changes are made of */
  private comparable(version: VersionRecord): Record<string, unknown> {
    const seo = version.seo && typeof version.seo === 'object' && !Array.isArray(version.seo) ? (version.seo as Record<string, unknown>) : {};
    return { ...this.extractFields(version), ...Object.fromEntries(Object.entries(seo).map(([key, value]) => [`seo.${key}`, value])) };
  }

  private buildVersionWhere(
    _contentType: ContentType,
    _contentId: string,
    filters: { locale?: string | undefined; status?: VersionStatus | undefined }
  ): Record<string, unknown> {
    // (Callers inside this class also pass `isDraft` straight to `findVersions`)
    const where: Record<string, unknown> = {};

    if (filters.locale) {
      where.locale = filters.locale;
    }

    if (filters.status) {
      where.status = filters.status;
    }

    return where;
  }

  /** `select`: only these columns (a list never reads the text); left out, whole versions */
  private async findVersions(
    contentType: ContentType,
    contentId: string,
    where: Record<string, unknown>,
    skip: number,
    take: number,
    select?: Record<string, true>
  ): Promise<VersionRecord[]> {
    const rest = { orderBy: { versionNumber: 'desc' as const }, skip, take, ...(select && { select }) };
    switch (contentType) {
      case 'page':
        return prisma.pageVersion.findMany({ where: { pageId: contentId, ...where }, ...rest });
      case 'post':
        return prisma.postVersion.findMany({ where: { postId: contentId, ...where }, ...rest });
      case 'collection_item':
        return prisma.collectionItemVersion.findMany({ where: { collectionItemId: contentId, ...where }, ...rest });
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
    request: RestoreVersionRequest,
    changedFields: string[] = [],
    db: Db = prisma
  ): Promise<void> {
    const changeSummary =
      request.change_summary ??
      `Restored from version ${versionToRestore.versionNumber}`;

    const isDraft = request.restore_as === 'draft';
    const status: VersionStatus = 'RESTORED';

    switch (contentType) {
      case 'page': {
        const pageVersion = versionToRestore as PageVersionRecord;
        await db.pageVersion.create({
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
            changedFields,
            isDraft,
          },
        });
        break;
      }
      case 'post': {
        const postVersion = versionToRestore as PostVersionRecord;
        await db.postVersion.create({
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
            changedFields,
            isDraft,
          },
        });
        break;
      }
      case 'collection_item': {
        const itemVersion = versionToRestore as CollectionItemVersionRecord;
        await db.collectionItemVersion.create({
          data: {
            collectionItemId: contentId,
            locale,
            versionNumber: newVersionNumber,
            ...savedByNow(),
            status,
            fields: itemVersion.fields as object,
            ...(itemVersion.seo ? { seo: itemVersion.seo } : {}),
            changeSummary,
            changedFields,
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
    status: 'DRAFT' | 'PUBLISHED',
    db: Db = prisma
  ): Promise<void> {
    // Scoped by organization as well as id: the update can never reach another tenant's content
    const where = { id: contentId, organizationId, deletedAt: null };
    // An item that was published before keeps the day it first was (a post's date on the site), as on a publish
    // from the editor. Two steps, so that the day is only ever filled in, never replaced.
    const steps: Array<{ where: typeof where & { publishedAt?: null }; data: { status?: 'DRAFT' | 'PUBLISHED'; publishedAt?: Date } }> = [
      { where, data: { status } },
      ...(status === 'PUBLISHED' ? [{ where: { ...where, publishedAt: null }, data: { publishedAt: new Date() } }] : []),
    ];

    for (const step of steps) {
      switch (contentType) {
        case 'page':
          await db.page.updateMany(step);
          break;
        case 'post':
          await db.post.updateMany(step);
          break;
        case 'collection_item':
          await db.collectionItem.updateMany(step);
          break;
      }
    }
  }

  private mapToVersionListItem(version: VersionRecord, live: number | null = null): VersionListItem {
    return {
      version_number: version.versionNumber,
      status: version.status.toLowerCase(),
      is_draft: version.isDraft,
      live: version.versionNumber === live,
      saved_by: savedByView(version.savedBy),
      locale: version.locale,
      change_summary: version.changeSummary,
      changed_fields: version.changedFields,
      created_at: version.createdAt.toISOString(),
    };
  }

  private mapToVersionDetail(version: VersionRecord, live: number | null = null): VersionDetail {
    return {
      version_number: version.versionNumber,
      status: version.status.toLowerCase(),
      is_draft: version.isDraft,
      live: version.versionNumber === live,
      saved_by: savedByView(version.savedBy),
      locale: version.locale,
      data: this.extractFields(version),
      seo: version.seo && typeof version.seo === 'object' ? (version.seo as Record<string, unknown>) : null,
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
  /** Who saved it (spec 076): a stored actor */
  savedBy?: unknown;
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
