import { cancelSchedulesOf } from '../scheduling/cancel.js';
import { accessColumns, accessOnly, restrictTo, visibleRelated, visibleSql } from '../visitor-access/access.js';
import { afterContent, beforeContentAction, beforeContentWrite, existingContent, statusActions } from '../content/hooks.js';
import { Prisma, VersionStatus } from '@prisma/client';
import { prisma } from '../../shared/database/client.js';
import { ApiError } from '../../shared/errors/api-error.js';
import { conflictOnDuplicateSlug, releaseDeletedSlug } from '../../shared/database/slug-release.js';
import { localizationService } from '../localization/localization.service.js';
import { versionsService } from '../versions/versions.service.js';
import {
  type PostPaginatedResult,
  type PostListItem,
  type PostWithNavigation,
  type PostSearchResult,
  type ListPostsOptions,
  type SearchPostsOptions,
  type CreatePostInput,
  type UpdatePostInput,
  formatPostListItem,
  formatPostDetail,
  slugToName,
} from './posts.types.js';
import type { PostWithRelations } from './posts.types.js';
import { loadSeoContext, type SeoContext } from '../seo/site.service.js';
import { withMedia } from '../seo/seo-media.js';
import { withCards } from '../share-cards/lookup.js';
import { localesById, postSubject, resolveSubject, type SeoSubject } from '../seo/seo-items.js';
import { entryMarkdown } from '../seo/seo.service.js';
import { parseSeoInput, redirectSlugChange, seoData } from '../seo/seo-write.js';
import { sameAsLatest } from '../versions/same-as-latest.js';
import { assertFresh, guarded, savedByNow, versionView } from '../versions/stale.js';

export class PostsService {
  /** The SEO inputs behind each response that carries seo, for Markdown output. */
  private seoSubjects = new WeakMap<PostListItem, SeoSubject>();

  /** A post (fetched with seo) as clean Markdown (spec 039). */
  markdown(post: PostListItem): string {
    const subject = this.seoSubjects.get(post);
    if (!subject || !post.seo) throw ApiError.internal('Post was not loaded with seo');
    return entryMarkdown({ subject, resolved: post.seo });
  }

  /**
   * List posts with pagination and filtering
   */
  async list(
    organizationId: string,
    options: ListPostsOptions
  ): Promise<PostPaginatedResult<PostListItem>> {
    const { page, pageSize, excludeBody, authorSlug, categorySlug, tagSlug, locale, preview } =
      options;

    // Get organization locale settings for fallback
    const localeSettings = await localizationService.getLocaleSettings(organizationId);
    const defaultLocale = localeSettings.default_locale;

    const where: Prisma.PostWhereInput = {
      organizationId,
      deletedAt: null,
    };

    // Only filter by status if not in preview mode
    if (!preview) {
      where.status = 'PUBLISHED';
    }
    // Spec 073: and only what this reader may see (in the query, so that counts and pages agree)
    restrictTo(where, !!preview);

    if (authorSlug) {
      where.author = { slug: authorSlug };
    }

    if (categorySlug) {
      where.categories = { some: { category: { slug: categorySlug } } };
    }

    if (tagSlug) {
      where.tags = { some: { tag: { slug: tagSlug } } };
    }

    // Fetch versions for both requested locale and default (for fallback)
    const localesToFetch = locale !== defaultLocale ? [locale, defaultLocale] : [locale];

    const [posts, total] = await Promise.all([
      prisma.post.findMany({
        where,
        include: {
          author: true,
          versions: {
            where: preview
              ? { locale: { in: localesToFetch } }
              : { locale: { in: localesToFetch }, isDraft: false },
            orderBy: { versionNumber: 'desc' },
          },
          categories: {
            include: { category: true },
          },
          tags: {
            include: { tag: true },
          },
        },
        orderBy: { publishedAt: 'desc' },
        skip: (page - 1) * pageSize,
        take: pageSize,
      }),
      prisma.post.count({ where }),
    ]);

    const seoCtx = options.seo
      ? await withCards(await withMedia(await loadSeoContext(organizationId), organizationId, posts.map((p) => p.versions)), organizationId, 'post', posts.map((p) => p.id), preview)
      : null;
    const seoLocales = seoCtx ? await localesById(seoCtx, 'post', posts.map((p) => p.id), preview) : null;

    const data = posts
      .map((post) => {
        const item = formatPostListItem(post, locale, excludeBody, defaultLocale);
        if (item && seoCtx) this.attachSeo(item, seoCtx, post, seoLocales!.get(post.id) ?? [item.locale ?? locale]);
        // An editor's list says which live posts have a draft waiting (as the single read does)
        if (item && preview) {
          const shown = post.versions.find((v) => v.locale === (item.locale ?? locale)) ?? post.versions[0];
          (item as PostListItem & { has_unpublished_changes?: boolean }).has_unpublished_changes = post.status === 'PUBLISHED' && shown?.isDraft === true;
        }
        return item;
      })
      .filter((item): item is PostListItem => item !== null);

    const totalPages = Math.ceil(total / pageSize);

    return {
      meta: {
        count: total,
        previous_page: page > 1 ? page - 1 : null,
        next_page: page < totalPages ? page + 1 : null,
      },
      data,
    };
  }

