import { docPlaces, type DocPlace } from '../docs/doc-places.js';
import { accessColumns, accessOf, accessOnly, restrictTo, visibleSql } from '../visitor-access/access.js';
import { assertFits } from '../content-model/enforce.js';
import { fieldsHoldText, hasRestrictedTargets, hideRestrictedReferences, hideRestrictedReferencesIn } from '../content/hide-references.js';
import { afterContent, beforeContentAction, beforeContentWrite, existingContent, statusActions } from '../content/hooks.js';
import { ReferenceExpander } from '../content/expand-references.js';
import { prisma } from '../../shared/database/client.js';
import { Prisma, VersionStatus, ContentStatus } from '@prisma/client';
import { ApiError } from '../../shared/errors/api-error.js';
import { excludeDeleted, getSoftDeleteTimestamp } from '../../shared/database/index.js';
import { conflictOnDuplicateSlug, releaseDeletedSlug } from '../../shared/database/slug-release.js';
import { localizationService } from '../localization/localization.service.js';
import { isLocalizedFields } from '../localization/localization.types.js';
import { versionsService } from '../versions/versions.service.js';
import type {
  PageWithVersions,
  ListPagesOptions,
  GetPageOptions,
  SearchPagesOptions,
  CreatePageInput,
  UpdatePageInput,
  PaginatedResult,
  PageResponse,
} from './pages.types.js'
import { parseSortOrder } from './pages.types.js';
import { loadSeoContext, typeSeoFromSchema, type SeoContext } from '../seo/site.service.js';
import { withMedia } from '../seo/seo-media.js';
import { withCards } from '../share-cards/lookup.js';
import { localesById, pageSubject, resolveSubject, type SeoSubject } from '../seo/seo-items.js';
import { entryMarkdown } from '../seo/seo.service.js';
import { parseSeoInput, redirectSlugChange, seoData } from '../seo/seo-write.js';
import { sameAsLatest } from '../versions/same-as-latest.js';
import { assertFresh, guarded, savedByNow, versionView } from '../versions/stale.js';
import { cancelSchedulesOf } from '../scheduling/cancel.js';

/** API status ('draft' | 'published') to the database enum. */
function toDbStatus(status: 'draft' | 'published'): ContentStatus {
  return status === 'published' ? ContentStatus.PUBLISHED : ContentStatus.DRAFT;
}

/** Database enum to API status; scheduled content reads as a draft until published. */
function toApiStatus(status: string): 'draft' | 'published' {
  return String(status).toUpperCase() === ContentStatus.PUBLISHED ? 'published' : 'draft';
}

/** Spec 075: where a doc page is. The slug it has as a page is made from these by the docs service. */
export interface DocPlacement {
  docVersionId: string;
  docSlug: string;
  docParentId: string | null;
  docOrder: number;
}

export class PagesService {
  /** The SEO inputs behind each response that carries seo, for Markdown output. */
  private seoSubjects = new WeakMap<PageResponse, SeoSubject>();

  /** A page (fetched with seo) as clean Markdown (spec 039). */
  markdown(page: PageResponse): string {
    const subject = this.seoSubjects.get(page);
    if (!subject || !page.seo) throw ApiError.internal('Page was not loaded with seo');
    return entryMarkdown({ subject, resolved: page.seo });
  }

