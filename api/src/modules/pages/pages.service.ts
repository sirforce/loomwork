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
import { localesById, pageSubject, resolveSubject, type SeoSubject } from '../seo/seo-items.js';
import { entryMarkdown } from '../seo/seo.service.js';
import { parseSeoInput, redirectSlugChange, seoData } from '../seo/seo-write.js';
import { sameAsLatest } from '../versions/same-as-latest.js';

/** API status ('draft' | 'published') to the database enum. */
function toDbStatus(status: 'draft' | 'published'): ContentStatus {
  return status === 'published' ? ContentStatus.PUBLISHED : ContentStatus.DRAFT;
}

/** Database enum to API status; scheduled content reads as a draft until published. */
function toApiStatus(status: ContentStatus | string): 'draft' | 'published' {
  return String(status).toUpperCase() === ContentStatus.PUBLISHED ? 'published' : 'draft';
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

    // Filter by status (only published unless preview)
    if (!preview) {
      where.status = ContentStatus.PUBLISHED;
    }

    const versionLocaleFilter: Prisma.PageVersionWhereInput = {
      locale: { in: locale !== defaultLocale ? [locale, defaultLocale] : [locale] },
      ...(!preview && { isDraft: false }),
    };

    const hasFieldFilters = !!(fieldFilters && Object.keys(fieldFilters).length > 0);
    if (hasFieldFilters) {
      where.versions = {
        some: {
          ...versionLocaleFilter,
          AND: Object.entries(fieldFilters!).map(([field, value]) => ({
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
      ...(paginateInMemory ? { take: LIST_INMEMORY_CAP as number } : { skip, take: pageSize as number }),
    };
    const [pages, dbCount] = await Promise.all([
      prisma.page.findMany(listArgs),
      prisma.page.count({ where }),
    ]);

    const seoCtx = options.seo ? await withMedia(await loadSeoContext(organizationId), organizationId, pages.map((p) => p.versions)) : null;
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
        } as PageWithVersions);

        response.locale = version.locale;
        if (!requestedVersion && fallbackVersion) {
          response.locale_fallback = true;
          response.requested_locale = locale;
        }

        if (seoCtx) this.attachSeo(response, seoCtx, pageRecord, version, seoLocales!.get(pageRecord.id) ?? [version.locale]);

        return response;
      })
      .filter((p): p is PageResponse => p !== null);

    if (hasFieldFilters) {
      data = data.filter((pageRecord) =>
        Object.entries(fieldFilters!).every(([field, value]) => pageRecord.fields[field] === value)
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
    }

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
          orderBy: { createdAt: 'desc' },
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
            orderBy: { createdAt: 'desc' },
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

    const response = this.transformPageToResponse(page as PageWithVersions);

    // Add locale information
    response.locale = actualLocale;
    if (usedFallback) {
      response.locale_fallback = true;
      response.requested_locale = locale;
    }

    // The editor (preview) is told when what it shows is a draft over a live page
    if (preview) {
      response.has_unpublished_changes = page.status === ContentStatus.PUBLISHED && page.versions[0]?.isDraft === true;
    }

    if (options.seo) {
      const seoCtx = await withMedia(await loadSeoContext(organizationId), organizationId, page.versions);
      const locales = await localesById(seoCtx, 'page', [page.id], preview);
      this.attachSeo(response, seoCtx, page, page.versions[0]!, locales.get(page.id) ?? [actualLocale]);
    }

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
      status: string;
      published_at: Date | null;
      updated_at: Date;
      fields: Record<string, unknown>;
      title: string;
    }>>`
      SELECT * FROM (
        SELECT DISTINCT ON (p."id")
          p."id",
          p."slug",
          pt."slug" AS page_type_slug,
          p."status",
          p."publishedAt" AS published_at,
          p."updatedAt" AS updated_at,
          pv."fields",
          pv."title"
        FROM "Page" p
        LEFT JOIN "PageType" pt ON p."pageTypeId" = pt."id"
        JOIN "PageVersion" pv ON pv."pageId" = p."id"
        WHERE p."organizationId" = ${organizationId}
          AND p."deletedAt" IS NULL
          AND pv."locale" = ${locale}
          ${versionFilter}
          ${statusFilter}
          ${pageTypeFilter}
          AND pv."fields"::text ILIKE ${like} ESCAPE '\'
        ORDER BY p."id", pv."createdAt" DESC
      ) latest
      ORDER BY latest.updated_at DESC
      LIMIT ${pageSize + 1}
      OFFSET ${skip}
    `;

    const hasNextPage = results.length > pageSize;
    if (hasNextPage) {
      results.pop();
    }

    const data = results.map((row) => ({
      slug: row.slug,
      title: row.title,
      page_type: row.page_type_slug,
      status: toApiStatus(row.status),
      published: row.published_at?.toISOString() ?? null,
      updated: row.updated_at.toISOString(),
      fields: row.fields,
    }));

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
  async create(organizationId: string, input: CreatePageInput): Promise<void> {
    const { page_type, slug, status, fields, locale = 'en' } = input;
    const seo = parseSeoInput(input.seo);

    // Get organization locale settings
    const localeSettings = await localizationService.getLocaleSettings(organizationId);

    let pageTypeId: string | null = null;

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
          publishedAt: status === 'published' ? new Date() : null,
          versions: {
            create: Object.entries(fields).map(([localeKey, localeFields]) => {
              const fieldsObj = localeFields as Record<string, unknown>;
              const title = (fieldsObj.title as string) ?? slug;
              return {
                locale: localeKey,
                versionNumber: 1,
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
          publishedAt: status === 'published' ? new Date() : null,
          versions: {
            create: {
              locale: targetLocale,
              versionNumber: 1,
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
  async update(
    organizationId: string,
    pageType: string,
    slug: string,
    input: UpdatePageInput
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

    const newSlug = input.slug && input.slug !== page.slug ? input.slug : null;
    if (newSlug) {
      const taken = await prisma.page.findFirst({ where: excludeDeleted({ organizationId, slug: newSlug }) });
      if (taken) throw ApiError.alreadyExists('Page', 'slug', newSlug);
      await releaseDeletedSlug('page', organizationId, newSlug);
      updateData.slug = newSlug;
    }

    await conflictOnDuplicateSlug('Page', newSlug ?? page.slug, () =>
      prisma.page.update({
        where: { id: page.id },
        data: updateData,
      })
    );

    // A published page that moves keeps its old URLs working (spec 039)
    if (newSlug && toApiStatus(page.status) === 'published') {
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

    // Determine version status based on page status
    const newStatus = draftOverLive ? 'draft' : (status ?? toApiStatus(page.status));
    const versionStatus: VersionStatus = newStatus === 'published' ? 'PUBLISHED' : 'DRAFT';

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
        const existingVersion = await prisma.pageVersion.findFirst({
          where: { pageId: page.id, locale: localeKey },
          orderBy: { versionNumber: 'desc' },
        });

        const existingFields = (existingVersion?.fields as Record<string, unknown>) ?? {};
        const newLocaleFields = localeFields as Record<string, unknown>;
        const mergedFields = { ...existingFields, ...newLocaleFields };

        // Detect changes
        const { changedFields, changeSummary } = versionsService.detectChanges(
          existingFields,
          mergedFields
        );

        // Nothing changed and the version is already in this state: no new version (autosave, repeated Save)
        if (sameAsLatest(existingVersion, changedFields, seo, versionStatus, newStatus === 'draft')) continue;

        // Get next version number
        const nextVersionNumber = await versionsService.getNextVersionNumber(
          'page',
          page.id,
          localeKey
        );

        // Mark previous published version as superseded if publishing
        if (versionStatus === 'PUBLISHED' && existingVersion?.status === 'PUBLISHED') {
          await prisma.pageVersion.update({
            where: { id: existingVersion.id },
            data: { status: 'SUPERSEDED' },
          });
        }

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
          },
        });
      }
    } else {
      // Single locale update
      const targetLocale = locale ?? localeSettings.default_locale;

      // Get existing version for this locale
      const existingVersion = await prisma.pageVersion.findFirst({
        where: { pageId: page.id, locale: targetLocale },
        orderBy: { versionNumber: 'desc' },
      });

      const existingFields = (existingVersion?.fields as Record<string, unknown>) ?? {};
      const mergedFields = fields ? { ...existingFields, ...fields } : existingFields;

      // Detect changes
      const { changedFields, changeSummary } = versionsService.detectChanges(
        existingFields,
        mergedFields
      );

      // Nothing changed and the version is already in this state: no new version (autosave, repeated Save)
      if (sameAsLatest(existingVersion, changedFields, seo, versionStatus, newStatus === 'draft')) return;

      // Get next version number
      const nextVersionNumber = await versionsService.getNextVersionNumber(
        'page',
        page.id,
        targetLocale
      );

      // Mark previous published version as superseded if publishing
      if (versionStatus === 'PUBLISHED' && existingVersion?.status === 'PUBLISHED') {
        await prisma.pageVersion.update({
          where: { id: existingVersion.id },
          data: { status: 'SUPERSEDED' },
        });
      }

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
        },
      });
    }
  }

  /**
   * Soft delete a page
   */
  async delete(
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
  }

  /** Add the resolved seo block and raw seo values to a response (spec 039). */
  private attachSeo(
    response: PageResponse,
    ctx: SeoContext,
    page: Parameters<typeof pageSubject>[0],
    version: Parameters<typeof pageSubject>[1],
    locales: string[]
  ): void {
    const subject = pageSubject(page, version);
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
      fields: (version?.fields as Record<string, unknown>) ?? {},
    };
  }
}