  /**
   * Get a single post by slug with navigation
   */
  async get(
    organizationId: string,
    slug: string,
    locale: string,
    options: { seo?: boolean | undefined; preview?: boolean | undefined; pageNumber?: number | undefined } = {}
  ): Promise<PostWithNavigation> {
    // Preview (write keys only, checked by the route) reads drafts and the latest unpublished edits
    const preview = options.preview === true;
    // Get organization locale settings for fallback
    const localeSettings = await localizationService.getLocaleSettings(organizationId);
    const defaultLocale = localeSettings.default_locale;

    // Fetch versions for both requested locale and default (for fallback)
    const localesToFetch = locale !== defaultLocale ? [locale, defaultLocale] : [locale];

    const post = await prisma.post.findFirst({
      where: {
        organizationId,
        slug,
        deletedAt: null,
        // The post's own status decides, not only whether some version of its text was once published: a post
        // set back to draft keeps its published version, and must not be served by its address
        ...(!preview && { status: 'PUBLISHED' as const }),
        // Spec 073: a restricted post this reader may not see is not found either
        ...visibleRelated(preview),
      },
      include: {
        author: true,
        versions: {
          where: preview ? { locale: { in: localesToFetch } } : { locale: { in: localesToFetch }, isDraft: false },
          orderBy: { versionNumber: 'desc' },
        },
        categories: {
          include: { category: true },
        },
        tags: {
          include: { tag: true },
        },
      },
    });

    if (!post) {
      throw ApiError.notFound('Post not found');
    }

    const data = formatPostDetail(post, locale, defaultLocale);
    if (!data) {
      throw ApiError.notFound('Post not found');
    }

    // The editor (preview) is told when what it shows is a draft over a live post
    if (preview) {
      const shown = post.versions.find((v) => v.locale === (data.locale ?? locale));
      data.has_unpublished_changes = post.status === 'PUBLISHED' && shown?.isDraft === true;
      // Spec 076: what a save names as its base
      Object.assign(data, versionView(shown));
    }

    if (options.seo) {
      const seoCtx = { ...(await withCards(await withMedia(await loadSeoContext(organizationId), organizationId, post.versions), organizationId, 'post', [post.id], preview)), pageNumber: options.pageNumber ?? null };
      const locales = await localesById(seoCtx, 'post', [post.id], preview);
      this.attachSeo(data, seoCtx, post, locales.get(post.id) ?? [data.locale ?? locale]);
    }

    // Get next and previous posts
    const [nextPost, prevPost] = await Promise.all([
      prisma.post.findFirst({
        where: {
          organizationId,
          status: 'PUBLISHED',
          deletedAt: null,
          // The neighbours are what a visitor would be offered next: never a post they may not read
          ...visibleRelated(),
          ...(post.publishedAt && { publishedAt: { gt: post.publishedAt } }),
        },
        orderBy: { publishedAt: 'asc' },
        include: {
          versions: {
            where: { locale: { in: localesToFetch }, isDraft: false },
            orderBy: { versionNumber: 'desc' },
          },
        },
      }),
      prisma.post.findFirst({
        where: {
          organizationId,
          status: 'PUBLISHED',
          deletedAt: null,
          ...visibleRelated(),
          ...(post.publishedAt && { publishedAt: { lt: post.publishedAt } }),
        },
        orderBy: { publishedAt: 'desc' },
        include: {
          versions: {
            where: { locale: { in: localesToFetch }, isDraft: false },
            orderBy: { versionNumber: 'desc' },
          },
        },
      }),
    ]);

    // Helper to get title with fallback
    const getTitle = (versions: { locale: string; title: string }[], fallbackSlug: string) => {
      const requestedVersion = versions.find(v => v.locale === locale);
      const defaultVersion = versions.find(v => v.locale === defaultLocale);
      return requestedVersion?.title ?? defaultVersion?.title ?? fallbackSlug;
    };

    const getFeaturedImage = (versions: { locale: string; featuredImage: string | null }[]) => {
      const requestedVersion = versions.find(v => v.locale === locale);
      const defaultVersion = versions.find(v => v.locale === defaultLocale);
      return requestedVersion?.featuredImage ?? defaultVersion?.featuredImage ?? null;
    };

    return {
      meta: {
        next_post: nextPost
          ? {
              slug: nextPost.slug,
              title: getTitle(nextPost.versions, nextPost.slug),
              featured_image: getFeaturedImage(nextPost.versions),
            }
          : null,
        previous_post: prevPost
          ? {
              slug: prevPost.slug,
              title: getTitle(prevPost.versions, prevPost.slug),
              featured_image: getFeaturedImage(prevPost.versions),
            }
          : null,
      },
      data,
    };
  }