  /**
   * List pages by type with pagination
   */
  async list(
    organizationId: string,
    pageType: string,
    options: ListPagesOptions
  ): Promise<PaginatedResult<PageResponse>> {
    const { page, pageSize, locale, preview, fieldFilters, order } = options;
    const skip = (page - 1) * pageSize;

    // Get organization locale settings for fallback
    const localeSettings = await localizationService.getLocaleSettings(organizationId);
    const defaultLocale = localeSettings.default_locale;

    // Build where clause
    const where: Prisma.PageWhereInput = excludeDeleted({
      organizationId,
    });

    // Handle page type filter
    if (pageType === '*') {
      // Single pages have no pageType
      where.pageTypeId = null;
    } else {
      // Find page type by slug
      const pageTypeRecord = await prisma.pageType.findFirst({
        where: {
          slug: pageType,
          organizationId,
        },
      });

      if (!pageTypeRecord) {
        // Return empty result if page type doesn't exist
        return {
          meta: { count: 0, previous_page: null, next_page: null },
          data: [],
        };
      }

      where.pageTypeId = pageTypeRecord.id;
    }

    // Spec 075: doc pages are read through the docs routes, which know their paths; they are in no page list
    where.docVersionId = null;

    // Filter by status (only published unless preview)
    if (!preview) {
      where.status = ContentStatus.PUBLISHED;
    }
    // Spec 073: and only what this reader may see (in the query, so that counts and pages agree)
    restrictTo(where, !!preview);

    const versionLocaleFilter: Prisma.PageVersionWhereInput = {
      locale: { in: locale !== defaultLocale ? [locale, defaultLocale] : [locale] },
      ...(!preview && { isDraft: false }),
    };

    const hasFieldFilters = !!(fieldFilters && Object.keys(fieldFilters).length > 0);
    if (hasFieldFilters) {
      where.versions = {
        some: {
          ...versionLocaleFilter,
          AND: Object.entries(fieldFilters).map(([field, value]) => ({
            fields: { path: [field], equals: value },
          })),
        },
      };
    }

    const fieldOrder = order && order.includes('fields.') ? parseSortOrder(order) : null;
    const fieldName = fieldOrder ? fieldOrder.field.replace(/^fields\./, '') : null;

    let orderBy: Prisma.PageOrderByWithRelationInput = { publishedAt: 'desc' };
    if (order && !fieldOrder) {
      const { field, direction } = parseSortOrder(order);
      if (field === 'published') orderBy = { publishedAt: direction };
      else if (field === 'updated') orderBy = { updatedAt: direction };
      else if (field === 'created') orderBy = { createdAt: direction };
    }

    // Field filters (post-locale) and fields.* sorts are applied in memory on the matching set so
    // pagination and meta.count stay correct. Cap protects a huge tenant from a full table load.
    const LIST_INMEMORY_CAP = 10_000;
    const paginateInMemory = hasFieldFilters || !!fieldOrder;

    const listArgs = {
      where,
      include: {
        pageType: true as const,
        versions: {
          where: versionLocaleFilter,
          orderBy: { createdAt: 'desc' as const },
        },
      },
      orderBy,
      ...(paginateInMemory ? { take: LIST_INMEMORY_CAP as number } : { skip, take: pageSize }),
    };
    const [pages, dbCount] = await Promise.all([
      prisma.page.findMany(listArgs),
      prisma.page.count({ where }),
    ]);

    const seoCtx = options.seo
      ? await withCards(await withMedia(await loadSeoContext(organizationId), organizationId, pages.map((p) => p.versions)), organizationId, 'page', pages.map((p) => p.id), preview)
      : null;
    const seoLocales = seoCtx ? await localesById(seoCtx, 'page', pages.map((p) => p.id), preview) : null;

    let data = pages
      .map((pageRecord) => {
        const requestedVersion = pageRecord.versions.find(v => v.locale === locale);
        const fallbackVersion = pageRecord.versions.find(v => v.locale === defaultLocale);
        const version = requestedVersion ?? fallbackVersion;
        if (!version) return null;

        const response = this.transformPageToResponse({
          ...pageRecord,
          versions: [version],
        });

        response.locale = version.locale;
        if (!requestedVersion && fallbackVersion) {
          response.locale_fallback = true;
          response.requested_locale = locale;
        }

        if (seoCtx) this.attachSeo(response, seoCtx, pageRecord, version, seoLocales!.get(pageRecord.id) ?? [version.locale]);
        // An editor's list says which live pages have a draft waiting (as the single read does)
        if (preview) response.has_unpublished_changes = pageRecord.status === ContentStatus.PUBLISHED && version.isDraft === true;

        return response;
      })
      .filter((p): p is PageResponse => p !== null);

    // Spec 073: references to restricted items this reader may not see are taken out (a list returns references
    // as they are stored, and a stored page reference contains its slug). Before any filter or sort that runs
    // here, so that neither works on a value the reader is not shown.
    const schemas = new Map(pages.map((p) => [p.slug, p.pageType?.schema ?? null]));
    const clean = async () => {
      const cleaned = await hideRestrictedReferences(organizationId, data.map((d) => ({ fields: d.fields, schema: schemas.get(d.slug) ?? null })), !!preview);
      data.forEach((d, i) => { d.fields = cleaned[i]!; });
    };
    if (paginateInMemory) await clean();

    if (hasFieldFilters) {
      data = data.filter((pageRecord) =>
        Object.entries(fieldFilters).every(([field, value]) => pageRecord.fields[field] === value)
      );
    }

    if (fieldOrder && fieldName) {
      data.sort((a, b) => {
        const cmp = String(a.fields[fieldName] ?? '').localeCompare(String(b.fields[fieldName] ?? ''));
        return fieldOrder.direction === 'desc' ? -cmp : cmp;
      });
    }

    const exactCount = paginateInMemory ? data.length : dbCount;
    if (paginateInMemory) data = data.slice(skip, skip + pageSize);

    if (!paginateInMemory) await clean();

    return {
      meta: {
        count: exactCount,
        previous_page: page > 1 ? page - 1 : null,
        next_page: skip + data.length < exactCount ? page + 1 : null,
      },
      data,
    };
  }

