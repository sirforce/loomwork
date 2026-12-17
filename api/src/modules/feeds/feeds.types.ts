/**
 * Feed Types and Interfaces
 */

export interface FeedSettings {
  blog_base_url: string;
  blog_title?: string | undefined;
  blog_description?: string | undefined;
  posts_per_feed: number;
  include_full_content: boolean;
  /** Path pattern for post URLs, e.g. /journal/{slug} (from site.posts.url_pattern) */
  post_url_pattern: string;
}

export interface FeedOptions {
  categorySlug?: string | undefined;
  tagSlug?: string | undefined;
  locale?: string | undefined;
}

export interface FeedPost {
  id: string;
  slug: string;
  title: string;
  body: string;
  summary: string | null;
  publishedAt: Date;
  updatedAt: Date;
  author: {
    email: string | null;
    firstName: string;
    lastName: string;
  };
  categories: Array<{
    name: string;
    slug: string;
  }>;
}

export interface FeedOrganization {
  id: string;
  name: string;
  settings: FeedSettings;
}

/**
 * Default feed settings
 */
export const DEFAULT_FEED_SETTINGS: FeedSettings = {
  blog_base_url: '',
  posts_per_feed: 20,
  include_full_content: true,
  post_url_pattern: '/blog/{slug}',
};

/**
 * Parse organization settings to extract feed settings
 */
export function parseFeedSettings(settings: unknown): FeedSettings {
  const defaultSettings = { ...DEFAULT_FEED_SETTINGS };

  if (!settings || typeof settings !== 'object') {
    return defaultSettings;
  }

  const s = settings as Record<string, unknown>;
  // Site settings (spec 039) fill in what the older blog_* settings don't set
  const site = (s.site && typeof s.site === 'object' ? s.site : {}) as Record<string, unknown>;
  const sitePosts = (site.posts && typeof site.posts === 'object' ? site.posts : {}) as Record<string, unknown>;
  const str = (v: unknown) => (typeof v === 'string' && v ? v : undefined);

  return {
    blog_base_url: (str(s.blog_base_url) ?? str(site.base_url) ?? defaultSettings.blog_base_url).replace(/\/+$/, ''),
    blog_title: str(s.blog_title) ?? str(site.name),
    // The legacy blog_base_url already includes the blog path, so posts sit directly under it
    post_url_pattern: str(sitePosts.url_pattern) ?? (str(s.blog_base_url) ? '/{slug}' : defaultSettings.post_url_pattern),
    blog_description: typeof s.blog_description === 'string' ? s.blog_description : undefined,
    posts_per_feed: typeof s.posts_per_feed === 'number' ? Math.min(Math.max(s.posts_per_feed, 1), 100) : defaultSettings.posts_per_feed,
    include_full_content: typeof s.include_full_content === 'boolean' ? s.include_full_content : defaultSettings.include_full_content,
  };
}

/**
 * Calculate sitemap priority based on post age
 */
export function calculatePriority(publishedAt: Date): number {
  const ageInDays = (Date.now() - publishedAt.getTime()) / (1000 * 60 * 60 * 24);

  if (ageInDays < 7) return 1.0;
  if (ageInDays < 30) return 0.8;
  if (ageInDays < 90) return 0.6;
  if (ageInDays < 365) return 0.4;
  return 0.2;
}

/**
 * Calculate sitemap change frequency based on post age and updates
 */
export function calculateChangeFreq(publishedAt: Date, updatedAt: Date): string {
  const ageInDays = (Date.now() - publishedAt.getTime()) / (1000 * 60 * 60 * 24);
  const wasUpdated = updatedAt.getTime() > publishedAt.getTime();

  if (ageInDays < 7) return 'daily';
  if (ageInDays < 30) return wasUpdated ? 'weekly' : 'monthly';
  if (ageInDays < 365) return 'monthly';
  return 'yearly';
}

/**
 * Truncate text to specified length, respecting word boundaries
 */
export function truncateText(text: string, maxLength: number): string {
  // Remove HTML tags for plain text truncation
  const plainText = text.replace(/<[^>]*>/g, '');

  if (plainText.length <= maxLength) return plainText;

  const truncated = plainText.substring(0, maxLength);
  const lastSpace = truncated.lastIndexOf(' ');

  return (lastSpace > 0 ? truncated.substring(0, lastSpace) : truncated) + '...';
}

/**
 * Format date as RFC 822 (for RSS)
 */
export function formatRfc822Date(date: Date): string {
  return date.toUTCString();
}

/**
 * Format date as ISO 8601 (for Atom)
 */
export function formatIso8601Date(date: Date): string {
  return date.toISOString();
}

/**
 * Format date as YYYY-MM-DD (for Sitemap)
 */
export function formatSitemapDate(date: Date): string {
  // split() always returns at least one element
  return date.toISOString().split('T')[0] ?? '';
}

/**
 * Escape XML special characters
 */
export function escapeXml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}
