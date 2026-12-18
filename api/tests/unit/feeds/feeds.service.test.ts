import { describe, it, expect, vi, beforeEach } from 'vitest';

// Mock localization service
vi.mock('../../../src/modules/localization/localization.service.js', () => ({
  localizationService: {
    getLocaleSettings: vi.fn().mockResolvedValue({
      locales: ['en'],
      default_locale: 'en',
    }),
  },
}));

// Mock prisma
vi.mock('../../../src/shared/database/client.js', () => ({
  prisma: {
    organization: {
      findUnique: vi.fn(),
    },
    post: {
      findMany: vi.fn(),
    },
  },
}));

import { prisma } from '../../../src/shared/database/client.js';
import { FeedsService } from '../../../src/modules/feeds/feeds.service.js';
import {
  calculatePriority,
  calculateChangeFreq,
  truncateText,
  formatRfc822Date,
  formatIso8601Date,
  formatSitemapDate,
  parseFeedSettings,
} from '../../../src/modules/feeds/feeds.types.js';

describe('FeedsService', () => {
  let service: FeedsService;
  const orgId = 'org-1';

  beforeEach(() => {
    vi.clearAllMocks();
    service = new FeedsService();
  });

  const mockOrganization = {
    id: 'org-1',
    name: 'Test Organization',
    slug: 'test-org',
    settings: {
      blog_base_url: 'https://example.com/blog',
      blog_title: 'Test Blog',
      blog_description: 'A test blog',
      posts_per_feed: 20,
      include_full_content: true,
    },
  };

  const mockPosts = [
    {
      id: 'post-1',
      slug: 'first-post',
      status: 'PUBLISHED',
      publishedAt: new Date('2024-01-15T09:00:00Z'),
      updatedAt: new Date('2024-01-16T10:00:00Z'),
      author: {
        email: 'jane@example.com',
        firstName: 'Jane',
        lastName: 'Smith',
      },
      versions: [
        {
          locale: 'en',
          title: 'First Post Title',
          body: '<p>This is the first post content.</p>',
          summary: 'First post summary',
          isDraft: false,
        },
      ],
      categories: [
        { category: { name: 'Technology', slug: 'technology' } },
      ],
    },
    {
      id: 'post-2',
      slug: 'second-post',
      status: 'PUBLISHED',
      publishedAt: new Date('2024-01-10T12:00:00Z'),
      updatedAt: new Date('2024-01-10T12:00:00Z'),
      author: {
        email: 'john@example.com',
        firstName: 'John',
        lastName: 'Doe',
      },
      versions: [
        {
          locale: 'en',
          title: 'Second Post Title',
          body: '<p>This is the second post content.</p>',
          summary: null,
          isDraft: false,
        },
      ],
      categories: [],
    },
  ];

  describe('getRssFeed', () => {
    it('generates valid RSS 2.0 feed', async () => {
      vi.mocked(prisma.organization.findUnique).mockResolvedValue(mockOrganization as never);
      vi.mocked(prisma.post.findMany).mockResolvedValue(mockPosts as never);

      const feed = await service.getRssFeed(orgId, {});

      expect(feed).toContain('<?xml version="1.0" encoding="UTF-8"?>');
      expect(feed).toContain('<rss version="2.0"');
      expect(feed).toContain('<channel>');
      expect(feed).toContain('<title>Test Blog</title>');
      expect(feed).toContain('<link>https://example.com/blog</link>');
      expect(feed).toContain('<item>');
      expect(feed).toContain('<title>First Post Title</title>');
      expect(feed).toContain('<dc:creator>Jane Smith</dc:creator>');
      expect(feed).toContain('<category>Technology</category>');
    });

    it('filters posts by category', async () => {
      vi.mocked(prisma.organization.findUnique).mockResolvedValue(mockOrganization as never);
      vi.mocked(prisma.post.findMany).mockResolvedValue([mockPosts[0]] as never);

      await service.getRssFeed(orgId, { categorySlug: 'technology' });

      expect(prisma.post.findMany).toHaveBeenCalledWith(
        expect.objectContaining({
          where: expect.objectContaining({
            categories: { some: { category: { slug: 'technology' } } },
          }),
        })
      );
    });

    it('filters posts by tag', async () => {
      vi.mocked(prisma.organization.findUnique).mockResolvedValue(mockOrganization as never);
      vi.mocked(prisma.post.findMany).mockResolvedValue([] as never);

      await service.getRssFeed(orgId, { tagSlug: 'featured' });

      expect(prisma.post.findMany).toHaveBeenCalledWith(
        expect.objectContaining({
          where: expect.objectContaining({
            tags: { some: { tag: { slug: 'featured' } } },
          }),
        })
      );
    });
  });

  describe('RSS authors', () => {
    it('names the author without publishing an email address', async () => {
      vi.mocked(prisma.organization.findUnique).mockResolvedValue(mockOrganization as never);
      vi.mocked(prisma.post.findMany).mockResolvedValue(mockPosts as never);

      const feed = await service.getRssFeed(orgId, {});

      expect(feed).toContain('<dc:creator>Jane Smith</dc:creator>');
      expect(feed).toContain('xmlns:dc="http://purl.org/dc/elements/1.1/"');
      for (const leaked of ['jane@example.com', 'john@example.com', 'noreply@example.com', '<author>']) expect(feed).not.toContain(leaked);
    });
  });

  describe('getAtomFeed', () => {
    it('generates valid Atom 1.0 feed', async () => {
      vi.mocked(prisma.organization.findUnique).mockResolvedValue(mockOrganization as never);
      vi.mocked(prisma.post.findMany).mockResolvedValue(mockPosts as never);

      const feed = await service.getAtomFeed(orgId, {});

      expect(feed).toContain('<?xml version="1.0" encoding="UTF-8"?>');
      expect(feed).toContain('<feed xmlns="http://www.w3.org/2005/Atom">');
      expect(feed).toContain('<title>Test Blog</title>');
      expect(feed).toContain('<entry>');
      expect(feed).toContain('<id>urn:uuid:post-1</id>');
      expect(feed).toContain('<name>Jane Smith</name>');
      // Author emails are not published
      expect(feed).not.toContain('jane@example.com');
      expect(feed).not.toContain('<email>');
    });

    it('includes full content when enabled', async () => {
      vi.mocked(prisma.organization.findUnique).mockResolvedValue(mockOrganization as never);
      vi.mocked(prisma.post.findMany).mockResolvedValue(mockPosts as never);

      const feed = await service.getAtomFeed(orgId, {});

      expect(feed).toContain('<content type="html">');
      expect(feed).toContain('This is the first post content.');
    });

it('sanitises the post HTML it carries, as the sites do when they render it', async () => {
      const hostile = [{ ...mockPosts[0], versions: [{ ...mockPosts[0]!.versions[0], body: '<p onclick="steal()">Hello <strong>there</strong></p><script>alert(1)</script><img src="x" onerror="alert(2)"><a href="javascript:alert(3)">link</a><a href="https://example.com/ok">ok</a><iframe src="https://evil.example"></iframe><style>p{}</style>' }] }];
      vi.mocked(prisma.organization.findUnique).mockResolvedValue(mockOrganization as never);
      vi.mocked(prisma.post.findMany).mockResolvedValue(hostile as never);

      // Its own query, so the module's feed cache does not answer with another test's feed
      const feed = await service.getAtomFeed(orgId, { tag_slug: 'sanitise-test' });

      expect(feed).toContain('<content type="html">');
      expect(feed).toContain('Hello');
      expect(feed).toContain('strong');
      expect(feed).toContain('https://example.com/ok');
      for (const bad of ['script', 'onclick', 'onerror', 'javascript:', 'iframe', 'steal()', 'alert(', '<style', 'style&gt;']) expect(feed).not.toContain(bad);
    });

        it('includes category elements', async () => {
      vi.mocked(prisma.organization.findUnique).mockResolvedValue(mockOrganization as never);
      vi.mocked(prisma.post.findMany).mockResolvedValue(mockPosts as never);

      const feed = await service.getAtomFeed(orgId, {});

      expect(feed).toContain('term="technology"');
      expect(feed).toContain('label="Technology"');
    });
  });

  describe('getSitemap', () => {
    it('generates valid XML sitemap', async () => {
      vi.mocked(prisma.organization.findUnique).mockResolvedValue(mockOrganization as never);
      vi.mocked(prisma.post.findMany).mockResolvedValue(mockPosts as never);

      const sitemap = await service.getSitemap(orgId, {});

      expect(sitemap).toContain('<?xml version="1.0" encoding="UTF-8"?>');
      expect(sitemap).toContain('<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">');
      expect(sitemap).toContain('<url>');
      expect(sitemap).toContain('<loc>https://example.com/blog/first-post</loc>');
      expect(sitemap).toContain('<lastmod>2024-01-16</lastmod>');
      expect(sitemap).toContain('<changefreq>');
      expect(sitemap).toContain('<priority>');
    });
  });
});

