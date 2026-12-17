# 009 - Feeds API

## Dependencies
- 001-project-setup-architecture
- 002-database-schema
- 003-authentication
- 006-blog-posts-api

## Overview
Implement XML feeds for content syndication and SEO: RSS 2.0, Atom 1.0, and XML Sitemap. These feeds enable content distribution, feed reader support, and search engine discovery.

## API Endpoints

All feed endpoints require READ token authentication.

```
GET /v2/feeds/rss/           RSS 2.0 feed
GET /v2/feeds/atom/          Atom 1.0 feed
GET /v2/feeds/sitemap/       XML Sitemap
```

## RSS 2.0 Feed

### Request

`GET /v2/feeds/rss/?category_slug=news&tag_slug=featured`

**Query Parameters**:
| Param | Type | Description |
|-------|------|-------------|
| category_slug | string | Filter by category |
| tag_slug | string | Filter by tag |

### Response

**Content-Type**: `application/rss+xml`

```xml
<?xml version="1.0" encoding="UTF-8"?>
<rss version="2.0" xmlns:atom="http://www.w3.org/2005/Atom">
  <channel>
    <title>My Blog</title>
    <link>https://example.com/blog</link>
    <description>Latest posts from My Blog</description>
    <language>en-us</language>
    <lastBuildDate>Sat, 20 Jan 2024 15:30:00 GMT</lastBuildDate>
    <atom:link href="https://api.example.com/v2/feeds/rss/" rel="self" type="application/rss+xml"/>

    <item>
      <title>Introducing Our New Feature</title>
      <link>https://example.com/blog/introducing-our-new-feature</link>
      <description>We're excited to announce our latest feature that will transform how you work...</description>
      <author>jane@example.com (Jane Smith)</author>
      <category>Product Updates</category>
      <guid isPermaLink="true">https://example.com/blog/introducing-our-new-feature</guid>
      <pubDate>Mon, 15 Jan 2024 09:00:00 GMT</pubDate>
    </item>

    <item>
      <title>Year in Review 2023</title>
      <link>https://example.com/blog/year-in-review-2023</link>
      <description>As we close out 2023, let's look back at everything we accomplished...</description>
      <author>john@example.com (John Doe)</author>
      <category>Company News</category>
      <guid isPermaLink="true">https://example.com/blog/year-in-review-2023</guid>
      <pubDate>Fri, 29 Dec 2023 12:00:00 GMT</pubDate>
    </item>
  </channel>
</rss>
```

### RSS Elements

| Element | Source |
|---------|--------|
| `<title>` | Organization name + " Blog" |
| `<link>` | Organization blog URL (from settings) |
| `<description>` | Organization description |
| `<item><title>` | Post title |
| `<item><link>` | Post URL (base URL + slug) |
| `<item><description>` | Post summary (or truncated body) |
| `<item><author>` | Author email + name |
| `<item><category>` | Post categories |
| `<item><pubDate>` | Publication date (RFC 822) |

## Atom 1.0 Feed

### Request

`GET /v2/feeds/atom/?category_slug=news`

### Response

**Content-Type**: `application/atom+xml`

```xml
<?xml version="1.0" encoding="UTF-8"?>
<feed xmlns="http://www.w3.org/2005/Atom">
  <title>My Blog</title>
  <subtitle>Latest posts from My Blog</subtitle>
  <link href="https://example.com/blog"/>
  <link href="https://api.example.com/v2/feeds/atom/" rel="self"/>
  <id>urn:uuid:org-123-blog</id>
  <updated>2024-01-20T15:30:00Z</updated>

  <entry>
    <title>Introducing Our New Feature</title>
    <link href="https://example.com/blog/introducing-our-new-feature"/>
    <id>urn:uuid:post-abc123</id>
    <updated>2024-01-16T14:30:00Z</updated>
    <published>2024-01-15T09:00:00Z</published>
    <author>
      <name>Jane Smith</name>
      <email>jane@example.com</email>
    </author>
    <category term="product-updates" label="Product Updates"/>
    <summary type="text">We're excited to announce our latest feature...</summary>
    <content type="html">
      &lt;p&gt;Full HTML content of the post...&lt;/p&gt;
    </content>
  </entry>
</feed>
```

### Atom Elements

| Element | Source |
|---------|--------|
| `<title>` | Organization name + " Blog" |
| `<subtitle>` | Organization description |
| `<id>` | URN based on org ID |
| `<updated>` | Most recent post update (ISO 8601) |
| `<entry><id>` | URN based on post ID |
| `<entry><updated>` | Post update date |
| `<entry><published>` | Post publish date |
| `<entry><content>` | Full HTML content |

## XML Sitemap

### Request

`GET /v2/feeds/sitemap/?category_slug=tutorials`

### Response

**Content-Type**: `application/xml`

```xml
<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
  <url>
    <loc>https://example.com/blog/introducing-our-new-feature</loc>
    <lastmod>2024-01-16</lastmod>
    <changefreq>monthly</changefreq>
    <priority>0.8</priority>
  </url>
  <url>
    <loc>https://example.com/blog/year-in-review-2023</loc>
    <lastmod>2023-12-29</lastmod>
    <changefreq>yearly</changefreq>
    <priority>0.6</priority>
  </url>
</urlset>
```

