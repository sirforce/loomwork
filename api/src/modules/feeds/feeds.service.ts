import { PUBLIC_ONLY } from '../visitor-access/access.js';
import { XMLBuilder } from 'fast-xml-parser';
import { prisma } from '../../shared/database/client.js';
import { localizationService } from '../localization/localization.service.js';
import { sanitizeFeedHtml } from './feed-html.js';
import {
  type FeedOptions,
  type FeedPost,
  type FeedOrganization,
  parseFeedSettings,
  calculatePriority,
  calculateChangeFreq,
  truncateText,
  formatRfc822Date,
  formatIso8601Date,
  formatSitemapDate,
} from './feeds.types.js';

/**
 * Bounded in-memory feed cache. Keys include free-form query strings (tag_slug, locale), so an
 * unbounded Map would grow without limit under a read-key loop. Cap entries and total bytes; when
 * full, drop the oldest entry (insertion order).
 */
const CACHE_TTL_MS = 5 * 60 * 1000; // 5 minutes
export const FEED_CACHE_MAX_ENTRIES = 200;
export const FEED_CACHE_MAX_BYTES = 8 * 1024 * 1024; // 8 MB of feed XML across all tenants

const cache = new Map<string, { data: string; expiresAt: number; bytes: number }>();
let cacheBytes = 0;

function getCached(key: string): string | null {
  const entry = cache.get(key);
  if (!entry) return null;
  if (Date.now() > entry.expiresAt) {
    cacheBytes -= entry.bytes;
    cache.delete(key);
    return null;
  }
  // Refresh insertion order (most recently used at the end)
  cache.delete(key);
  cache.set(key, entry);
  return entry.data;
}

function setCache(key: string, data: string): void {
  const bytes = Buffer.byteLength(data, 'utf8');
  const existing = cache.get(key);
  if (existing) {
    cacheBytes -= existing.bytes;
    cache.delete(key);
  }
  while (cache.size > 0 && (cache.size >= FEED_CACHE_MAX_ENTRIES || cacheBytes + bytes > FEED_CACHE_MAX_BYTES)) {
    const oldest = cache.keys().next().value as string;
    const evicted = cache.get(oldest)!;
    cacheBytes -= evicted.bytes;
    cache.delete(oldest);
  }
  // A single feed larger than the budget is not cached
  if (bytes > FEED_CACHE_MAX_BYTES) return;
  cache.set(key, { data, expiresAt: Date.now() + CACHE_TTL_MS, bytes });
  cacheBytes += bytes;
}

/**
 * Invalidate feed cache for an organization
 */
export function invalidateFeedCache(organizationId: string): void {
  for (const key of [...cache.keys()]) {
    if (key.startsWith(`feed:${organizationId}:`)) {
      const entry = cache.get(key);
      if (entry) cacheBytes -= entry.bytes;
      cache.delete(key);
    }
  }
}

/** Tests: wipe the cache. */
export function resetFeedCacheForTests(): void {
  cache.clear();
  cacheBytes = 0;
}

export class FeedsService {
  private xmlBuilder: XMLBuilder;

  constructor() {
    this.xmlBuilder = new XMLBuilder({
      ignoreAttributes: false,
      format: true,
      suppressEmptyNode: true,
      attributeNamePrefix: '@_',
      // XML needs attribute values: isPermaLink="true", not a bare isPermaLink
      suppressBooleanAttributes: false,
    });
  }

  /**
   * Generate RSS 2.0 feed
   */
  async getRssFeed(organizationId: string, options: FeedOptions): Promise<string> {
    const cacheKey = `feed:${organizationId}:rss:${JSON.stringify(options)}`;
    const cached = getCached(cacheKey);
    if (cached) return cached;

    const org = await this.getOrganizationWithSettings(organizationId);
    const posts = await this.getPosts(organizationId, options, org.settings.posts_per_feed);

    const feed = this.buildRssFeed(org, posts);
    setCache(cacheKey, feed);
    return feed;
  }

