import { accessOf, type AccessInput, type ContentAccess } from '../visitor-access/access.js';
import type { Post, PostVersion, Author, Category, Tag } from '@prisma/client';
import type { ResolvedSeo, SeoFields } from '../seo/seo.types.js';
import type { SeoFieldsInput } from '../seo/seo.schemas.js';

/**
 * Post with versions and relations
 */
export interface PostWithRelations extends Post {
  author: Author;
  versions: PostVersion[];
  categories: { category: Category }[];
  tags: { tag: Tag }[];
}

/**
 * Paginated result wrapper
 */
export interface PostPaginatedResult<T> {
  meta: {
    count: number;
    previous_page: number | null;
    next_page: number | null;
  };
  data: T[];
}

/**
 * Post response format for list endpoints
 */
export interface PostListItem {
  slug: string;
  title: string;
  status: string;
  /** Who among the site's visitors may read it (spec 073) */
  access?: ContentAccess;
  created: string;
  published: string | null;
  updated: string;
  summary: string | null;
  body?: string;
  featured_image: string | null;
  featured_image_alt: string | null;
  seo_title: string | null;
  meta_description: string | null;
  locale?: string;
  locale_fallback?: boolean;
  requested_locale?: string;
  author: {
    slug: string;
    first_name: string;
    last_name: string;
    profile_image: string | null;
  };
  categories: { name: string; slug: string }[];
  tags: { name: string; slug: string }[];
  /** Resolved SEO block and raw values (spec 039). */
  seo?: ResolvedSeo;
  seo_fields?: SeoFields | null;
}

/**
 * Post response format for single post endpoint
 */
export interface PostDetail extends Omit<PostListItem, 'author'> {
  body: string;
  /** Preview only: the post is published and its newest version is a draft that is not live yet */
  has_unpublished_changes?: boolean;
  /** Preview only (spec 076) */
  version?: number;
  version_saved_at?: string | null;
  version_saved_by?: { type: string; name: string } | null;
  locale?: string;
  locale_fallback?: boolean;
  requested_locale?: string;
  author: {
    slug: string;
    first_name: string;
    last_name: string;
    email: string | null;
    bio: string | null;
    title: string | null;
    profile_image: string | null;
    linkedin_url: string | null;
    twitter_handle: string | null;
  };
}

/**
 * Navigation for single post
 */
export interface PostNavigation {
  next_post: { slug: string; title: string; featured_image: string | null } | null;
  previous_post: { slug: string; title: string; featured_image: string | null } | null;
}

/**
 * Single post response with navigation
 */
export interface PostWithNavigation {
  meta: PostNavigation;
  data: PostDetail;
}

/**
 * Search result item
 */
export interface PostSearchResult {
  slug: string;
  title: string;
  summary: string | null;
  published: string | null;
  author: { slug: string; first_name: string; last_name: string };
}

/**
 * Options for listing posts
 */
export interface ListPostsOptions {
  page: number;
  pageSize: number;
  excludeBody: boolean;
  authorSlug?: string | undefined;
  categorySlug?: string | undefined;
  tagSlug?: string | undefined;
  locale: string;
  preview: boolean;
  seo?: boolean | undefined;
}

/**
 * Options for searching posts
 */
export interface SearchPostsOptions {
  page: number;
  pageSize: number;
  locale: string;
}

/**
 * Input for creating a post
 */
export interface CreatePostInput {
  /** Who among the site's visitors may read it (spec 073). Public when left out. */
  access?: AccessInput | undefined;
  title: string;
  slug: string;
  body?: string | undefined;
  status?: 'draft' | 'published' | undefined;
  summary?: string | undefined;
  featured_image?: string | undefined;
  featured_image_alt?: string | undefined;
  seo_title?: string | undefined;
  meta_description?: string | undefined;
  author: string; // slug or email
  categories?: string[] | undefined;
  tags?: string[] | undefined;
  locale?: string | undefined;
  seo?: SeoFieldsInput | undefined;
}

/**
 * Input for updating a post
 */
export interface UpdatePostInput {
  /** Spec 076: the version this save started from (a number, or one per locale). A newer one: 409 STALE_DRAFT. */
  base_version?: number | Record<string, number> | undefined;
  /** Who among the site's visitors may read it (spec 073). Left out: unchanged. */
  access?: AccessInput | undefined;
  title?: string | undefined;
  body?: string | undefined;
  status?: 'draft' | 'published' | undefined;
  summary?: string | undefined;
  featured_image?: string | null | undefined;
  featured_image_alt?: string | null | undefined;
  seo_title?: string | null | undefined;
  meta_description?: string | null | undefined;
  author?: string | undefined;
  categories?: string[] | undefined;
  tags?: string[] | undefined;
  locale?: string | undefined;
  seo?: SeoFieldsInput | undefined;
  /** New slug; a published post that moves gets a 301 from its old URL. */
  slug?: string | undefined;
}

/**
 * Author list item response
 */
export interface AuthorListItem {
  slug: string;
  first_name: string;
  last_name: string;
  email: string | null;
  bio: string | null;
  title: string | null;
  profile_image: string | null;
  linkedin_url: string | null;
  facebook_url: string | null;
  twitter_handle: string | null;
  instagram_handle: string | null;
  pinterest_url: string | null;
  recent_posts?: { slug: string; title: string; published: string | null }[];
}

/**
 * Category/Tag list item response
 */