  /**
   * Get a single page by slug
   */
  async get(
    organizationId: string,
    pageType: string,
    slug: string,
    options: GetPageOptions
  ): Promise<PageResponse | null> {
    const { locale, preview, levels } = options;

    // Get organization locale settings for fallback
    const localeSettings = await localizationService.getLocaleSettings(organizationId);
    const defaultLocale = localeSettings.default_locale;

    // Build where clause
    const where: Prisma.PageWhereInput = excludeDeleted({
      organizationId,
      slug,
    });

    // Handle page type filter
    if (pageType === '*') {
      where.pageTypeId = null;
    } else {
      const pageTypeRecord = await prisma.pageType.findFirst({
        where: {
          slug: pageType,
          organizationId,
        },
      });

      if (!pageTypeRecord) {
        return null;
      }

      where.pageTypeId = pageTypeRecord.id;
    }

    // Filter by status unless preview
    if (!preview) {
      where.status = ContentStatus.PUBLISHED;
      // Spec 075: a doc page has no address as a page. (An editor's read, preview, finds it: the page editor
      // opens it by its generated slug.)
      where.docVersionId = null;
    }
    // Spec 073: a restricted page this reader may not see is not found, like one that is not published
    restrictTo(where, !!preview);

    // First, try to find page with requested locale
    let page = await prisma.page.findFirst({
      where,
      include: {
        pageType: true,
        versions: {
          where: {
            locale,
            ...(!preview && { isDraft: false }),
          },
          orderBy: { versionNumber: 'desc' },
          take: 1,
        },
      },
    });

    let usedFallback = false;
    let actualLocale = locale;

    // If no version found for requested locale, try default locale
    if (page && page.versions.length === 0 && locale !== defaultLocale) {
      page = await prisma.page.findFirst({
        where,
        include: {
          pageType: true,
          versions: {
            where: {
              locale: defaultLocale,
              ...(!preview && { isDraft: false }),
            },
            orderBy: { versionNumber: 'desc' },
            take: 1,
          },
        },
      });
      if (page && page.versions.length > 0) {
        usedFallback = true;
        actualLocale = defaultLocale;
      }
    }

    if (!page || page.versions.length === 0) {
      return null;
    }

    const response = this.transformPageToResponse(page);

    // Add locale information
    response.locale = actualLocale;
    if (usedFallback) {
      response.locale_fallback = true;
      response.requested_locale = locale;
    }

    // The editor (preview) is told when what it shows is a draft over a live page
    if (preview) {
      response.has_unpublished_changes = page.status === ContentStatus.PUBLISHED && page.versions[0]?.isDraft === true;
      // Spec 076: what a save names as its base
      Object.assign(response, versionView(page.versions[0]));
    }
    // Spec 075: a doc page says where it is, and its SEO block is for its address in the docs
    const place = page.docVersionId ? (await docPlaces(organizationId, page.docVersionId)).get(page.id) : undefined;
    if (place) response.doc = { workspace: place.workspace, version: place.version, slug: page.docSlug ?? '', path: place.path };

    if (options.seo) {
      const seoCtx = { ...(await withCards(await withMedia(await loadSeoContext(organizationId), organizationId, page.versions), organizationId, 'page', [page.id], preview)), pageNumber: options.pageNumber ?? null };
      const locales = await localesById(seoCtx, 'page', [page.id], preview);
      this.attachSeo(response, seoCtx, page, page.versions[0]!, locales.get(page.id) ?? [actualLocale], place);
    }

    // Spec 073: references to restricted items this reader may not see are taken out, expanded or not
    response.fields = await hideRestrictedReferencesIn(organizationId, response.fields, page.pageType?.schema ?? null, !!preview);

    // Resolve references if levels > 1
    if (levels > 1) {
      // Schema-aware: follows sections, components and repeaters; expands page and collection references
      response.fields = await new ReferenceExpander({ organizationId, locale: actualLocale, defaultLocale, preview })
        .expand(response.fields, page.pageType?.schema ?? null, levels);
    }

    return response;
  }

