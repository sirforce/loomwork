import { describe, it, expect, beforeAll, afterAll, vi, beforeEach } from 'vitest';
import request from 'supertest';
import type { FastifyInstance } from 'fastify';
import { buildApp } from '../../../src/app.js';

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
    apiToken: {
      findUnique: vi.fn(),
      update: vi.fn(),
    },
    organization: {
      findUnique: vi.fn(),
    },
    post: {
      findMany: vi.fn(),
    },
  },
}));

import { prisma } from '../../../src/shared/database/client.js';
import { hashToken } from '../../../src/shared/auth/token.js';
import { invalidateFeedCache } from '../../../src/modules/feeds/feeds.service.js';

describe('Feeds Routes', () => {
  let app: FastifyInstance;
  const testToken = 'cms_read_12345678901234567890123456789012';
  const hashedToken = hashToken(testToken);

  const mockOrganization = {
    id: 'org-1',
    name: 'Test Organization',
    slug: 'test-org',
    settings: {
      blog_base_url: 'https://example.com/blog',
      blog_title: 'Test Blog',
      blog_description: 'A test blog for feeds',
      posts_per_feed: 20,
      include_full_content: true,
    },
  };

  const mockApiToken = {
    id: 'token-1',
    name: 'Test Token',
    token: hashedToken,
    tokenPrefix: 'cms_read_tes',
    type: 'READ',
    organizationId: 'org-1',
    lastUsedAt: null,
    expiresAt: null,
    organization: mockOrganization,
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
  ];

  beforeAll(async () => {
    app = await buildApp({ logger: false });
    await app.ready();
  });

  afterAll(async () => {
    await app.close();
  });

  beforeEach(() => {
    vi.clearAllMocks();
    // Clear the feed cache between tests
    invalidateFeedCache('org-1');
    // Set up default mocks
    vi.mocked(prisma.apiToken.findUnique).mockResolvedValue(mockApiToken as never);
    vi.mocked(prisma.apiToken.update).mockResolvedValue(mockApiToken as never);
    vi.mocked(prisma.organization.findUnique).mockResolvedValue(mockOrganization as never);
    vi.mocked(prisma.post.findMany).mockResolvedValue(mockPosts as never);
  });

  describe('GET /v2/feeds/rss/', () => {
    it('returns RSS 2.0 feed with correct content type', async () => {
      const response = await request(app.server)
        .get(`/v2/feeds/rss/?auth_token=${testToken}`)
        .expect(200);

      expect(response.headers['content-type']).toContain('application/rss+xml');
      expect(response.headers['cache-control']).toContain('max-age=300');
      expect(response.text).toContain('<?xml version="1.0" encoding="UTF-8"?>');
      expect(response.text).toContain('<rss version="2.0"');
      expect(response.text).toContain('<title>Test Blog</title>');
    });

    it('includes post items in the feed', async () => {
      const response = await request(app.server)
        .get(`/v2/feeds/rss/?auth_token=${testToken}`)
        .expect(200);

      expect(response.text).toContain('<item>');
      expect(response.text).toContain('First Post Title');
      expect(response.text).toContain('<dc:creator>Jane Smith</dc:creator>');
      expect(response.text).not.toContain('jane@example.com');
    });

    it('filters by category slug', async () => {
      await request(app.server)
        .get(`/v2/feeds/rss/?auth_token=${testToken}&category_slug=technology`)
        .expect(200);

      expect(prisma.post.findMany).toHaveBeenCalledWith(
        expect.objectContaining({
          where: expect.objectContaining({
            categories: { some: { category: { slug: 'technology' } } },
          }),
        })
      );
    });

    it('filters by tag slug', async () => {
      await request(app.server)
        .get(`/v2/feeds/rss/?auth_token=${testToken}&tag_slug=featured`)
        .expect(200);

      expect(prisma.post.findMany).toHaveBeenCalledWith(
        expect.objectContaining({
          where: expect.objectContaining({
            tags: { some: { tag: { slug: 'featured' } } },
          }),
        })
      );
    });

    it('requires authentication', async () => {
      const response = await request(app.server)
        .get('/v2/feeds/rss/')
        .expect(401);

      expect(response.body.code).toBe('INVALID_TOKEN');
    });
  });

  describe('GET /v2/feeds/atom/', () => {
    it('returns Atom 1.0 feed with correct content type', async () => {
      const response = await request(app.server)
        .get(`/v2/feeds/atom/?auth_token=${testToken}`)
        .expect(200);

      expect(response.headers['content-type']).toContain('application/atom+xml');
      expect(response.headers['cache-control']).toContain('max-age=300');
      expect(response.text).toContain('<?xml version="1.0" encoding="UTF-8"?>');
      expect(response.text).toContain('<feed xmlns="http://www.w3.org/2005/Atom">');
    });

    it('includes entry elements with author info', async () => {
      const response = await request(app.server)
        .get(`/v2/feeds/atom/?auth_token=${testToken}`)
        .expect(200);

      expect(response.text).toContain('<entry>');
      expect(response.text).toContain('<name>Jane Smith</name>');
      expect(response.text).not.toContain('jane@example.com');
    });

    it('includes content element when include_full_content is true', async () => {
      const response = await request(app.server)
        .get(`/v2/feeds/atom/?auth_token=${testToken}`)
        .expect(200);

      expect(response.text).toContain('<content type="html">');
    });
  });

  describe('GET /v2/feeds/sitemap/', () => {
    it('returns XML sitemap with correct content type', async () => {
      const response = await request(app.server)
        .get(`/v2/feeds/sitemap/?auth_token=${testToken}`)
        .expect(200);

      expect(response.headers['content-type']).toContain('application/xml');
      expect(response.headers['cache-control']).toContain('max-age=300');
      expect(response.text).toContain('<?xml version="1.0" encoding="UTF-8"?>');
      expect(response.text).toContain('<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">');
    });

    it('includes url elements with required fields', async () => {
      const response = await request(app.server)
        .get(`/v2/feeds/sitemap/?auth_token=${testToken}`)
        .expect(200);

      expect(response.text).toContain('<url>');
      expect(response.text).toContain('<loc>https://example.com/blog/first-post</loc>');
      expect(response.text).toContain('<lastmod>');
      expect(response.text).toContain('<changefreq>');
      expect(response.text).toContain('<priority>');
    });
  });

  describe('Empty feeds', () => {
    it('returns valid empty RSS feed when no posts', async () => {
      vi.mocked(prisma.post.findMany).mockResolvedValue([]);

      const response = await request(app.server)
        .get(`/v2/feeds/rss/?auth_token=${testToken}`)
        .expect(200);

      expect(response.text).toContain('<rss version="2.0"');
      expect(response.text).toContain('<channel>');
      expect(response.text).not.toContain('<item>');
    });

    it('returns valid empty Atom feed when no posts', async () => {
      vi.mocked(prisma.post.findMany).mockResolvedValue([]);

      const response = await request(app.server)
        .get(`/v2/feeds/atom/?auth_token=${testToken}`)
        .expect(200);

      expect(response.text).toContain('<feed xmlns="http://www.w3.org/2005/Atom">');
      expect(response.text).not.toContain('<entry>');
    });

    it('returns valid empty sitemap when no posts', async () => {
      vi.mocked(prisma.post.findMany).mockResolvedValue([]);

      const response = await request(app.server)
        .get(`/v2/feeds/sitemap/?auth_token=${testToken}`)
        .expect(200);

      expect(response.text).toContain('xmlns="http://www.sitemaps.org/schemas/sitemap/0.9"');
      expect(response.text).not.toContain('<loc>');
    });
  });
});