  /**
   * Search posts using full-text search
   */
  async search(
    organizationId: string,
    query: string,
    options: SearchPostsOptions
  ): Promise<PostPaginatedResult<PostSearchResult>> {
    const { page, pageSize, locale } = options;
    const offset = (page - 1) * pageSize;

    // Use raw query for full-text search
    // This searches across title, summary, and body with different weights
    // websearch_to_tsquery reads input as words, so text like "C++" or "don't" can't break the query
    const searchQuery = query.trim();

    const results = await prisma.$queryRaw<
      Array<{
        id: string;
        slug: string;
        publishedAt: Date | null;
        authorSlug: string;
        authorFirstName: string;
        authorLastName: string;
        title: string;
        summary: string | null;
      }>
    >`
      SELECT
        p.id,
        p.slug,
        p."publishedAt",
        a.slug as "authorSlug",
        a."firstName" as "authorFirstName",
        a."lastName" as "authorLastName",
        pv.title,
        pv.summary
      FROM "Post" p
      INNER JOIN "Author" a ON p."authorId" = a.id
      INNER JOIN "PostVersion" pv ON pv."postId" = p.id
      WHERE p."organizationId" = ${organizationId}
        AND p."deletedAt" IS NULL
        AND p.status = 'PUBLISHED'
        ${visibleSql('p', false)}
        AND pv.locale = ${locale}
        AND pv."isDraft" = false
        AND (
          to_tsvector('english', pv.title) ||
          to_tsvector('english', COALESCE(pv.summary, '')) ||
          to_tsvector('english', pv.body)
        ) @@ websearch_to_tsquery('english', ${searchQuery})
      ORDER BY ts_rank(
        setweight(to_tsvector('english', pv.title), 'A') ||
        setweight(to_tsvector('english', COALESCE(pv.summary, '')), 'B') ||
        setweight(to_tsvector('english', pv.body), 'C'),
        websearch_to_tsquery('english', ${searchQuery})
      ) DESC
      LIMIT ${pageSize}
      OFFSET ${offset}
    `;

    const data: PostSearchResult[] = results.map((r) => ({
      slug: r.slug,
      title: r.title,
      summary: r.summary,
      published: r.publishedAt?.toISOString() ?? null,
      author: {
        slug: r.authorSlug,
        first_name: r.authorFirstName,
        last_name: r.authorLastName,
      },
    }));

    return {
      meta: {
        count: data.length,
        previous_page: page > 1 ? page - 1 : null,
        next_page: null, // Simplified - would need a count query for accurate pagination
      },
      data,
    };
  }

