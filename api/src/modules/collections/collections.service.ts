import { ReferenceExpander } from '../content/expand-references.js';
import { prisma } from '../../shared/database/client.js';
import { Prisma, VersionStatus } from '@prisma/client';
import { ApiError } from '../../shared/errors/api-error.js';
import { excludeDeleted, getSoftDeleteTimestamp } from '../../shared/database/index.js';
import { localizationService } from '../localization/localization.service.js';
import { isLocalizedFields } from '../localization/localization.types.js';
import { versionsService } from '../versions/versions.service.js';
import type {
  CollectionItemWithVersions,
  ListCollectionOptions,
  CreateCollectionItemInput,
  UpdateCollectionItemInput,
  CollectionPaginatedResult,
  CollectionItemResponse,
} from './collections.types.js';
import { parseSortOrder } from './collections.types.js';
import { loadSeoContext } from '../seo/site.service.js';
import { withMedia } from '../seo/seo-media.js';
import { itemSubject, localesById, resolveSubject } from '../seo/seo-items.js';
import { parseSeoInput, seoData } from '../seo/seo-write.js';
import { sameAsLatest } from '../versions/same-as-latest.js';

export class CollectionsService {
  /**
   * List items from one or more collections
   */
  async list(
    organizationId: string,
    collectionKeys: string[],
    options: ListCollectionOptions
  ): Promise<CollectionPaginatedResult> {
    const { page, pageSize, locale, preview, fieldFilters, order } = options;
    const skip = (page - 1) * pageSize;

    // Get organization locale settings for fallback
    const localeSettings = await localizationService.getLocaleSettings(organizationId);
    const defaultLocale = localeSettings.default_locale;

    // Find collections by key
    const collections = await prisma.collection.findMany({
      where: {
        organizationId,
        key: { in: collectionKeys },
      },
    });

    if (collections.length === 0) {
      return {
        meta: { count: 0, previous_page: null, next_page: null },
        data: Object.fromEntries(collectionKeys.map((k) => [k, []])),
      };
    }

    const collectionIds = collections.map((c) => c.id);
    const collectionKeyMap = new Map(collections.map((c) => [c.id, c.key]));

    // Build where clause
    const where: Prisma.CollectionItemWhereInput = excludeDeleted({
      organizationId,
      collectionId: { in: collectionIds },
    });

    // Filter by status unless preview
    if (!preview) {
      where.status = 'PUBLISHED';
    }

    const hasFieldFilters = !!(fieldFilters && Object.keys(fieldFilters).length > 0);
    const fieldOrder = order && order.includes('fields.') ? parseSortOrder(order) : null;
    const fieldName = fieldOrder ? fieldOrder.field.replace(/^fields\./, '') : null;

    let orderBy: Prisma.CollectionItemOrderByWithRelationInput = { createdAt: 'desc' };
    if (order && !fieldOrder) {
      const { field, direction } = parseSortOrder(order);
      if (field === 'created') orderBy = { createdAt: direction };
      else if (field === 'updated') orderBy = { updatedAt: direction };
    }

    const localesToFetch = locale !== defaultLocale ? [locale, defaultLocale] : [locale];
    const versionsWhere: Prisma.CollectionItemVersionWhereInput = {
      locale: { in: localesToFetch },
      ...(!preview && { isDraft: false }),
    };

    if (hasFieldFilters) {
      where.versions = {
        some: {
          ...versionsWhere,
          AND: Object.entries(fieldFilters!).map(([field, value]) => ({
            fields: { path: [field], equals: value },
          })),
        },
      };
    }

    const LIST_INMEMORY_CAP = 10_000;
    const paginateInMemory = hasFieldFilters || !!fieldOrder;

    const listArgs = {
      where,
      include: {
        collection: true as const,
        versions: {
          where: versionsWhere,
          orderBy: { createdAt: 'desc' as const },
        },
      },
      orderBy,
      ...(paginateInMemory ? { take: LIST_INMEMORY_CAP as number } : { skip, take: pageSize as number }),
    };
    const [items, dbCount] = await Promise.all([
      prisma.collectionItem.findMany(listArgs),
      prisma.collectionItem.count({ where }),
    ]);

    const seoCtx = options.seo ? await withMedia(await loadSeoContext(organizationId), organizationId, items.map((i) => i.versions)) : null;
    const seoLocales = seoCtx ? await localesById(seoCtx, 'collection_item', items.map((i) => i.id), preview) : null;

    const expander = (options.levels ?? 1) > 1
      ? new ReferenceExpander({ organizationId, locale, defaultLocale, preview })
      : null;

    type Row = { key: string; response: CollectionItemResponse };
    const rows: Row[] = [];

    for (const item of items) {
      const collKey = collectionKeyMap.get(item.collectionId);
      if (!collKey) continue;

      const requestedVersion = item.versions.find(v => v.locale === locale);
      const fallbackVersion = item.versions.find(v => v.locale === defaultLocale);
      const version = requestedVersion ?? fallbackVersion;
      if (!version) continue;

      const response = this.transformItemToResponse({
        ...item,
        versions: [version],
      } as CollectionItemWithVersions);

      response.meta.locale = version.locale;
      // The editor (preview) needs the item's status, and whether what it shows is a draft over a live item
      if (preview) {
        response.meta.status = item.status === 'PUBLISHED' ? 'published' : 'draft';
        response.meta.has_unpublished_changes = item.status === 'PUBLISHED' && version.isDraft === true;
      }
      if (!requestedVersion && fallbackVersion) {
        response.meta.locale_fallback = true;
        response.meta.requested_locale = locale;
      }

      if (seoCtx) {
        const subject = itemSubject(item, version);
        response.meta.seo = resolveSubject(seoCtx, subject, version.locale, seoLocales!.get(item.id) ?? [version.locale]);
        response.meta.seo_fields = subject.seo;
      }

      if (hasFieldFilters) {
        if (!Object.entries(fieldFilters!).every(([field, value]) => response[field] === value)) continue;
      }

      if (expander) {
        const { meta, ...fields } = response;
        Object.assign(response, await expander.expand(fields, item.collection.schema, options.levels ?? 1), { meta });
      }

      rows.push({ key: collKey, response });
    }

    if (fieldOrder && fieldName) {
      rows.sort((a, b) => {
        const cmp = String(a.response[fieldName] ?? '').localeCompare(String(b.response[fieldName] ?? ''));
        return fieldOrder.direction === 'desc' ? -cmp : cmp;
      });
    }

    const exactCount = paginateInMemory ? rows.length : dbCount;
    const pageRows = paginateInMemory ? rows.slice(skip, skip + pageSize) : rows;

    const grouped: Record<string, CollectionItemResponse[]> = {};
    for (const collKey of collectionKeys) grouped[collKey] = [];
    for (const row of pageRows) grouped[row.key]!.push(row.response);

    return {
      meta: {
        count: exactCount,
        previous_page: page > 1 ? page - 1 : null,
        next_page: skip + pageRows.length < exactCount ? page + 1 : null,
      },
      data: grouped,
    };
  }