export interface TaxonomyListItem {
  name: string;
  slug: string;
  recent_posts?: { slug: string; title: string; published: string | null }[];
}

/**
 * Options for listing authors/categories/tags
 */
export interface ListMetadataOptions {
  includeRecentPosts: boolean;
}

/**
 * Convert slug to readable name
 * e.g., "product-updates" -> "Product Updates"
 */
export function slugToName(slug: string): string {
  return slug
    .split('-')
    .map((word) => word.charAt(0).toUpperCase() + word.slice(1))
    .join(' ');
}

/**
 * Format post response from database model
 */
export function formatPostListItem(
  post: PostWithRelations,
  locale: string,
  excludeBody: boolean,
  defaultLocale?: string
): PostListItem | null {
  // Try requested locale first, then fall back to default
  let version = post.versions.find((v) => v.locale === locale);
  let usedFallback = false;

  if (!version && defaultLocale && locale !== defaultLocale) {
    version = post.versions.find((v) => v.locale === defaultLocale);
    if (version) usedFallback = true;
  }

  if (!version) return null;

  const result: PostListItem = {
    slug: post.slug,
    title: version.title,
    status: post.status.toLowerCase(),
    access: accessOf(post),
    created: post.createdAt.toISOString(),
    published: post.publishedAt?.toISOString() ?? null,
    updated: post.updatedAt.toISOString(),
    summary: version.summary,
    featured_image: version.featuredImage,
    featured_image_alt: version.featuredImageAlt,
    seo_title: version.seoTitle,
    meta_description: version.seoDescription,
    locale: version.locale,
    author: {
      slug: post.author.slug,
      first_name: post.author.firstName,
      last_name: post.author.lastName,
      profile_image: post.author.profileImage,
    },
    categories: post.categories.map((pc) => ({
      name: pc.category.name,
      slug: pc.category.slug,
    })),
    tags: post.tags.map((pt) => ({
      name: pt.tag.name,
      slug: pt.tag.slug,
    })),
  };

  if (usedFallback) {
    result.locale_fallback = true;
    result.requested_locale = locale;
  }

  if (!excludeBody) {
    result.body = version.body;
  }

  return result;
}

/**
 * Format post detail response
 */
export function formatPostDetail(
  post: PostWithRelations,
  locale: string,
  defaultLocale?: string
): PostDetail | null {
  // Try requested locale first, then fall back to default
  let version = post.versions.find((v) => v.locale === locale);
  let usedFallback = false;

  if (!version && defaultLocale && locale !== defaultLocale) {
    version = post.versions.find((v) => v.locale === defaultLocale);
    if (version) usedFallback = true;
  }

  if (!version) return null;

  const result: PostDetail = {
    slug: post.slug,
    title: version.title,
    body: version.body,
    status: post.status.toLowerCase(),
    access: accessOf(post),
    created: post.createdAt.toISOString(),
    published: post.publishedAt?.toISOString() ?? null,
    updated: post.updatedAt.toISOString(),
    summary: version.summary,
    featured_image: version.featuredImage,
    featured_image_alt: version.featuredImageAlt,
    seo_title: version.seoTitle,
    meta_description: version.seoDescription,
    locale: version.locale,
    author: {
      slug: post.author.slug,
      first_name: post.author.firstName,
      last_name: post.author.lastName,
      email: post.author.email,
      bio: post.author.bio,
      title: post.author.title,
      profile_image: post.author.profileImage,
      linkedin_url: post.author.linkedin,
      twitter_handle: post.author.twitter,
    },
    categories: post.categories.map((pc) => ({
      name: pc.category.name,
      slug: pc.category.slug,
    })),
    tags: post.tags.map((pt) => ({
      name: pt.tag.name,
      slug: pt.tag.slug,
    })),
  };

  if (usedFallback) {
    result.locale_fallback = true;
    result.requested_locale = locale;
  }

  return result;
}

/**
 * Format author response
 */
export function formatAuthor(
  author: Author & { posts?: Post[] },
  includeRecentPosts: boolean
): AuthorListItem {
  const result: AuthorListItem = {
    slug: author.slug,
    first_name: author.firstName,
    last_name: author.lastName,
    email: author.email,
    bio: author.bio,
    title: author.title,
    profile_image: author.profileImage,
    linkedin_url: author.linkedin,
    facebook_url: author.facebook,
    twitter_handle: author.twitter,
    instagram_handle: author.instagram,
    pinterest_url: author.pinterest,
  };

  if (includeRecentPosts && author.posts) {
    result.recent_posts = author.posts.slice(0, 5).map((p) => ({
      slug: p.slug,
      title: p.slug, // Will be replaced with actual title from version
      published: p.publishedAt?.toISOString() ?? null,
    }));
  }

  return result;
}

/**
 * Format category/tag response
 */
export function formatTaxonomy(
  item: { name: string; slug: string; posts?: { post: Post }[] },
  includeRecentPosts: boolean
): TaxonomyListItem {
  const result: TaxonomyListItem = {
    name: item.name,
    slug: item.slug,
  };

  if (includeRecentPosts && item.posts) {
    result.recent_posts = item.posts.slice(0, 5).map((p) => ({
      slug: p.post.slug,
      title: p.post.slug, // Will be replaced with actual title
      published: p.post.publishedAt?.toISOString() ?? null,
    }));
  }

  return result;
}