  /**
   * Create a new post
   */
  private async createNow(organizationId: string, input: CreatePostInput): Promise<void> {
    const {
      title,
      slug,
      body = '',
      status = 'draft',
      summary,
      featured_image,
      featured_image_alt,
      seo_title,
      meta_description,
      author,
      categories = [],
      tags = [],
      locale = 'en',
    } = input;
    const seo = parseSeoInput(input.seo);

    // Find author by slug or email
    const authorRecord = await prisma.author.findFirst({
      where: {
        organizationId,
        OR: [{ slug: author }, { email: author }],
      },
    });

    if (!authorRecord) {
      throw ApiError.badRequest('Author not found');
    }

    // Ensure categories exist (auto-create if missing)
    const categoryIds: string[] = [];
    for (const catSlug of categories) {
      const cat = await prisma.category.upsert({
        where: {
          slug_organizationId: { slug: catSlug, organizationId },
        },
        create: {
          slug: catSlug,
          name: slugToName(catSlug),
          organizationId,
        },
        update: {},
      });
      categoryIds.push(cat.id);
    }

    // Ensure tags exist (auto-create if missing)
    const tagIds: string[] = [];
    for (const tagSlug of tags) {
      const tag = await prisma.tag.upsert({
        where: {
          slug_organizationId: { slug: tagSlug, organizationId },
        },
        create: {
          slug: tagSlug,
          name: slugToName(tagSlug),
          organizationId,
        },
        update: {},
      });
      tagIds.push(tag.id);
    }

    // Slugs are unique per organization: a live post keeps its slug, a deleted one gives it up
    const existing = await prisma.post.findFirst({ where: { organizationId, slug, deletedAt: null }, select: { id: true } });
    if (existing) throw ApiError.alreadyExists('Post', 'slug', slug);
    await releaseDeletedSlug('post', organizationId, slug);

    // Create the post
    const post = await conflictOnDuplicateSlug('Post', slug, () =>
      prisma.post.create({
        data: {
          slug,
          status: status.toUpperCase() as 'DRAFT' | 'PUBLISHED',
          publishedAt: status === 'published' ? new Date() : null,
          authorId: authorRecord.id,
          organizationId,
          ...accessColumns(input.access),
        },
      })
    );

    // Determine version status
    const versionStatus: VersionStatus = status === 'published' ? 'PUBLISHED' : 'DRAFT';

    // Track which fields were set
    const changedFields: string[] = ['title'];
    if (body) changedFields.push('body');
    if (summary) changedFields.push('summary');
    if (featured_image) changedFields.push('featured_image');
    if (featured_image_alt) changedFields.push('featured_image_alt');
    if (seo_title) changedFields.push('seo_title');
    if (meta_description) changedFields.push('meta_description');

    // Create the initial version
    await prisma.postVersion.create({
      data: {
        postId: post.id,
        locale,
        versionNumber: 1,
        ...savedByNow(),
        status: versionStatus,
        title,
        ...(body !== undefined && { body }),
        ...(summary !== undefined && { summary }),
        ...(featured_image !== undefined && { featuredImage: featured_image }),
        ...(featured_image_alt !== undefined && { featuredImageAlt: featured_image_alt }),
        ...(seo_title !== undefined && { seoTitle: seo_title }),
        ...(meta_description !== undefined && { seoDescription: meta_description }),
        ...seoData(null, seo),
        changeSummary: 'Initial version',
        changedFields,
        isDraft: status !== 'published',
      },
    });

    // Link categories
    if (categoryIds.length > 0) {
      await prisma.postCategory.createMany({
        data: categoryIds.map((categoryId) => ({
          postId: post.id,
          categoryId,
        })),
      });
    }

    // Link tags
    if (tagIds.length > 0) {
      await prisma.postTag.createMany({
        data: tagIds.map((tagId) => ({
          postId: post.id,
          tagId,
        })),
      });
    }
  }