  /**
   * Create a new collection item
   */
  async create(
    organizationId: string,
    input: CreateCollectionItemInput
  ): Promise<void> {
    const { key, status, fields, locale = 'en' } = input;
    const seo = parseSeoInput(input.seo);

    // Get organization locale settings
    const localeSettings = await localizationService.getLocaleSettings(organizationId);

    // Map status to uppercase
    const dbStatus = status === 'published' ? 'PUBLISHED' : 'DRAFT';

    // Find collection by key
    const collection = await prisma.collection.findFirst({
      where: {
        key,
        organizationId,
      },
    });

    if (!collection) {
      throw ApiError.notFound('Collection', key);
    }

    // Generate numeric ID
    const org = await prisma.organization.update({
      where: { id: organizationId },
      data: { collectionItemCounter: { increment: 1 } },
      select: { collectionItemCounter: true },
    });

    const numericId = org.collectionItemCounter;

    // Determine version status based on item status
    const versionStatus: VersionStatus = status === 'published' ? 'PUBLISHED' : 'DRAFT';

    // Check if fields are localized (nested by locale)
    if (isLocalizedFields(fields)) {
      // Validate all provided locales
      for (const localeKey of Object.keys(fields)) {
        if (!localeSettings.locales.includes(localeKey)) {
          throw ApiError.badRequest(`Invalid locale: ${localeKey}`);
        }
      }

      // Create item with versions for each locale
      await prisma.collectionItem.create({
        data: {
          numericId,
          status: dbStatus,
          organizationId,
          collectionId: collection.id,
          versions: {
            create: Object.entries(fields).map(([localeKey, localeFields]) => {
              const fieldsObj = localeFields as Record<string, unknown>;
              return {
                locale: localeKey,
                versionNumber: 1,
                status: versionStatus,
                fields: localeFields as Prisma.InputJsonValue,
                ...seoData(null, seo),
                changeSummary: 'Initial version',
                changedFields: Object.keys(fieldsObj),
                isDraft: status === 'draft',
              };
            }),
          },
        },
      });
    } else {
      // Single locale
      const targetLocale = locale ?? localeSettings.default_locale;

      // Create item with initial version
      await prisma.collectionItem.create({
        data: {
          numericId,
          status: dbStatus,
          organizationId,
          collectionId: collection.id,
          versions: {
            create: {
              locale: targetLocale,
              versionNumber: 1,
              status: versionStatus,
              fields: fields as Prisma.InputJsonValue,
              ...seoData(null, seo),
              changeSummary: 'Initial version',
              changedFields: Object.keys(fields),
              isDraft: status === 'draft',
            },
          },
        },
      });
    }
  }