  /**
   * Search pages by query
   */
  async search(
    organizationId: string,
    query: string,
    options: SearchPagesOptions
  ): Promise<PaginatedResult<PageResponse>> {
    const { page, pageSize, locale, pageType, preview } = options;
    const skip = (page - 1) * pageSize;

    // Cap and escape LIKE wildcards so a caller cannot force a pathological sequential scan pattern
    const capped = query.slice(0, 200);
    const like = `%${capped.replace(/\\/g, '\\\\').replace(/%/g, '\\%').replace(/_/g, '\\_')}%`;

    // Every value is a bound parameter; only fixed SQL fragments are composed
    const statusFilter = preview ? Prisma.empty : Prisma.sql`AND p."status" = 'PUBLISHED'`;
    const versionFilter = preview ? Prisma.empty : Prisma.sql`AND pv."isDraft" = false`;
    const accessFilter = visibleSql('p', !!preview);
    // Spec 073: a public page's stored fields can hold the address of a restricted page (a reference). The
    // reader is not shown it, so it must not be what they found the page by: where the environment has
    // restricted content, matches are checked again on the fields as the reader gets them, and paged afterwards.
    const guarded = !preview && (await hasRestrictedTargets(organizationId));
    const GUARDED_CAP = 1000;
    const pageTypeFilter =
      pageType === '*'
        ? Prisma.sql`AND p."pageTypeId" IS NULL`
        : pageType
          ? Prisma.sql`AND pt."slug" = ${pageType}`
          : Prisma.empty;

    const results = await prisma.$queryRaw<Array<{
      id: string;
      slug: string;
      page_type_slug: string | null;
      page_type_schema: unknown;
      status: string;
      published_at: Date | null;
      updated_at: Date;
      fields: Record<string, unknown>;
      title: string;
      access_mode: 'PUBLIC' | 'RESTRICTED';
      access_tags: string[] | null;
    }>>`
      SELECT * FROM (
        SELECT DISTINCT ON (p."id")
          p."id",
          p."slug",
          pt."slug" AS page_type_slug,
          pt."schema" AS page_type_schema,
          p."status",
          p."publishedAt" AS published_at,
          p."updatedAt" AS updated_at,
          pv."fields",
          pv."title",
          p."accessMode" AS access_mode,
          p."accessTags" AS access_tags
        FROM "Page" p
        LEFT JOIN "PageType" pt ON p."pageTypeId" = pt."id"
        JOIN "PageVersion" pv ON pv."pageId" = p."id"
        WHERE p."organizationId" = ${organizationId}
          AND p."deletedAt" IS NULL
          AND p."docVersionId" IS NULL
          AND pv."locale" = ${locale}
          ${versionFilter}
          ${statusFilter}
          ${accessFilter}
          ${pageTypeFilter}
          AND pv."fields"::text ILIKE ${like} ESCAPE '\'
        ORDER BY p."id", pv."createdAt" DESC
      ) latest
      ORDER BY latest.updated_at DESC
      LIMIT ${guarded ? GUARDED_CAP : pageSize + 1}
      OFFSET ${guarded ? 0 : skip}
    `;

    let hasNextPage = false;
    if (guarded) {
      const shown = await hideRestrictedReferences(organizationId, results.map((row) => ({ fields: row.fields ?? {}, schema: row.page_type_schema })), false);
      const kept = results.filter((_row, i) => fieldsHoldText(shown[i]!, capped));
      hasNextPage = kept.length > skip + pageSize;
      results.splice(0, results.length, ...kept.slice(skip, skip + pageSize));
    } else {
      hasNextPage = results.length > pageSize;
      if (hasNextPage) results.pop();
    }

    const data = results.map((row) => ({
      slug: row.slug,
      title: row.title,
      page_type: row.page_type_slug,
      status: toApiStatus(row.status),
      published: row.published_at?.toISOString() ?? null,
      updated: row.updated_at.toISOString(),
      access: accessOf({ accessMode: row.access_mode, accessTags: row.access_tags }),
      fields: row.fields,
    }));
    const cleaned = await hideRestrictedReferences(organizationId, results.map((row) => ({ fields: row.fields ?? {}, schema: row.page_type_schema })), !!preview);
    data.forEach((d, i) => { d.fields = cleaned[i]!; });

    return {
      meta: {
        count: data.length + (hasNextPage ? 1 : 0) + skip,
        previous_page: page > 1 ? page - 1 : null,
        next_page: hasNextPage ? page + 1 : null,
      },
      data,
    };
  }