### Sitemap Elements

| Element | Value |
|---------|-------|
| `<loc>` | Post URL |
| `<lastmod>` | Last update date (YYYY-MM-DD) |
| `<changefreq>` | Based on post age and updates |
| `<priority>` | Based on recency (newer = higher) |

### Priority Calculation

```typescript
function calculatePriority(publishedAt: Date): number {
  const ageInDays = (Date.now() - publishedAt.getTime()) / (1000 * 60 * 60 * 24);

  if (ageInDays < 7) return 1.0;
  if (ageInDays < 30) return 0.8;
  if (ageInDays < 90) return 0.6;
  if (ageInDays < 365) return 0.4;
  return 0.2;
}
```

### Change Frequency

```typescript
function calculateChangeFreq(publishedAt: Date, updatedAt: Date): string {
  const ageInDays = (Date.now() - publishedAt.getTime()) / (1000 * 60 * 60 * 24);
  const wasUpdated = updatedAt.getTime() > publishedAt.getTime();

  if (ageInDays < 7) return 'daily';
  if (ageInDays < 30) return wasUpdated ? 'weekly' : 'monthly';
  if (ageInDays < 365) return 'monthly';
  return 'yearly';
}
```

## Organization Settings

Feed configuration stored in organization settings:

```typescript
interface FeedSettings {
  blog_base_url: string;       // https://example.com/blog
  blog_title?: string;         // Override org name
  blog_description?: string;   // Feed description
  posts_per_feed: number;      // Default 20, max 100
  include_full_content: boolean; // Include body in Atom
}
```

## Service Implementation

```typescript
// src/modules/feeds/feeds.service.ts

export class FeedsService {
  async getRssFeed(
    orgId: string,
    options: FeedOptions
  ): Promise<string> {
    const org = await this.getOrgWithSettings(orgId);
    const posts = await this.getPosts(orgId, options);

    return this.buildRssFeed(org, posts);
  }

  async getAtomFeed(
    orgId: string,
    options: FeedOptions
  ): Promise<string> {
    const org = await this.getOrgWithSettings(orgId);
    const posts = await this.getPosts(orgId, options);

    return this.buildAtomFeed(org, posts);
  }

  async getSitemap(
    orgId: string,
    options: FeedOptions
  ): Promise<string> {
    const org = await this.getOrgWithSettings(orgId);
    const posts = await this.getPosts(orgId, options);

    return this.buildSitemap(org, posts);
  }

  private buildRssFeed(org: Organization, posts: Post[]): string {
    const builder = new XMLBuilder({
      ignoreAttributes: false,
      format: true,
    });

    return builder.build({
      '?xml': { '@_version': '1.0', '@_encoding': 'UTF-8' },
      rss: {
        '@_version': '2.0',
        '@_xmlns:atom': 'http://www.w3.org/2005/Atom',
        channel: {
          title: org.settings.blog_title || `${org.name} Blog`,
          link: org.settings.blog_base_url,
          description: org.settings.blog_description || '',
          language: 'en-us',
          lastBuildDate: new Date().toUTCString(),
          item: posts.map(post => ({
            title: post.title,
            link: `${org.settings.blog_base_url}/${post.slug}`,
            description: post.summary || truncate(post.body, 300),
            author: `${post.author.email} (${post.author.firstName} ${post.author.lastName})`,
            category: post.categories.map(c => c.name),
            guid: {
              '#text': `${org.settings.blog_base_url}/${post.slug}`,
              '@_isPermaLink': 'true',
            },
            pubDate: post.publishedAt.toUTCString(),
          })),
        },
      },
    });
  }
}
```

## Caching

Feeds are cached for performance:

```typescript
// Cache key: feed:{orgId}:{type}:{filters}
// TTL: 5 minutes (configurable)

const cacheKey = `feed:${orgId}:rss:${JSON.stringify(options)}`;
const cached = await redis.get(cacheKey);

if (cached) {
  return cached;
}

const feed = await feedsService.getRssFeed(orgId, options);
await redis.setex(cacheKey, 300, feed);

return feed;
```

Cache invalidation on post publish/update/delete.

## Response Headers

```typescript
reply
  .header('Content-Type', 'application/rss+xml; charset=utf-8')
  .header('Cache-Control', 'public, max-age=300')
  .send(feed);
```

## Deliverables

1. RSS feed generation
2. Atom feed generation
3. Sitemap generation
4. Category/tag filtering
5. XML builder configuration
6. Caching layer
7. Feed settings in organization
8. Test suite

## Acceptance Criteria

- [ ] RSS feed validates against RSS 2.0 spec
- [ ] Atom feed validates against Atom 1.0 spec
- [ ] Sitemap validates against sitemap.org protocol
- [ ] Category filter returns only matching posts
- [ ] Tag filter returns only matching posts
- [ ] Only published posts included
- [ ] Dates formatted correctly per spec
- [ ] Feed cached for 5 minutes
- [ ] Cache invalidated on content changes
- [ ] Priority calculated based on post age
- [ ] Full content optionally included in Atom