describe('Feed Types Utilities', () => {
  describe('calculatePriority', () => {
    it('returns 1.0 for posts less than 7 days old', () => {
      const recent = new Date(Date.now() - 3 * 24 * 60 * 60 * 1000); // 3 days ago
      expect(calculatePriority(recent)).toBe(1.0);
    });

    it('returns 0.8 for posts 7-30 days old', () => {
      const twoWeeksAgo = new Date(Date.now() - 14 * 24 * 60 * 60 * 1000);
      expect(calculatePriority(twoWeeksAgo)).toBe(0.8);
    });

    it('returns 0.6 for posts 30-90 days old', () => {
      const twoMonthsAgo = new Date(Date.now() - 60 * 24 * 60 * 60 * 1000);
      expect(calculatePriority(twoMonthsAgo)).toBe(0.6);
    });

    it('returns 0.4 for posts 90-365 days old', () => {
      const sixMonthsAgo = new Date(Date.now() - 180 * 24 * 60 * 60 * 1000);
      expect(calculatePriority(sixMonthsAgo)).toBe(0.4);
    });

    it('returns 0.2 for posts over 365 days old', () => {
      const twoYearsAgo = new Date(Date.now() - 730 * 24 * 60 * 60 * 1000);
      expect(calculatePriority(twoYearsAgo)).toBe(0.2);
    });
  });

  describe('calculateChangeFreq', () => {
    it('returns daily for posts less than 7 days old', () => {
      const recent = new Date(Date.now() - 3 * 24 * 60 * 60 * 1000);
      expect(calculateChangeFreq(recent, recent)).toBe('daily');
    });

    it('returns weekly for updated posts 7-30 days old', () => {
      const twoWeeksAgo = new Date(Date.now() - 14 * 24 * 60 * 60 * 1000);
      const updated = new Date(Date.now() - 7 * 24 * 60 * 60 * 1000);
      expect(calculateChangeFreq(twoWeeksAgo, updated)).toBe('weekly');
    });

    it('returns monthly for non-updated posts 7-30 days old', () => {
      const twoWeeksAgo = new Date(Date.now() - 14 * 24 * 60 * 60 * 1000);
      expect(calculateChangeFreq(twoWeeksAgo, twoWeeksAgo)).toBe('monthly');
    });

    it('returns monthly for posts 30-365 days old', () => {
      const sixMonthsAgo = new Date(Date.now() - 180 * 24 * 60 * 60 * 1000);
      expect(calculateChangeFreq(sixMonthsAgo, sixMonthsAgo)).toBe('monthly');
    });

    it('returns yearly for posts over 365 days old', () => {
      const twoYearsAgo = new Date(Date.now() - 730 * 24 * 60 * 60 * 1000);
      expect(calculateChangeFreq(twoYearsAgo, twoYearsAgo)).toBe('yearly');
    });
  });

  describe('truncateText', () => {
    it('returns text unchanged if shorter than max length', () => {
      expect(truncateText('Short text', 100)).toBe('Short text');
    });

    it('truncates text and adds ellipsis', () => {
      const longText = 'This is a very long text that needs to be truncated at some point';
      const result = truncateText(longText, 30);
      expect(result.length).toBeLessThanOrEqual(33); // 30 + "..."
      expect(result).toContain('...');
    });

    it('removes HTML tags before truncating', () => {
      const htmlText = '<p>This is <strong>bold</strong> text</p>';
      const result = truncateText(htmlText, 50);
      expect(result).not.toContain('<');
      expect(result).not.toContain('>');
    });
  });

  describe('date formatting', () => {
    const testDate = new Date('2024-01-15T09:30:00Z');

    it('formatRfc822Date returns RFC 822 format', () => {
      const result = formatRfc822Date(testDate);
      expect(result).toMatch(/Mon, 15 Jan 2024 09:30:00 GMT/);
    });

    it('formatIso8601Date returns ISO 8601 format', () => {
      const result = formatIso8601Date(testDate);
      expect(result).toBe('2024-01-15T09:30:00.000Z');
    });

    it('formatSitemapDate returns YYYY-MM-DD format', () => {
      const result = formatSitemapDate(testDate);
      expect(result).toBe('2024-01-15');
    });
  });

  describe('parseFeedSettings', () => {
    it('returns defaults for null input', () => {
      const result = parseFeedSettings(null);
      expect(result.blog_base_url).toBe('');
      expect(result.posts_per_feed).toBe(20);
      expect(result.include_full_content).toBe(true);
    });

    it('parses valid settings object', () => {
      const result = parseFeedSettings({
        blog_base_url: 'https://example.com',
        blog_title: 'My Blog',
        posts_per_feed: 50,
      });
      expect(result.blog_base_url).toBe('https://example.com');
      expect(result.blog_title).toBe('My Blog');
      expect(result.posts_per_feed).toBe(50);
    });

    it('clamps posts_per_feed between 1 and 100', () => {
      expect(parseFeedSettings({ posts_per_feed: 0 }).posts_per_feed).toBe(1);
      expect(parseFeedSettings({ posts_per_feed: 200 }).posts_per_feed).toBe(100);
    });
  });
});