  /**
   * Create a new page
   */
  private async createNow(organizationId: string, input: CreatePageInput, place?: DocPlacement, copyOf?: Record<string, unknown>): Promise<void> {
    const { page_type, slug, status, fields, locale = 'en' } = input;
    const seo = parseSeoInput(input.seo);

    // Get organization locale settings
    const localeSettings = await localizationService.getLocaleSettings(organizationId);

    let pageTypeId: string | null = null;
    let typeSchema: unknown = null;

    // Validate page type if specified
    if (page_type) {
      const pageTypeRecord = await prisma.pageType.findFirst({
        where: {
          slug: page_type,
          organizationId,
        },
      });

      if (!pageTypeRecord) {
        throw ApiError.notFound('PageType', page_type);
      }

      pageTypeId = pageTypeRecord.id;
      typeSchema = pageTypeRecord.schema;
    }

    // Check for duplicate slug: slugs are unique per organization, whatever the page type
    const existingPage = await prisma.page.findFirst({
      where: excludeDeleted({
        organizationId,
        slug,
      }),
    });

    if (existingPage) {
      throw ApiError.alreadyExists('Page', 'slug', slug);
    }
    // Spec 079: before anything is written
    const written = isLocalizedFields(fields) ? Object.entries(fields).map(([l, f]) => ({ locale: l, fields: f, stored: copyOf })) : [{ locale: locale ?? localeSettings.default_locale, fields, stored: copyOf }];
    await assertFits(organizationId, 'page', typeSchema, written, status === 'published');
    // A deleted page gives its slug up to the new one
    await releaseDeletedSlug('page', organizationId, slug);

    // Determine version status based on page status
    const versionStatus: VersionStatus = status === 'published' ? 'PUBLISHED' : 'DRAFT';

    // Check if fields are localized (nested by locale)
    if (isLocalizedFields(fields)) {
      // Validate all provided locales
      for (const localeKey of Object.keys(fields)) {
        if (!localeSettings.locales.includes(localeKey)) {
          throw ApiError.badRequest(`Invalid locale: ${localeKey}`);
        }
      }

      // Create page with versions for each locale
      await conflictOnDuplicateSlug('Page', slug, () => prisma.page.create({
        data: {
          slug,
          status: toDbStatus(status),
          organizationId,
          pageTypeId,
          ...place,
          ...accessColumns(input.access),
          publishedAt: status === 'published' ? new Date() : null,
          versions: {
            create: Object.entries(fields).map(([localeKey, localeFields]) => {
              const fieldsObj = localeFields;
              const title = (fieldsObj.title as string) ?? slug;
              return {
                locale: localeKey,
                versionNumber: 1,
                ...savedByNow(),
                status: versionStatus,
                title,
                fields: localeFields as Prisma.InputJsonValue,
                ...seoData(null, seo),
                changeSummary: 'Initial version',
                changedFields: Object.keys(fieldsObj),
                isDraft: status === 'draft',
              };
            }),
          },
        },
      }));
    } else {
      // Single locale - use provided locale or default
      const targetLocale = locale ?? localeSettings.default_locale;
      const title = (fields.title as string) ?? slug;

      // Create page with initial version
      await conflictOnDuplicateSlug('Page', slug, () => prisma.page.create({
        data: {
          slug,
          status: toDbStatus(status),
          organizationId,
          pageTypeId,
          ...place,
          ...accessColumns(input.access),
          publishedAt: status === 'published' ? new Date() : null,
          versions: {
            create: {
              locale: targetLocale,
              versionNumber: 1,
              ...savedByNow(),
              status: versionStatus,
              title,
              fields: fields as Prisma.InputJsonValue,
              ...seoData(null, seo),
              changeSummary: 'Initial version',
              changedFields: Object.keys(fields),
              isDraft: status === 'draft',
            },
          },
        },
      }));
    }
  }