  /**
   * Update an existing post
   */
  private async updateNow(organizationId: string, slug: string, input: UpdatePostInput): Promise<void> {
    const {
      title,
      body,
      status,
      summary,
      featured_image,
      featured_image_alt,
      seo_title,
      meta_description,
      author,
      categories,
      tags,
      locale = 'en',
    } = input;
    const seo = parseSeoInput(input.seo);

    // Find the existing post
    const post = await prisma.post.findFirst({
      where: {
        organizationId,
        slug,
        deletedAt: null,
      },
      include: {
        versions: {
          where: { locale },
          orderBy: { versionNumber: 'desc' },
          take: 1,
        },
      },
    });

    if (!post) {
      throw ApiError.notFound('Post not found');
    }

    // Spec 073: access saved on its own touches the row and nothing else (no version, no publish of a draft)
    if (accessOnly(input as Record<string, unknown>)) {
      await prisma.post.update({ where: { id: post.id }, data: accessColumns(input.access) });
      return;
    }

    const currentVersion = post.versions[0];
    // Spec 076: a save from an older version than the newest is refused, before anything is changed
    await assertFresh('post', post.id, locale, input.base_version, currentVersion);

    // Handle author change
    let authorId = post.authorId;
    if (author) {
      const authorRecord = await prisma.author.findFirst({
        where: {
          organizationId,
          OR: [{ slug: author }, { email: author }],
        },
      });

      if (!authorRecord) {
        throw ApiError.badRequest('Author not found');
      }
      authorId = authorRecord.id;
    }

    // A draft save on a live post writes a draft version only; Publish is what goes live
    const contentTouched =
      title !== undefined ||
      body !== undefined ||
      summary !== undefined ||
      featured_image !== undefined ||
      featured_image_alt !== undefined ||
      seo_title !== undefined ||
      meta_description !== undefined ||
      seo !== undefined;
    const draftOverLive = status === 'draft' && post.status === 'PUBLISHED' && contentTouched;

    // Update post status
    const updateData: Prisma.PostUpdateInput = {};
    if (status && !draftOverLive) {
      updateData.status = status.toUpperCase() as 'DRAFT' | 'PUBLISHED';
      if (status === 'published' && !post.publishedAt) {
        updateData.publishedAt = new Date();
      }
    }
    if (authorId !== post.authorId) {
      updateData.author = { connect: { id: authorId } };
    }

    // Spec 073: in force from this save, for every locale
    Object.assign(updateData, accessColumns(input.access));
    const restricted = (updateData.accessMode ?? post.accessMode) === 'RESTRICTED';

    const newSlug = input.slug && input.slug !== post.slug ? input.slug : null;
    if (newSlug) {
      const taken = await prisma.post.findFirst({ where: { organizationId, slug: newSlug, deletedAt: null } });
      if (taken) throw ApiError.alreadyExists('Post', 'slug', newSlug);
      await releaseDeletedSlug('post', organizationId, newSlug);
      updateData.slug = newSlug;
    }

    // Spec 076: the row (status, address, access) is changed after the versions are written, never before: a
    // save that is refused as stale, or that loses the race for its version number, has changed nothing
    const applyRow = async (): Promise<void> => {
      await conflictOnDuplicateSlug('Post', newSlug ?? post.slug, () =>
        prisma.post.update({
          where: { id: post.id },
          data: updateData,
        })
      );

      // A published post that moves keeps its old URLs working (spec 039). Not a restricted one: redirects are
      // listed to every reader, and would name it
      if (newSlug && post.status === 'PUBLISHED' && !restricted) {
        const versionLocales = await prisma.postVersion.findMany({
          where: { postId: post.id },
          select: { locale: true },
          distinct: ['locale'],
        });
        await redirectSlugChange(organizationId, 'post', null, post.slug, newSlug, versionLocales.map((v) => v.locale));
      }
    };

    // Build old and new data for change detection
    const oldData: Record<string, unknown> = {
      title: currentVersion?.title ?? '',
      body: currentVersion?.body ?? '',
      summary: currentVersion?.summary ?? null,
      featured_image: currentVersion?.featuredImage ?? null,
      featured_image_alt: currentVersion?.featuredImageAlt ?? null,
      seo_title: currentVersion?.seoTitle ?? null,
      meta_description: currentVersion?.seoDescription ?? null,
    };

    const newData: Record<string, unknown> = {
      title: title ?? currentVersion?.title ?? '',
      body: body ?? currentVersion?.body ?? '',
      summary: summary ?? currentVersion?.summary ?? null,
      featured_image: featured_image ?? currentVersion?.featuredImage ?? null,
      featured_image_alt: featured_image_alt ?? currentVersion?.featuredImageAlt ?? null,
      seo_title: seo_title ?? currentVersion?.seoTitle ?? null,
      meta_description: meta_description ?? currentVersion?.seoDescription ?? null,
    };

    // Detect changes
    const { changedFields, changeSummary } = versionsService.detectChanges(oldData, newData);

    // Determine version status
    const newStatus = draftOverLive ? 'draft' : (status ?? (post.status === 'PUBLISHED' ? 'published' : 'draft'));
    const versionStatus: VersionStatus = newStatus === 'published' ? 'PUBLISHED' : 'DRAFT';

    // Nothing changed and the version is already in this state: no new version (autosave, repeated Save)
    const recordVersion = !sameAsLatest(currentVersion, changedFields, seo, versionStatus, newStatus !== 'published');
    if (recordVersion) {
    // Get next version number
    const nextVersionNumber = (currentVersion?.versionNumber ?? 0) + 1;

    // Create a new version with merged fields
    const mergedSummary = summary ?? currentVersion?.summary;
    const mergedFeaturedImage = featured_image ?? currentVersion?.featuredImage;
    const mergedFeaturedImageAlt = featured_image_alt ?? currentVersion?.featuredImageAlt;
    const mergedSeoTitle = seo_title ?? currentVersion?.seoTitle;
    const mergedSeoDescription = meta_description ?? currentVersion?.seoDescription;
    await prisma.postVersion.create({
      data: {
        postId: post.id,
        locale,
        versionNumber: nextVersionNumber,
        status: versionStatus,
        title: title ?? currentVersion?.title ?? '',
        body: body ?? currentVersion?.body ?? '',
        ...(mergedSummary !== undefined && { summary: mergedSummary }),
        ...(mergedFeaturedImage !== undefined && { featuredImage: mergedFeaturedImage }),
        ...(mergedFeaturedImageAlt !== undefined && { featuredImageAlt: mergedFeaturedImageAlt }),
        ...(mergedSeoTitle !== undefined && { seoTitle: mergedSeoTitle }),
        ...(mergedSeoDescription !== undefined && { seoDescription: mergedSeoDescription }),
        ...seoData(currentVersion?.seo, seo),
        changeSummary,
        changedFields,
        isDraft: newStatus !== 'published',
        ...savedByNow(),
      },
    });

    // The version that was live until now is superseded (after the new one is in: a save that loses the
    // race for its version number must leave nothing behind)
    if (versionStatus === 'PUBLISHED' && currentVersion?.status === 'PUBLISHED') {
      await prisma.postVersion.update({
        where: { id: currentVersion.id },
        data: { status: 'SUPERSEDED' },
      });
    }
    }

    await applyRow();

    // Handle categories update
    if (categories !== undefined) {
      await prisma.postCategory.deleteMany({ where: { postId: post.id } });

      const categoryIds: string[] = [];
      for (const catSlug of categories) {
        const cat = await prisma.category.upsert({
          where: {
            slug_organizationId: { slug: catSlug, organizationId },
          },
          create: {
            slug: catSlug,
            name: slugToName(catSlug),
            organizationId,
          },
          update: {},
        });
        categoryIds.push(cat.id);
      }

      if (categoryIds.length > 0) {
        await prisma.postCategory.createMany({
          data: categoryIds.map((categoryId) => ({
            postId: post.id,
            categoryId,
          })),
        });
      }
    }

    // Handle tags update
    if (tags !== undefined) {
      await prisma.postTag.deleteMany({ where: { postId: post.id } });

      const tagIds: string[] = [];
      for (const tagSlug of tags) {
        const tag = await prisma.tag.upsert({
          where: {
            slug_organizationId: { slug: tagSlug, organizationId },
          },
          create: {
            slug: tagSlug,
            name: slugToName(tagSlug),
            organizationId,
          },
          update: {},
        });
        tagIds.push(tag.id);
      }

      if (tagIds.length > 0) {
        await prisma.postTag.createMany({
          data: tagIds.map((tagId) => ({
            postId: post.id,
            tagId,
          })),
        });
      }
    }
  }