  /**
   * Generate Atom 1.0 feed
   */
  async getAtomFeed(organizationId: string, options: FeedOptions): Promise<string> {
    const cacheKey = `feed:${organizationId}:atom:${JSON.stringify(options)}`;
    const cached = getCached(cacheKey);
    if (cached) return cached;

    const org = await this.getOrganizationWithSettings(organizationId);
    const posts = await this.getPosts(organizationId, options, org.settings.posts_per_feed);

    const feed = this.buildAtomFeed(org, posts);
    setCache(cacheKey, feed);
    return feed;
  }

  /**
   * Generate XML Sitemap
   */
  async getSitemap(organizationId: string, options: FeedOptions): Promise<string> {
    const cacheKey = `feed:${organizationId}:sitemap:${JSON.stringify(options)}`;
    const cached = getCached(cacheKey);
    if (cached) return cached;

    const org = await this.getOrganizationWithSettings(organizationId);
    const posts = await this.getPosts(organizationId, options, org.settings.posts_per_feed);

    const sitemap = this.buildSitemap(org, posts);
    setCache(cacheKey, sitemap);
    return sitemap;
  }

  /**
   * Get organization with parsed feed settings
   */
  private async getOrganizationWithSettings(organizationId: string): Promise<FeedOrganization> {
    const org = await prisma.organization.findUnique({
      where: { id: organizationId },
    });

    if (!org) {
      throw new Error('Organization not found');
    }

    return {
      id: org.id,
      name: org.name,
      settings: parseFeedSettings(org.settings),
    };
  }

  /**
   * Get published posts for feeds
   */
  private async getPosts(
    organizationId: string,
    options: FeedOptions,
    limit: number
  ): Promise<FeedPost[]> {
    // Get organization locale settings for fallback
    const localeSettings = await localizationService.getLocaleSettings(organizationId);
    const requestedLocale = options.locale ?? localeSettings.default_locale;
    const defaultLocale = localeSettings.default_locale;

    // Fetch versions for both requested locale and default (for fallback)
    const localesToFetch = requestedLocale !== defaultLocale ? [requestedLocale, defaultLocale] : [requestedLocale];

    const where: Record<string, unknown> = {
      organizationId,
      status: 'PUBLISHED',
      deletedAt: null,
      // Spec 073: feeds are written for anyone and cached; a restricted post is never in one, whoever asks
      ...PUBLIC_ONLY,
    };

    if (options.categorySlug) {
      where.categories = { some: { category: { slug: options.categorySlug } } };
    }

    if (options.tagSlug) {
      where.tags = { some: { tag: { slug: options.tagSlug } } };
    }

    const posts = await prisma.post.findMany({
      where,
      include: {
        author: true,
        versions: {
          where: { isDraft: false, locale: { in: localesToFetch } },
          orderBy: { createdAt: 'desc' },
        },
        categories: {
          include: { category: true },
        },
      },
      orderBy: { publishedAt: 'desc' },
      take: limit,
    });

    return posts
      .map((post) => {
        // Find version with locale fallback
        const requestedVersion = post.versions.find(v => v.locale === requestedLocale);
        const fallbackVersion = post.versions.find(v => v.locale === defaultLocale);
        const version = requestedVersion ?? fallbackVersion;

        if (!version) return null;

        return {
          id: post.id,
          slug: post.slug,
          title: version.title,
          body: version.body,
          summary: version.summary,
          publishedAt: post.publishedAt!,
          updatedAt: post.updatedAt,
          author: {
            email: post.author.email,
            firstName: post.author.firstName,
            lastName: post.author.lastName,
          },
          categories: post.categories.map((pc) => ({
            name: pc.category.name,
            slug: pc.category.slug,
          })),
        };
      })
      .filter((post): post is FeedPost => post !== null);
  }