  /**
   * Update an existing page
   */
  private async updateNow(
    organizationId: string,
    pageType: string,
    slug: string,
    input: UpdatePageInput,
    copyOf?: Record<string, unknown>
  ): Promise<void> {
    const { status, fields, locale = 'en' } = input;
    const seo = parseSeoInput(input.seo);

    // Get organization locale settings
    const localeSettings = await localizationService.getLocaleSettings(organizationId);

    // Build where clause
    const where: Prisma.PageWhereInput = excludeDeleted({
      organizationId,
      slug,
    });

    let typeSchema: unknown = null;
    if (pageType === '*') {
      where.pageTypeId = null;
    } else {
      const pageTypeRecord = await prisma.pageType.findFirst({
        where: {
          slug: pageType,
          organizationId,
        },
      });

      if (!pageTypeRecord) {
        throw ApiError.notFound('PageType', pageType);
      }

      where.pageTypeId = pageTypeRecord.id;
      typeSchema = pageTypeRecord.schema;
    }

    // Get existing page
    const page = await prisma.page.findFirst({
      where,
    });

    if (!page) {
      throw ApiError.notFound('Page', slug);
    }

    // Spec 073: access saved on its own is the item's, not a version's. It touches the row and nothing else:
    // no new version, no publish of a draft that is waiting, in whatever language the body's default names.
    if (accessOnly(input as Record<string, unknown>)) {
      await prisma.page.update({ where: { id: page.id }, data: { updatedAt: new Date(), ...accessColumns(input.access) } });
      return;
    }

    // Update page status if provided. A draft save on a live page (fields/seo with status draft)
    // writes a draft version only and leaves the published page live until Publish.
    const draftOverLive =
      status === 'draft' &&
      page.status === ContentStatus.PUBLISHED &&
      (fields !== undefined || seo !== undefined);

    const updateData: Prisma.PageUpdateInput = {
      updatedAt: new Date(),
    };

    if (status && !draftOverLive) {
      updateData.status = toDbStatus(status);
      if (status === 'published' && !page.publishedAt) {
        updateData.publishedAt = new Date();
      }
    }

    // Spec 073: in force from this save, for every locale
    Object.assign(updateData, accessColumns(input.access));
    const restricted = (updateData.accessMode ?? page.accessMode) === 'RESTRICTED';

    const newSlug = input.slug && input.slug !== page.slug ? input.slug : null;
    // Spec 075: a doc page's slug as a page is made from its version and its name there
    if (newSlug && page.docVersionId) {
      throw ApiError.validationError({ slug: ['This is a documentation page. Rename it in its documentation workspace (PATCH /v2/admin/docs/{workspace}/versions/{label}/pages/{slug}/).'] });
    }
    if (newSlug) {
      const taken = await prisma.page.findFirst({ where: excludeDeleted({ organizationId, slug: newSlug }) });
      if (taken) throw ApiError.alreadyExists('Page', 'slug', newSlug);
      await releaseDeletedSlug('page', organizationId, newSlug);
      updateData.slug = newSlug;
    }

    // Spec 076: the row (status, address, access) is changed after the versions are written, never before: a
    // save that is refused as stale, or that loses the race for its version number, has changed nothing
    const applyRow = async (): Promise<void> => {
      await conflictOnDuplicateSlug('Page', newSlug ?? page.slug, () =>
        prisma.page.update({
          where: { id: page.id },
          data: updateData,
        })
      );

      // A published page that moves keeps its old URLs working (spec 039). Not a restricted one: redirects are
      // listed to every reader, and would name it
      if (newSlug && toApiStatus(page.status) === 'published' && !restricted) {
        const versionLocales = await prisma.pageVersion.findMany({
          where: { pageId: page.id },
          select: { locale: true },
          distinct: ['locale'],
        });
        await redirectSlugChange(
          organizationId,
          'page',
          typeSeoFromSchema(typeSchema),
          page.slug,
          newSlug,
          versionLocales.map((v) => v.locale)
        );
      }
    };

    // Determine version status based on page status
    const newStatus = draftOverLive ? 'draft' : (status ?? toApiStatus(page.status));
    const versionStatus: VersionStatus = newStatus === 'published' ? 'PUBLISHED' : 'DRAFT';
    const comesLive = versionStatus === 'PUBLISHED' && page.status !== 'PUBLISHED';

    // Check if fields are localized (nested by locale)
    if (fields && isLocalizedFields(fields)) {
      // Validate all provided locales
      for (const localeKey of Object.keys(fields)) {
        if (!localeSettings.locales.includes(localeKey)) {
          throw ApiError.badRequest(`Invalid locale: ${localeKey}`);
        }
      }

      // Spec 076: every locale is checked before any is written, so a stale one stops the whole save
      if (input.base_version !== undefined) {
        for (const localeKey of Object.keys(fields)) {
          const newest = await prisma.pageVersion.findFirst({ where: { pageId: page.id, locale: localeKey }, orderBy: { versionNumber: 'desc' }, select: { versionNumber: true } });
          await assertFresh('page', page.id, localeKey, input.base_version, newest);
        }
      }

      // Spec 079: likewise for what does not fit the page's type
      const written = [];
      for (const [localeKey, localeFields] of typeSchema ? Object.entries(fields) : []) {
        const latest = await prisma.pageVersion.findFirst({ where: { pageId: page.id, locale: localeKey }, orderBy: { versionNumber: 'desc' } });
        const stored = (latest?.fields as Record<string, unknown>) ?? {};
        const merged = { ...stored, ...localeFields };
        if (comesLive || !sameAsLatest(latest, versionsService.detectChanges(stored, merged).changedFields, seo, versionStatus, newStatus === 'draft')) written.push({ locale: localeKey, fields: merged, stored: copyOf ?? stored });
      }
      await assertFits(organizationId, 'page', typeSchema, written, versionStatus === 'PUBLISHED');

      // Create/update version for each provided locale
      for (const [localeKey, localeFields] of Object.entries(fields)) {
        // Get existing version for this locale
        const existingVersion = await prisma.pageVersion.findFirst({
          where: { pageId: page.id, locale: localeKey },
          orderBy: { versionNumber: 'desc' },
        });

        const existingFields = (existingVersion?.fields as Record<string, unknown>) ?? {};
        const newLocaleFields = localeFields;
        const mergedFields = { ...existingFields, ...newLocaleFields };

        // Detect changes
        const { changedFields, changeSummary } = versionsService.detectChanges(
          existingFields,
          mergedFields
        );

        // Nothing changed and the version is already in this state: no new version (autosave, repeated Save)
        if (sameAsLatest(existingVersion, changedFields, seo, versionStatus, newStatus === 'draft')) continue;

        // Get next version number
        const nextVersionNumber = (existingVersion?.versionNumber ?? 0) + 1;

        const title = (mergedFields.title as string) ?? existingVersion?.title ?? page.slug;

        // Create new version
        await prisma.pageVersion.create({
          data: {
            pageId: page.id,
            locale: localeKey,
            versionNumber: nextVersionNumber,
            status: versionStatus,
            title,
            fields: mergedFields as Prisma.InputJsonValue,
            ...seoData(existingVersion?.seo, seo),
            changeSummary,
            changedFields,
            isDraft: newStatus === 'draft',
            ...savedByNow(),
          },
        });

        // The version that was live until now is superseded (after the new one is in: a save that loses the
        // race for its version number must leave nothing behind)
        if (versionStatus === 'PUBLISHED' && existingVersion?.status === 'PUBLISHED') {
          await prisma.pageVersion.update({
            where: { id: existingVersion.id },
            data: { status: 'SUPERSEDED' },
          });
        }
      }
    } else {
      // Single locale update
      const targetLocale = locale ?? localeSettings.default_locale;

      // Get existing version for this locale
      const existingVersion = await prisma.pageVersion.findFirst({
        where: { pageId: page.id, locale: targetLocale },
        orderBy: { versionNumber: 'desc' },
      });
      // Spec 076: a save from an older version than the newest is refused
      await assertFresh('page', page.id, targetLocale, input.base_version, existingVersion);

      const existingFields = (existingVersion?.fields as Record<string, unknown>) ?? {};
      const mergedFields = fields ? { ...existingFields, ...fields } : existingFields;

      // Detect changes
      const { changedFields, changeSummary } = versionsService.detectChanges(
        existingFields,
        mergedFields
      );

      // Nothing changed and the version is already in this state: no new version (autosave, repeated Save)
      const unchanged = sameAsLatest(existingVersion, changedFields, seo, versionStatus, newStatus === 'draft');
      // Spec 079: also when an unpublished item goes live again with the text it had
      if (!unchanged || comesLive) await assertFits(organizationId, 'page', typeSchema, [{ locale: targetLocale, fields: mergedFields, stored: copyOf ?? existingFields }], versionStatus === 'PUBLISHED');
      if (unchanged) return applyRow();

      // Get next version number
      const nextVersionNumber = (existingVersion?.versionNumber ?? 0) + 1;

      const title = (mergedFields.title as string) ?? existingVersion?.title ?? page.slug;

      // Create new version with merged fields
      await prisma.pageVersion.create({
        data: {
          pageId: page.id,
          locale: targetLocale,
          versionNumber: nextVersionNumber,
          status: versionStatus,
          title,
          fields: mergedFields as Prisma.InputJsonValue,
          ...seoData(existingVersion?.seo, seo),
          changeSummary,
          changedFields,
          isDraft: newStatus === 'draft',
          ...savedByNow(),
        },
      });

      // The version that was live until now is superseded (after the new one is in: a save that loses the
      // race for its version number must leave nothing behind)
      if (versionStatus === 'PUBLISHED' && existingVersion?.status === 'PUBLISHED') {
        await prisma.pageVersion.update({
          where: { id: existingVersion.id },
          data: { status: 'SUPERSEDED' },
        });
      }
    }
    await applyRow();
  }