  /**
   * Update a collection item
   */
  async update(
    organizationId: string,
    collectionKey: string,
    itemId: number,
    input: UpdateCollectionItemInput,
    mode: 'PUT' | 'PATCH'
  ): Promise<void> {
    const { status, fields, locale = 'en' } = input;
    const seo = parseSeoInput(input.seo);

    // Get organization locale settings
    const localeSettings = await localizationService.getLocaleSettings(organizationId);

    // Find collection
    const collection = await prisma.collection.findFirst({
      where: {
        key: collectionKey,
        organizationId,
      },
    });

    if (!collection) {
      throw ApiError.notFound('Collection', collectionKey);
    }

    // Find item
    const item = await prisma.collectionItem.findFirst({
      where: excludeDeleted({
        numericId: itemId,
        collectionId: collection.id,
        organizationId,
      }),
    });

    if (!item) {
      throw ApiError.notFound('CollectionItem', String(itemId));
    }

    // A draft save on a live item writes a draft version only; Publish is what goes live
    const draftOverLive =
      status === 'draft' &&
      item.status === 'PUBLISHED' &&
      (fields !== undefined || seo !== undefined);

    // Update item status if provided
    const updateData: Prisma.CollectionItemUpdateInput = {
      updatedAt: new Date(),
    };

    if (status && !draftOverLive) {
      updateData.status = status === 'published' ? 'PUBLISHED' : 'DRAFT';
    }

    await prisma.collectionItem.update({
      where: { id: item.id },
      data: updateData,
    });

    // Determine the effective status for isDraft
    const effectiveStatus = draftOverLive ? 'draft' : (status ?? (item.status === 'PUBLISHED' ? 'published' : 'draft'));
    const versionStatus: VersionStatus = effectiveStatus === 'published' ? 'PUBLISHED' : 'DRAFT';

    // Check if fields are localized (nested by locale)
    if (fields && isLocalizedFields(fields)) {
      // Validate all provided locales
      for (const localeKey of Object.keys(fields)) {
        if (!localeSettings.locales.includes(localeKey)) {
          throw ApiError.badRequest(`Invalid locale: ${localeKey}`);
        }
      }

      // Create/update version for each provided locale
      for (const [localeKey, localeFields] of Object.entries(fields)) {
        // Get existing version for this locale
        const existingVersion = await prisma.collectionItemVersion.findFirst({
          where: { collectionItemId: item.id, locale: localeKey },
          orderBy: { versionNumber: 'desc' },
        });

        let newFields: Record<string, unknown>;
        const existingFields = (existingVersion?.fields as Record<string, unknown>) ?? {};

        if (mode === 'PUT') {
          newFields = localeFields as Record<string, unknown>;
        } else {
          newFields = { ...existingFields, ...(localeFields as Record<string, unknown>) };
        }

        // Detect changes
        const { changedFields, changeSummary } = versionsService.detectChanges(
          existingFields,
          newFields
        );

        // Nothing changed and the version is already in this state: no new version (autosave, repeated Save)
        if (sameAsLatest(existingVersion, changedFields, seo, versionStatus, effectiveStatus === 'draft')) continue;

        // Get next version number
        const nextVersionNumber = await versionsService.getNextVersionNumber(
          'collection_item',
          item.id,
          localeKey
        );

        // Mark previous published version as superseded if publishing
        if (versionStatus === 'PUBLISHED' && existingVersion?.status === 'PUBLISHED') {
          await prisma.collectionItemVersion.update({
            where: { id: existingVersion.id },
            data: { status: 'SUPERSEDED' },
          });
        }

        // Create new version
        await prisma.collectionItemVersion.create({
          data: {
            collectionItemId: item.id,
            locale: localeKey,
            versionNumber: nextVersionNumber,
            status: versionStatus,
            fields: newFields as Prisma.InputJsonValue,
            ...seoData(existingVersion?.seo, seo),
            changeSummary,
            changedFields,
            isDraft: effectiveStatus === 'draft',
          },
        });
      }
    } else {
      // Single locale update
      const targetLocale = locale ?? localeSettings.default_locale;

      // Get existing version for this locale
      const existingVersion = await prisma.collectionItemVersion.findFirst({
        where: { collectionItemId: item.id, locale: targetLocale },
        orderBy: { versionNumber: 'desc' },
      });

      let newFields: Record<string, unknown>;
      const existingFields = (existingVersion?.fields as Record<string, unknown>) ?? {};

      if (mode === 'PUT') {
        newFields = fields ?? {};
      } else {
        newFields = fields ? { ...existingFields, ...fields } : existingFields;
      }

      // Detect changes
      const { changedFields, changeSummary } = versionsService.detectChanges(
        existingFields,
        newFields
      );

      // Nothing changed and the version is already in this state: no new version (autosave, repeated Save)
      if (sameAsLatest(existingVersion, changedFields, seo, versionStatus, effectiveStatus === 'draft')) return;

      // Get next version number
      const nextVersionNumber = await versionsService.getNextVersionNumber(
        'collection_item',
        item.id,
        targetLocale
      );

      // Mark previous published version as superseded if publishing
      if (versionStatus === 'PUBLISHED' && existingVersion?.status === 'PUBLISHED') {
        await prisma.collectionItemVersion.update({
          where: { id: existingVersion.id },
          data: { status: 'SUPERSEDED' },
        });
      }

      // Create new version
      await prisma.collectionItemVersion.create({
        data: {
          collectionItemId: item.id,
          locale: targetLocale,
          versionNumber: nextVersionNumber,
          status: versionStatus,
          fields: newFields as Prisma.InputJsonValue,
          ...seoData(existingVersion?.seo, seo),
          changeSummary,
          changedFields,
          isDraft: effectiveStatus === 'draft',
        },
      });
    }
  }

  /**
   * Soft delete a collection item
   */
  async delete(
    organizationId: string,
    collectionKey: string,
    itemId: number
  ): Promise<void> {
    // Find collection
    const collection = await prisma.collection.findFirst({
      where: {
        key: collectionKey,
        organizationId,
      },
    });

    if (!collection) {
      throw ApiError.notFound('Collection', collectionKey);
    }

    // Find item
    const item = await prisma.collectionItem.findFirst({
      where: excludeDeleted({
        numericId: itemId,
        collectionId: collection.id,
        organizationId,
      }),
    });

    if (!item) {
      throw ApiError.notFound('CollectionItem', String(itemId));
    }

    // Soft delete
    await prisma.collectionItem.update({
      where: { id: item.id },
      data: { deletedAt: getSoftDeleteTimestamp() },
    });
  }

  /**
   * Transform a collection item to API response format
   */
  private transformItemToResponse(item: CollectionItemWithVersions): CollectionItemResponse {
    const version = item.versions[0];
    const fields = (version?.fields as Record<string, unknown>) ?? {};

    return {
      meta: {
        id: item.numericId,
      },
      ...fields,
    };
  }
}
