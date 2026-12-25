import { cancelSchedulesOf } from '../scheduling/cancel.js';
import { accessColumns, accessOf, accessOnly, restrictTo } from '../visitor-access/access.js';
import { hideRestrictedReferences } from '../content/hide-references.js';
import { assertFits } from '../content-model/enforce.js';
import { afterContent, beforeContentAction, beforeContentWrite, existingContent, statusActions } from '../content/hooks.js';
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
import { withCards } from '../share-cards/lookup.js';
import { itemSubject, localesById, resolveSubject } from '../seo/seo-items.js';
import { parseSeoInput, seoData } from '../seo/seo-write.js';
import { sameAsLatest } from '../versions/same-as-latest.js';
import { assertFresh, guarded, savedByNow, versionView } from '../versions/stale.js';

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
    // Spec 073: and only what this reader may see (in the query, so that counts and pages agree)
    restrictTo(where, !!preview);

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
          AND: Object.entries(fieldFilters).map(([field, value]) => ({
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
      ...(paginateInMemory ? { take: LIST_INMEMORY_CAP as number } : { skip, take: pageSize }),
    };
    const [items, dbCount] = await Promise.all([
      prisma.collectionItem.findMany(listArgs),
      prisma.collectionItem.count({ where }),
    ]);

    const seoCtx = options.seo
      ? await withCards(await withMedia(await loadSeoContext(organizationId), organizationId, items.map((i) => i.versions)), organizationId, 'collection_item', items.map((i) => i.id), preview)
      : null;
    const seoLocales = seoCtx ? await localesById(seoCtx, 'collection_item', items.map((i) => i.id), preview) : null;

    const expander = (options.levels ?? 1) > 1
      ? new ReferenceExpander({ organizationId, locale, defaultLocale, preview })
      : null;

    type Row = { key: string; response: CollectionItemResponse; schema: unknown };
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
      });

      response.meta.locale = version.locale;
      // The editor (preview) needs the item's status, and whether what it shows is a draft over a live item
      if (preview) {
        response.meta.status = item.status === 'PUBLISHED' ? 'published' : 'draft';
        response.meta.has_unpublished_changes = item.status === 'PUBLISHED' && version.isDraft === true;
        // Spec 076: what a save names as its base
        Object.assign(response.meta, versionView(version));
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

      rows.push({ key: collKey, response, schema: item.collection.schema });
    }

    // Spec 073: references to restricted items this reader may not see are taken out, expanded or not (one
    // batch for the list), and only then are references expanded
    const split = rows.map((row) => {
      const { meta, ...fields } = row.response;
      return { meta, fields, schema: row.schema };
    });
    const cleaned = await hideRestrictedReferences(organizationId, split, !!preview);
    // Field filters run on the fields as the reader gets them, so that a guess at a hidden reference finds nothing
    const keep = rows.map((_row, i) => !hasFieldFilters || Object.entries(fieldFilters).every(([field, value]) => cleaned[i]![field] === value));
    for (const [i, row] of rows.entries()) {
      if (!keep[i]) continue;
      const fields = expander ? await expander.expand(cleaned[i]!, row.schema, options.levels ?? 1) : cleaned[i]!;
      Object.assign(row.response, fields, { meta: split[i]!.meta });
    }
    for (let i = rows.length - 1; i >= 0; i--) if (!keep[i]) rows.splice(i, 1);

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
  private async createNow(
    organizationId: string,
    input: CreateCollectionItemInput,
    copyOf?: Record<string, unknown>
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

    // Spec 079: before anything is written
    const written = isLocalizedFields(fields) ? Object.entries(fields).map(([l, f]) => ({ locale: l, fields: f, stored: copyOf })) : [{ locale: locale ?? localeSettings.default_locale, fields, stored: copyOf }];
    await assertFits(organizationId, 'collection_item', collection.schema, written, status === 'published');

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
          ...accessColumns(input.access),
          versions: {
            create: Object.entries(fields).map(([localeKey, localeFields]) => {
              const fieldsObj = localeFields;
              return {
                locale: localeKey,
                versionNumber: 1,
                ...savedByNow(),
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
          ...accessColumns(input.access),
          versions: {
            create: {
              locale: targetLocale,
              versionNumber: 1,
              ...savedByNow(),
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
  private async updateNow(
    organizationId: string,
    collectionKey: string,
    itemId: number,
    input: UpdateCollectionItemInput,
    mode: 'PUT' | 'PATCH',
    copyOf?: Record<string, unknown>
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

    // Spec 073: access saved on its own touches the row and nothing else (no version, no publish of a draft)
    if (accessOnly(input as Record<string, unknown>)) {
      await prisma.collectionItem.update({ where: { id: item.id }, data: { updatedAt: new Date(), ...accessColumns(input.access) } });
      return;
    }

    // A draft save on a live item writes a draft version only; Publish is what goes live
    const draftOverLive =
      status === 'draft' &&
      item.status === 'PUBLISHED' &&
      (fields !== undefined || seo !== undefined);

    // Update item status if provided
    const updateData: Prisma.CollectionItemUpdateInput = {
      updatedAt: new Date(),
      // Spec 073: in force from this save, for every locale
      ...accessColumns(input.access),
    };

    if (status && !draftOverLive) {
      updateData.status = status === 'published' ? 'PUBLISHED' : 'DRAFT';
    }

    // Spec 076: the row (status, address, access) is changed after the versions are written, never before: a
    // save that is refused as stale, or that loses the race for its version number, has changed nothing
    const applyRow = async (): Promise<void> => {
      await prisma.collectionItem.update({ where: { id: item.id }, data: updateData });
    };

    // Determine the effective status for isDraft
    const effectiveStatus = draftOverLive ? 'draft' : (status ?? (item.status === 'PUBLISHED' ? 'published' : 'draft'));
    const versionStatus: VersionStatus = effectiveStatus === 'published' ? 'PUBLISHED' : 'DRAFT';
    const comesLive = versionStatus === 'PUBLISHED' && item.status !== 'PUBLISHED';

    // Check if fields are localized (nested by locale)
    if (fields && isLocalizedFields(fields)) {
      // Validate all provided locales
      for (const localeKey of Object.keys(fields)) {
        if (!localeSettings.locales.includes(localeKey)) {
          throw ApiError.badRequest(`Invalid locale: ${localeKey}`);
        }
      }

      // Create/update version for each provided locale
      // Spec 076: every locale is checked before any is written
      if (input.base_version !== undefined) {
        for (const localeKey of Object.keys(fields)) {
          const newest = await prisma.collectionItemVersion.findFirst({ where: { collectionItemId: item.id, locale: localeKey }, orderBy: { versionNumber: 'desc' }, select: { versionNumber: true } });
          await assertFresh('collection_item', item.id, localeKey, input.base_version, newest);
        }
      }
      // Spec 079: likewise for what does not fit the collection
      const written = [];
      for (const [localeKey, localeFields] of Object.entries(fields)) {
        const latest = await prisma.collectionItemVersion.findFirst({ where: { collectionItemId: item.id, locale: localeKey }, orderBy: { versionNumber: 'desc' } });
        const stored = (latest?.fields as Record<string, unknown>) ?? {};
        const merged = mode === 'PUT' ? localeFields : { ...stored, ...localeFields };
        if (comesLive || !sameAsLatest(latest, versionsService.detectChanges(stored, merged).changedFields, seo, versionStatus, effectiveStatus === 'draft')) written.push({ locale: localeKey, fields: merged, stored: copyOf ?? stored });
      }
      await assertFits(organizationId, 'collection_item', collection.schema, written, versionStatus === 'PUBLISHED');
      for (const [localeKey, localeFields] of Object.entries(fields)) {
        // Get existing version for this locale
        const existingVersion = await prisma.collectionItemVersion.findFirst({
          where: { collectionItemId: item.id, locale: localeKey },
          orderBy: { versionNumber: 'desc' },
        });

        let newFields: Record<string, unknown>;
        const existingFields = (existingVersion?.fields as Record<string, unknown>) ?? {};

        if (mode === 'PUT') {
          newFields = localeFields;
        } else {
          newFields = { ...existingFields, ...(localeFields) };
        }

        // Detect changes
        const { changedFields, changeSummary } = versionsService.detectChanges(
          existingFields,
          newFields
        );

        // Nothing changed and the version is already in this state: no new version (autosave, repeated Save)
        if (sameAsLatest(existingVersion, changedFields, seo, versionStatus, effectiveStatus === 'draft')) continue;

        // Get next version number
        const nextVersionNumber = (existingVersion?.versionNumber ?? 0) + 1;

        // Create new version
        await prisma.collectionItemVersion.create({
          data: {
            collectionItemId: item.id,
            locale: localeKey,
            versionNumber: nextVersionNumber,
            ...savedByNow(),
            status: versionStatus,
            fields: newFields as Prisma.InputJsonValue,
            ...seoData(existingVersion?.seo, seo),
            changeSummary,
            changedFields,
            isDraft: effectiveStatus === 'draft',
          },
        });

        // The version that was live until now is superseded (after the new one is in: a save that loses the
        // race for its version number must leave nothing behind)
        if (versionStatus === 'PUBLISHED' && existingVersion?.status === 'PUBLISHED') {
          await prisma.collectionItemVersion.update({
            where: { id: existingVersion.id },
            data: { status: 'SUPERSEDED' },
          });
        }
      }
    } else {
      // Single locale update
      const targetLocale = locale ?? localeSettings.default_locale;

      // Get existing version for this locale
      const existingVersion = await prisma.collectionItemVersion.findFirst({
        where: { collectionItemId: item.id, locale: targetLocale },
        orderBy: { versionNumber: 'desc' },
      });
      // Spec 076: a save from an older version than the newest is refused
      await assertFresh('collection_item', item.id, targetLocale, input.base_version, existingVersion);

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
      const unchanged = sameAsLatest(existingVersion, changedFields, seo, versionStatus, effectiveStatus === 'draft');
      // Spec 079: also when an unpublished item goes live again with the text it had
      if (!unchanged || comesLive) await assertFits(organizationId, 'collection_item', collection.schema, [{ locale: targetLocale, fields: newFields, stored: copyOf ?? existingFields }], versionStatus === 'PUBLISHED');
      if (unchanged) return applyRow();

      // Get next version number
      const nextVersionNumber = (existingVersion?.versionNumber ?? 0) + 1;

      // Create new version
      await prisma.collectionItemVersion.create({
        data: {
          collectionItemId: item.id,
          locale: targetLocale,
          versionNumber: nextVersionNumber,
            ...savedByNow(),
          status: versionStatus,
          fields: newFields as Prisma.InputJsonValue,
          ...seoData(existingVersion?.seo, seo),
          changeSummary,
          changedFields,
          isDraft: effectiveStatus === 'draft',
        },
      });

      // The version that was live until now is superseded (after the new one is in: a save that loses the
      // race for its version number must leave nothing behind)
      if (versionStatus === 'PUBLISHED' && existingVersion?.status === 'PUBLISHED') {
        await prisma.collectionItemVersion.update({
          where: { id: existingVersion.id },
          data: { status: 'SUPERSEDED' },
        });
      }
    }
    await applyRow();
  }

  /**
   * Soft delete a collection item
   */
  private async deleteNow(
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
    // Spec 083: an item in the trash is no longer scheduled
    await cancelSchedulesOf(organizationId, 'COLLECTION_ITEM', item.id);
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
        access: accessOf(item),
      },
      ...fields,
    };
  }

  // --- Spec 067: every write goes through the hooks (transforms may change the input, gates may refuse) ---------

  /** `copyOf`: the stored fields this is a copy of, which may hold what the collection has lost since (spec 079) */
  async create(organizationId: string, input: CreateCollectionItemInput, copyOf?: Record<string, unknown>): Promise<void> {
    const target = { type: 'collection_item' as const, collection: input.key };
    const checked = await beforeContentWrite('collection_item', 'create', organizationId, target, input);
    const also = statusActions('collection_item', undefined, checked);
    for (const action of also) await beforeContentAction('collection_item', action, organizationId, target, checked);
    await this.createNow(organizationId, checked, copyOf);
    afterContent('collection_item', ['create', ...also], organizationId, target, checked);
  }

  async update(organizationId: string, collectionKey: string, itemId: number, input: UpdateCollectionItemInput, mode: 'PUT' | 'PATCH', copyOf?: Record<string, unknown>): Promise<void> {
    const existing = await existingContent(organizationId, 'collection_item', { collection: collectionKey, item: itemId });
    // Nothing there: the write itself answers 404
    if (!existing) return guarded(() => this.updateNow(organizationId, collectionKey, itemId, input, mode, copyOf));
    const target = { type: 'collection_item' as const, id: existing.id, collection: collectionKey, item: itemId };
    const checked = await beforeContentWrite('collection_item', 'update', organizationId, target, input);
    const also = statusActions('collection_item', existing.status, checked);
    for (const action of also) await beforeContentAction('collection_item', action, organizationId, target, checked);
    await guarded(() => this.updateNow(organizationId, collectionKey, itemId, { ...checked, base_version: input.base_version }, mode, copyOf));
    afterContent('collection_item', ['update', ...also], organizationId, target, checked);
  }

  async delete(organizationId: string, collectionKey: string, itemId: number): Promise<void> {
    const existing = await existingContent(organizationId, 'collection_item', { collection: collectionKey, item: itemId });
    if (!existing) return this.deleteNow(organizationId, collectionKey, itemId);
    const target = { type: 'collection_item' as const, id: existing.id, collection: collectionKey, item: itemId };
    await beforeContentAction('collection_item', 'delete', organizationId, target);
    await this.deleteNow(organizationId, collectionKey, itemId);
    afterContent('collection_item', ['delete'], organizationId, target);
  }
}