  /**
   * Soft delete a page
   */
  private async deleteNow(
    organizationId: string,
    pageType: string,
    slug: string
  ): Promise<void> {
    // Build where clause
    const where: Prisma.PageWhereInput = excludeDeleted({
      organizationId,
      slug,
    });

    if (pageType === '*') {
      where.pageTypeId = null;
    } else {
      const pageTypeRecord = await prisma.pageType.findFirst({
        where: {
          slug: pageType,
          organizationId,
        },
      });

      if (!pageTypeRecord) {
        throw ApiError.notFound('PageType', pageType);
      }

      where.pageTypeId = pageTypeRecord.id;
    }

    const page = await prisma.page.findFirst({ where });

    if (!page) {
      throw ApiError.notFound('Page', slug);
    }

    // Soft delete
    await prisma.page.update({
      where: { id: page.id },
      data: { deletedAt: getSoftDeleteTimestamp() },
    });
    // Spec 083: an item in the trash is no longer scheduled
    await cancelSchedulesOf(organizationId, 'PAGE', page.id);
    // Spec 075: the doc pages under a deleted doc page move up to where it was (whichever route deleted it)
    if (page.docVersionId) {
      await prisma.page.updateMany({ where: { organizationId, docVersionId: page.docVersionId, docParentId: page.id }, data: { docParentId: page.docParentId } });
    }
  }