  /** Add the resolved seo block and raw seo values to a response (spec 039). */
  private attachSeo(item: PostListItem, ctx: SeoContext, post: PostWithRelations, locales: string[]): void {
    const version = post.versions.find((v) => v.locale === item.locale) ?? post.versions[0];
    if (!version) return;
    const subject = postSubject(post, version);
    item.seo = resolveSubject(ctx, subject, version.locale, locales);
    item.seo_fields = subject.seo;
    this.seoSubjects.set(item, subject);
  }

  /**
   * Soft delete a post
   */
  private async deleteNow(organizationId: string, slug: string): Promise<void> {
    const post = await prisma.post.findFirst({
      where: {
        organizationId,
        slug,
        deletedAt: null,
      },
    });

    if (!post) {
      throw ApiError.notFound('Post not found');
    }

    await prisma.post.update({
      where: { id: post.id },
      data: { deletedAt: new Date() },
    });
    // Spec 083: an item in the trash is no longer scheduled
    await cancelSchedulesOf(organizationId, 'POST', post.id);
  }

  // --- Spec 067: every write goes through the hooks (transforms may change the input, gates may refuse) ---------

  async create(organizationId: string, input: CreatePostInput): Promise<void> {
    const target = { type: 'post' as const, slug: input.slug };
    const checked = await beforeContentWrite('post', 'create', organizationId, target, input);
    const also = statusActions('post', undefined, checked);
    for (const action of also) await beforeContentAction('post', action, organizationId, target, checked);
    await this.createNow(organizationId, checked);
    afterContent('post', ['create', ...also], organizationId, target, checked);
  }

  async update(organizationId: string, slug: string, input: UpdatePostInput): Promise<void> {
    const existing = await existingContent(organizationId, 'post', { slug });
    // Nothing there: the write itself answers 404
    if (!existing) return guarded(() => this.updateNow(organizationId, slug, input));
    const target = { type: 'post' as const, id: existing.id, slug };
    const checked = await beforeContentWrite('post', 'update', organizationId, target, input);
    const also = statusActions('post', existing.status, checked);
    for (const action of also) await beforeContentAction('post', action, organizationId, target, checked);
    await guarded(() => this.updateNow(organizationId, slug, { ...checked, base_version: input.base_version }));
    afterContent('post', ['update', ...also], organizationId, target, checked);
  }

  async delete(organizationId: string, slug: string): Promise<void> {
    const existing = await existingContent(organizationId, 'post', { slug });
    if (!existing) return this.deleteNow(organizationId, slug);
    const target = { type: 'post' as const, id: existing.id, slug };
    await beforeContentAction('post', 'delete', organizationId, target);
    await this.deleteNow(organizationId, slug);
    afterContent('post', ['delete'], organizationId, target);
  }
}