  /**
   * Build RSS 2.0 feed XML
   */
  private buildRssFeed(org: FeedOrganization, posts: FeedPost[]): string {
    const { settings } = org;
    const title = settings.blog_title || `${org.name} Blog`;
    const baseUrl = settings.blog_base_url || '';

    const items = posts.map((post) => {
      const postUrl = `${baseUrl}${settings.post_url_pattern.replace('{slug}', post.slug)}`;
      const description = post.summary || truncateText(post.body, 300);
      const authorName = `${post.author.firstName} ${post.author.lastName}`.trim();

      const item: Record<string, unknown> = {
        title: post.title,
        link: postUrl,
        description,
        // RSS <author> has to be an email address; the name goes in dc:creator and no address is published
        'dc:creator': authorName,
        guid: {
          '#text': postUrl,
          '@_isPermaLink': 'true',
        },
        pubDate: formatRfc822Date(post.publishedAt),
      };

      // Add categories
      if (post.categories.length > 0) {
        item.category = post.categories.map((c) => c.name);
      }

      return item;
    });

    const lastBuildDate = posts[0]?.publishedAt ?? new Date();

    const rssObject = {
      '?xml': { '@_version': '1.0', '@_encoding': 'UTF-8' },
      rss: {
        '@_version': '2.0',
        '@_xmlns:atom': 'http://www.w3.org/2005/Atom',
        '@_xmlns:dc': 'http://purl.org/dc/elements/1.1/',
        channel: {
          title,
          link: baseUrl,
          description: settings.blog_description || `Latest posts from ${title}`,
          language: 'en-us',
          lastBuildDate: formatRfc822Date(lastBuildDate),
          'atom:link': {
            '@_href': `${baseUrl}/feed/rss`,
            '@_rel': 'self',
            '@_type': 'application/rss+xml',
          },
          item: items,
        },
      },
    };

    return this.xmlBuilder.build(rssObject);
  }

  /**
   * Build Atom 1.0 feed XML
   */
  private buildAtomFeed(org: FeedOrganization, posts: FeedPost[]): string {
    const { settings } = org;
    const title = settings.blog_title || `${org.name} Blog`;
    const baseUrl = settings.blog_base_url || '';

    const entries = posts.map((post) => {
      const postUrl = `${baseUrl}${settings.post_url_pattern.replace('{slug}', post.slug)}`;

      const entry: Record<string, unknown> = {
        title: post.title,
        link: {
          '@_href': postUrl,
        },
        id: `urn:uuid:${post.id}`,
        updated: formatIso8601Date(post.updatedAt),
        published: formatIso8601Date(post.publishedAt),
        author: {
          name: `${post.author.firstName} ${post.author.lastName}`.trim(),
        },
        summary: {
          '@_type': 'text',
          '#text': post.summary || truncateText(post.body, 300),
        },
      };

      // Add categories
      if (post.categories.length > 0) {
        entry.category = post.categories.map((c) => ({
          '@_term': c.slug,
          '@_label': c.name,
        }));
      }

      // Include full content if enabled
      if (settings.include_full_content) {
        entry.content = {
          '@_type': 'html',
          '#text': sanitizeFeedHtml(post.body),
        };
      }

      return entry;
    });

    const updated = posts[0]?.updatedAt ?? new Date();

    const atomObject = {
      '?xml': { '@_version': '1.0', '@_encoding': 'UTF-8' },
      feed: {
        '@_xmlns': 'http://www.w3.org/2005/Atom',
        title,
        subtitle: settings.blog_description || `Latest posts from ${title}`,
        link: [
          { '@_href': baseUrl },
          { '@_href': `${baseUrl}/feed/atom`, '@_rel': 'self' },
        ],
        id: `urn:uuid:${org.id}-blog`,
        updated: formatIso8601Date(updated),
        entry: entries,
      },
    };

    return this.xmlBuilder.build(atomObject);
  }

  /**
   * Build XML Sitemap
   */
  private buildSitemap(org: FeedOrganization, posts: FeedPost[]): string {
    const baseUrl = org.settings.blog_base_url || '';

    const urls = posts.map((post) => ({
      loc: `${baseUrl}${org.settings.post_url_pattern.replace('{slug}', post.slug)}`,
      lastmod: formatSitemapDate(post.updatedAt),
      changefreq: calculateChangeFreq(post.publishedAt, post.updatedAt),
      priority: calculatePriority(post.publishedAt).toFixed(1),
    }));

    const sitemapObject = {
      '?xml': { '@_version': '1.0', '@_encoding': 'UTF-8' },
      urlset: {
        '@_xmlns': 'http://www.sitemaps.org/schemas/sitemap/0.9',
        url: urls,
      },
    };

    return this.xmlBuilder.build(sitemapObject);
  }
}