  /** Add the resolved seo block and raw seo values to a response (spec 039). */
  private attachSeo(
    response: PageResponse,
    ctx: SeoContext,
    page: Parameters<typeof pageSubject>[0],
    version: Parameters<typeof pageSubject>[1],
    locales: string[],
    place?: DocPlace
  ): void {
    const subject = pageSubject(page, version);
    if (place) {
      subject.type = { ...(subject.type ?? {}), url_pattern: place.urlPath };
      subject.item.noindex = place.noindex;
      subject.item.canonical_path = place.canonicalPath;
    }
    response.seo = resolveSubject(ctx, subject, version.locale ?? ctx.defaultLocale, locales);
    response.seo_fields = subject.seo;
    this.seoSubjects.set(response, subject);
  }

  /**
   * Transform a page database record to API response format
   */
  private transformPageToResponse(page: PageWithVersions): PageResponse {
    const version = page.versions[0];

    return {
      slug: page.slug,
      title: version?.title ?? page.slug,
      page_type: page.pageType?.slug ?? null,
      status: toApiStatus(page.status),
      published: page.publishedAt?.toISOString() ?? null,
      updated: page.updatedAt.toISOString(),
      access: accessOf(page),
      fields: (version?.fields as Record<string, unknown>) ?? {},
    };
  }

  // --- Spec 067: every write goes through the hooks (transforms may change the input, gates may refuse) ---------

  /**
   * `place` (spec 075) makes the page a doc page in the same write, so that it is never, even for a moment, an
   * ordinary page.
   */
  /** `copyOf`: the stored fields this is a copy of, which may hold what the type has lost since (spec 079) */
  async create(organizationId: string, input: CreatePageInput, place?: DocPlacement, copyOf?: Record<string, unknown>): Promise<void> {
    const target = { type: 'page' as const, slug: input.slug, page_type: input.page_type ?? null };
    const checked = await beforeContentWrite('page', 'create', organizationId, target, input);
    const also = statusActions('page', undefined, checked);
    for (const action of also) await beforeContentAction('page', action, organizationId, target, checked);
    await this.createNow(organizationId, checked, place, copyOf);
    afterContent('page', ['create', ...also], organizationId, target, checked);
  }

  async update(organizationId: string, pageType: string, slug: string, input: UpdatePageInput, copyOf?: Record<string, unknown>): Promise<void> {
    const existing = await existingContent(organizationId, 'page', { slug });
    // Nothing there: the write itself answers 404
    if (!existing) return guarded(() => this.updateNow(organizationId, pageType, slug, input, copyOf));
    const target = { type: 'page' as const, id: existing.id, slug, page_type: pageType === '*' ? null : pageType };
    const checked = await beforeContentWrite('page', 'update', organizationId, target, input);
    const also = statusActions('page', existing.status, checked);
    for (const action of also) await beforeContentAction('page', action, organizationId, target, checked);
    // (What the save started from is the caller's to say, not a hook's)
    await guarded(() => this.updateNow(organizationId, pageType, slug, { ...checked, base_version: input.base_version }, copyOf));
    afterContent('page', ['update', ...also], organizationId, target, checked);
  }

  async delete(organizationId: string, pageType: string, slug: string): Promise<void> {
    const existing = await existingContent(organizationId, 'page', { slug });
    if (!existing) return this.deleteNow(organizationId, pageType, slug);
    const target = { type: 'page' as const, id: existing.id, slug, page_type: pageType === '*' ? null : pageType };
    await beforeContentAction('page', 'delete', organizationId, target);
    await this.deleteNow(organizationId, pageType, slug);
    afterContent('page', ['delete'], organizationId, target);
  }
}
