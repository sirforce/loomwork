import { describe, it, expect, beforeAll, afterAll, vi, beforeEach } from 'vitest';
import request from 'supertest';
import type { FastifyInstance } from 'fastify';
import { buildApp } from '../../../src/app.js';
import { hashToken, generateApiToken } from '../../../src/shared/auth/token.js';

// Mock localization service
// Spec 083: an item moved to the trash is no longer scheduled (tested with a database)
vi.mock('../../../src/modules/scheduling/cancel.js', () => ({ cancelSchedulesOf: vi.fn(async () => undefined), WAITING: ['PENDING', 'ACTIVE', 'INACTIVE'] }));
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
    post: {
      findMany: vi.fn(),
      findFirst: vi.fn(),
      create: vi.fn(),
      update: vi.fn(),
      count: vi.fn(),
    },
    postVersion: {
      create: vi.fn(),
      findFirst: vi.fn(),
      update: vi.fn(),
    },
    author: {
      findFirst: vi.fn(),
      findMany: vi.fn(),
    },
    category: {
      findMany: vi.fn(),
      findFirst: vi.fn(),
      upsert: vi.fn(),
    },
    tag: {
      findMany: vi.fn(),
      findFirst: vi.fn(),
      upsert: vi.fn(),
    },
    postCategory: {
      createMany: vi.fn(),
      deleteMany: vi.fn(),
    },
    postTag: {
      createMany: vi.fn(),
      deleteMany: vi.fn(),
    },
    $queryRaw: vi.fn(),
    // Site settings for the seo block (spec 039)
    organization: { findUnique: vi.fn(async () => ({ settings: {} })) },
  },
}));

import { prisma } from '../../../src/shared/database/client.js';
import { setHookSource } from '../../../src/shared/hooks/runner.js';

// These tests script every database answer. Hooks (spec 067) add lookups of their own, and have their own tests:
// with no source registered, a write goes straight to the service as before.
setHookSource('gates', null);

describe('Posts API Routes', () => {
  let app: FastifyInstance;
  let readToken: string;
  let writeToken: string;

  beforeAll(async () => {
    app = await buildApp({ logger: false });
    await app.ready();

    readToken = generateApiToken('READ');
    writeToken = generateApiToken('WRITE');
  });

  afterAll(async () => {
    await app.close();
  });

  beforeEach(() => {
    vi.clearAllMocks();

    vi.mocked(prisma.apiToken.findUnique).mockImplementation(async ({ where }) => {
      const token = where.token;
      if (token === hashToken(readToken)) {
        return {
          id: 'token-read',
          token: hashToken(readToken),
          type: 'READ',
          organizationId: 'org-1',
          expiresAt: null,
          lastUsedAt: null,
          organization: {
            id: 'org-1',
            name: 'Test Org',
            slug: 'test-org',
          },
        } as never;
      }
      if (token === hashToken(writeToken)) {
        return {
          id: 'token-write',
          token: hashToken(writeToken),
          type: 'WRITE',
          organizationId: 'org-1',
          expiresAt: null,
          lastUsedAt: null,
          organization: {
            id: 'org-1',
            name: 'Test Org',
            slug: 'test-org',
          },
        } as never;
      }
      return null;
    });

    vi.mocked(prisma.apiToken.update).mockResolvedValue({} as never);
  });

  describe('GET /v2/posts/', () => {
    it('lists posts with pagination', async () => {
      const mockPosts = [
        {
          id: 'post-1',
          slug: 'hello-world',
          status: 'PUBLISHED',
          publishedAt: new Date('2024-01-15'),
          createdAt: new Date('2024-01-10'),
          updatedAt: new Date('2024-01-15'),
          deletedAt: null,
          author: {
            slug: 'jane-smith',
            firstName: 'Jane',
            lastName: 'Smith',
            profileImage: null,
          },
          versions: [
            {
              locale: 'en',
              title: 'Hello World',
              body: '<p>Content</p>',
              summary: 'A test post',
              featuredImage: null,
              featuredImageAlt: null,
              seoTitle: null,
              seoDescription: null,
              isDraft: false,
            },
          ],
          categories: [{ category: { name: 'News', slug: 'news' } }],
          tags: [{ tag: { name: 'Test', slug: 'test' } }],
        },
      ];

      vi.mocked(prisma.post.findMany).mockResolvedValue(mockPosts as never);
      vi.mocked(prisma.post.count).mockResolvedValue(1);

      const response = await request(app.server)
        .get('/v2/posts/')
        .query({ auth_token: readToken })
        .expect(200);

      expect(response.body.meta.count).toBe(1);
      expect(response.body.data).toHaveLength(1);
      expect(response.body.data[0].slug).toBe('hello-world');
      expect(response.body.data[0].title).toBe('Hello World');
    });

    it('excludes body when exclude_body=true', async () => {
      const mockPosts = [
        {
          id: 'post-1',
          slug: 'hello-world',
          status: 'PUBLISHED',
          publishedAt: new Date(),
          createdAt: new Date(),
          updatedAt: new Date(),
          deletedAt: null,
          author: {
            slug: 'jane',
            firstName: 'Jane',
            lastName: 'Smith',
            profileImage: null,
          },
          versions: [
            {
              locale: 'en',
              title: 'Hello',
              body: '<p>Content</p>',
              summary: null,
              featuredImage: null,
              featuredImageAlt: null,
              seoTitle: null,
              seoDescription: null,
              isDraft: false,
            },
          ],
          categories: [],
          tags: [],
        },
      ];

      vi.mocked(prisma.post.findMany).mockResolvedValue(mockPosts as never);
      vi.mocked(prisma.post.count).mockResolvedValue(1);

      const response = await request(app.server)
        .get('/v2/posts/')
        .query({ auth_token: readToken, exclude_body: 'true' })
        .expect(200);

      expect(response.body.data[0].body).toBeUndefined();
    });

    it('refuses draft preview with a read key (drafts are not public)', async () => {
      const response = await request(app.server)
        .get('/v2/posts/')
        .query({ auth_token: readToken, preview: 1 })
        .expect(403);
      expect(response.body.message).toMatch(/preview requires a write key/i);
      expect(prisma.post.findMany).not.toHaveBeenCalled();
    });

    it('allows draft preview with a write key', async () => {
      vi.mocked(prisma.post.findMany).mockResolvedValue([] as never);
      vi.mocked(prisma.post.count).mockResolvedValue(0);
      await request(app.server)
        .get('/v2/posts/')
        .set('Authorization', `Bearer ${writeToken}`)
        .query({ preview: 1 })
        .expect(200);
    });

    it('requires authentication', async () => {
      const response = await request(app.server).get('/v2/posts/').expect(401);

      expect(response.body.code).toBe('INVALID_TOKEN');
    });
  });

  describe('GET /v2/posts/:slug/', () => {
    it('returns a post with navigation', async () => {
      const mockPost = {
        id: 'post-1',
        slug: 'hello-world',
        status: 'PUBLISHED',
        publishedAt: new Date('2024-01-15'),
        createdAt: new Date('2024-01-10'),
        updatedAt: new Date('2024-01-15'),
        deletedAt: null,
        author: {
          slug: 'jane-smith',
          firstName: 'Jane',
          lastName: 'Smith',
          email: 'jane@example.com',
          bio: 'Author bio',
          title: 'CEO',
          profileImage: null,
          linkedin: 'https://linkedin.com/in/jane',
          twitter: 'janesmith',
        },
        versions: [
          {
            locale: 'en',
            title: 'Hello World',
            body: '<p>Full content</p>',
            summary: 'Summary',
            featuredImage: 'https://example.com/image.jpg',
            featuredImageAlt: 'An image',
            seoTitle: 'Hello World | Blog',
            seoDescription: 'Meta description',
            isDraft: false,
          },
        ],
        categories: [{ category: { name: 'News', slug: 'news' } }],
        tags: [{ tag: { name: 'Test', slug: 'test' } }],
      };

      vi.mocked(prisma.post.findFirst)
        .mockResolvedValueOnce(mockPost as never)
        .mockResolvedValueOnce({
          slug: 'next-post',
          versions: [{ locale: 'en', title: 'Next Post', featuredImage: null }],
        } as never)
        .mockResolvedValueOnce({
          slug: 'prev-post',
          versions: [{ locale: 'en', title: 'Previous Post', featuredImage: null }],
        } as never);

      const response = await request(app.server)
        .get('/v2/posts/hello-world/')
        .query({ auth_token: readToken })
        .expect(200);

      expect(response.body.data.slug).toBe('hello-world');
      expect(response.body.data.body).toBe('<p>Full content</p>');
      expect(response.body.meta.next_post.slug).toBe('next-post');
      expect(response.body.meta.previous_post.slug).toBe('prev-post');
    });

    it('refuses a draft preview of one post with a read key', async () => {
      await request(app.server)
        .get('/v2/posts/a-draft/')
        .query({ auth_token: readToken, preview: 1 })
        .expect(403);
      expect(prisma.post.findFirst).not.toHaveBeenCalled();
    });

    it('reads draft versions of one post in preview with a write key', async () => {
      vi.mocked(prisma.post.findFirst).mockResolvedValue(null);
      await request(app.server)
        .get('/v2/posts/a-draft/')
        .set('Authorization', `Bearer ${writeToken}`)
        .query({ preview: 1 })
        .expect(404);
      const where = (vi.mocked(prisma.post.findFirst).mock.calls[0]![0] as { include: { versions: { where: Record<string, unknown> } } })
        .include.versions.where;
      expect(where).not.toHaveProperty('isDraft');
    });

    it('requires trailing slash', async () => {
      await request(app.server)
        .get('/v2/posts/hello-world')
        .query({ auth_token: readToken })
        .expect(404);
    });

    it('returns 404 for non-existent post', async () => {
      vi.mocked(prisma.post.findFirst).mockResolvedValue(null);

      const response = await request(app.server)
        .get('/v2/posts/not-found/')
        .query({ auth_token: readToken })
        .expect(404);

      expect(response.body.code).toBe('NOT_FOUND');
    });
  });

  describe('GET /v2/posts/search/', () => {
    it('searches posts', async () => {
      vi.mocked(prisma.$queryRaw).mockResolvedValue([
        {
          id: 'post-1',
          slug: 'hello-world',
          publishedAt: new Date('2024-01-15'),
          authorSlug: 'jane',
          authorFirstName: 'Jane',
          authorLastName: 'Smith',
          title: 'Hello World',
          summary: 'Summary',
        },
      ]);

      const response = await request(app.server)
        .get('/v2/posts/search/')
        .query({ auth_token: readToken, query: 'hello' })
        .expect(200);

      expect(response.body.meta.count).toBe(1);
      expect(response.body.data[0].slug).toBe('hello-world');
    });

    it('requires query parameter', async () => {
      const response = await request(app.server)
        .get('/v2/posts/search/')
        .query({ auth_token: readToken })
        .expect(400);

      expect(response.body.code).toBe('VALIDATION_ERROR');
    });
  });

  describe('POST /v2/posts/', () => {
    it('creates a post with write token', async () => {
      vi.mocked(prisma.author.findFirst).mockResolvedValue({
        id: 'author-1',
        slug: 'jane-smith',
        organizationId: 'org-1',
      } as never);

      vi.mocked(prisma.category.upsert).mockResolvedValue({
        id: 'cat-1',
        slug: 'news',
      } as never);

      vi.mocked(prisma.tag.upsert).mockResolvedValue({
        id: 'tag-1',
        slug: 'test',
      } as never);

      vi.mocked(prisma.post.findMany).mockResolvedValue([] as never);
      vi.mocked(prisma.post.create).mockResolvedValue({
        id: 'post-new',
        slug: 'new-post',
      } as never);

      vi.mocked(prisma.postVersion.create).mockResolvedValue({} as never);
      vi.mocked(prisma.postCategory.createMany).mockResolvedValue({ count: 1 });
      vi.mocked(prisma.postTag.createMany).mockResolvedValue({ count: 1 });

      const response = await request(app.server)
        .post('/v2/posts/')
        .set('Authorization', `Bearer ${writeToken}`)
        .send({
          title: 'New Post',
          slug: 'new-post',
          body: '<p>Content</p>',
          author: 'jane-smith',
          categories: ['news'],
          tags: ['test'],
        })
        .expect(202);

      expect(response.body.status).toBe('accepted');
    });

    it('returns 409 (not 500) when a live post has the slug', async () => {
      vi.mocked(prisma.author.findFirst).mockResolvedValue({ id: 'author-1', slug: 'jane-smith' } as never);
      vi.mocked(prisma.post.findFirst).mockResolvedValue({ id: 'post-1' } as never);
      const response = await request(app.server)
        .post('/v2/posts/')
        .set('Authorization', `Bearer ${writeToken}`)
        .send({ title: 'Again', slug: 'hello-world', author: 'jane-smith' })
        .expect(409);
      expect(response.body.code).toBe('ALREADY_EXISTS');
      expect(prisma.post.create).not.toHaveBeenCalled();
    });

    it('rejects with read token', async () => {
      const response = await request(app.server)
        .post('/v2/posts/')
        .set('Authorization', `Bearer ${readToken}`)
        .send({
          title: 'Test',
          slug: 'test',
          author: 'jane',
        })
        .expect(403);

      expect(response.body.code).toBe('INSUFFICIENT_PERMISSIONS');
    });

    it('returns 400 when author not found', async () => {
      vi.mocked(prisma.author.findFirst).mockResolvedValue(null);

      const response = await request(app.server)
        .post('/v2/posts/')
        .set('Authorization', `Bearer ${writeToken}`)
        .send({
          title: 'Test',
          slug: 'test',
          author: 'nonexistent',
        })
        .expect(400);

      expect(response.body.message).toContain('Author not found');
    });
  });

  describe('PATCH /v2/posts/:slug/', () => {
    it('updates a post', async () => {
      vi.mocked(prisma.post.findFirst).mockResolvedValue({
        id: 'post-1',
        slug: 'hello-world',
        status: 'DRAFT',
        authorId: 'author-1',
        deletedAt: null,
        versions: [
          {
            locale: 'en',
            title: 'Old Title',
            body: '<p>Old content</p>',
            summary: null,
            featuredImage: null,
            featuredImageAlt: null,
            seoTitle: null,
            seoDescription: null,
            isDraft: true,
          },
        ],
      } as never);

      vi.mocked(prisma.post.update).mockResolvedValue({} as never);
      vi.mocked(prisma.postVersion.create).mockResolvedValue({} as never);

      const response = await request(app.server)
        .patch('/v2/posts/hello-world/')
        .set('Authorization', `Bearer ${writeToken}`)
        .send({
          title: 'New Title',
          status: 'published',
        })
        .expect(202);

      expect(response.body.status).toBe('accepted');
    });

    it('returns 404 for non-existent post', async () => {
      vi.mocked(prisma.post.findFirst).mockResolvedValue(null);

      const response = await request(app.server)
        .patch('/v2/posts/not-found/')
        .set('Authorization', `Bearer ${writeToken}`)
        .send({ title: 'Test' })
        .expect(404);

      expect(response.body.code).toBe('NOT_FOUND');
    });
  });

  describe('DELETE /v2/posts/:slug/', () => {
    it('soft deletes a post', async () => {
      vi.mocked(prisma.post.findFirst).mockResolvedValue({
        id: 'post-1',
        slug: 'hello-world',
        deletedAt: null,
      } as never);

      vi.mocked(prisma.post.update).mockResolvedValue({} as never);

      await request(app.server)
        .delete('/v2/posts/hello-world/')
        .set('Authorization', `Bearer ${writeToken}`)
        .expect(204);

      expect(prisma.post.update).toHaveBeenCalledWith(
        expect.objectContaining({
          where: { id: 'post-1' },
          data: expect.objectContaining({
            deletedAt: expect.any(Date),
          }),
        })
      );
    });

    it('returns 404 for non-existent post', async () => {
      vi.mocked(prisma.post.findFirst).mockResolvedValue(null);

      const response = await request(app.server)
        .delete('/v2/posts/not-found/')
        .set('Authorization', `Bearer ${writeToken}`)
        .expect(404);

      expect(response.body.code).toBe('NOT_FOUND');
    });
  });
});

describe('Authors API Routes', () => {
  let app: FastifyInstance;
  let readToken: string;

  beforeAll(async () => {
    app = await buildApp({ logger: false });
    await app.ready();
    readToken = generateApiToken('READ');
  });

  afterAll(async () => {
    await app.close();
  });

  beforeEach(() => {
    vi.clearAllMocks();

    vi.mocked(prisma.apiToken.findUnique).mockImplementation(async ({ where }) => {
      if (where.token === hashToken(readToken)) {
        return {
          id: 'token-read',
          token: hashToken(readToken),
          type: 'READ',
          organizationId: 'org-1',
          expiresAt: null,
          lastUsedAt: null,
          organization: { id: 'org-1', name: 'Test Org', slug: 'test-org' },
        } as never;
      }
      return null;
    });
    vi.mocked(prisma.apiToken.update).mockResolvedValue({} as never);
  });

  describe('GET /v2/authors/', () => {
    it('lists all authors', async () => {
      vi.mocked(prisma.author.findMany).mockResolvedValue([
        {
          id: 'author-1',
          slug: 'jane-smith',
          firstName: 'Jane',
          lastName: 'Smith',
          email: 'jane@example.com',
          bio: 'Bio',
          title: 'CEO',
          profileImage: null,
          linkedin: null,
          facebook: null,
          twitter: 'janesmith',
          instagram: null,
          pinterest: null,
        },
      ] as never);

      const response = await request(app.server)
        .get('/v2/authors/')
        .query({ auth_token: readToken })
        .expect(200);

      expect(response.body.data).toHaveLength(1);
      expect(response.body.data[0].slug).toBe('jane-smith');
      expect(response.body.data[0].first_name).toBe('Jane');
    });

    it('includes recent posts when requested', async () => {
      vi.mocked(prisma.author.findMany).mockResolvedValue([
        {
          id: 'author-1',
          slug: 'jane-smith',
          firstName: 'Jane',
          lastName: 'Smith',
          email: null,
          bio: null,
          title: null,
          profileImage: null,
          linkedin: null,
          facebook: null,
          twitter: null,
          instagram: null,
          pinterest: null,
          posts: [
            {
              slug: 'post-1',
              publishedAt: new Date(),
              versions: [{ title: 'Post Title', isDraft: false }],
            },
          ],
        },
      ] as never);

      const response = await request(app.server)
        .get('/v2/authors/')
        .query({ auth_token: readToken, include: 'recent_posts' })
        .expect(200);

      expect(response.body.data[0].recent_posts).toHaveLength(1);
    });
  });

  describe('GET /v2/authors/:slug/', () => {
    it('returns a single author', async () => {
      vi.mocked(prisma.author.findFirst).mockResolvedValue({
        id: 'author-1',
        slug: 'jane-smith',
        firstName: 'Jane',
        lastName: 'Smith',
        email: 'jane@example.com',
        bio: 'Bio',
        title: 'CEO',
        profileImage: null,
        linkedin: null,
        facebook: null,
        twitter: 'janesmith',
        instagram: null,
        pinterest: null,
      } as never);

      const response = await request(app.server)
        .get('/v2/authors/jane-smith/')
        .query({ auth_token: readToken })
        .expect(200);

      // Single reads use the same { data } envelope as lists
      expect(response.body.data.slug).toBe('jane-smith');
    });

    it('returns 404 for non-existent author', async () => {
      vi.mocked(prisma.author.findFirst).mockResolvedValue(null);

      const response = await request(app.server)
        .get('/v2/authors/not-found/')
        .query({ auth_token: readToken })
        .expect(404);

      expect(response.body.code).toBe('NOT_FOUND');
    });
  });
});

describe('Categories API Routes', () => {
  let app: FastifyInstance;
  let readToken: string;

  beforeAll(async () => {
    app = await buildApp({ logger: false });
    await app.ready();
    readToken = generateApiToken('READ');
  });

  afterAll(async () => {
    await app.close();
  });

  beforeEach(() => {
    vi.clearAllMocks();

    vi.mocked(prisma.apiToken.findUnique).mockImplementation(async ({ where }) => {
      if (where.token === hashToken(readToken)) {
        return {
          id: 'token-read',
          token: hashToken(readToken),
          type: 'READ',
          organizationId: 'org-1',
          expiresAt: null,
          lastUsedAt: null,
          organization: { id: 'org-1', name: 'Test Org', slug: 'test-org' },
        } as never;
      }
      return null;
    });
    vi.mocked(prisma.apiToken.update).mockResolvedValue({} as never);
  });

  describe('GET /v2/categories/', () => {
    it('lists all categories', async () => {
      vi.mocked(prisma.category.findMany).mockResolvedValue([
        { id: 'cat-1', name: 'News', slug: 'news' },
        { id: 'cat-2', name: 'Tutorials', slug: 'tutorials' },
      ] as never);

      const response = await request(app.server)
        .get('/v2/categories/')
        .query({ auth_token: readToken })
        .expect(200);

      expect(response.body.data).toHaveLength(2);
      expect(response.body.data[0].name).toBe('News');
    });
  });

  describe('GET /v2/categories/:slug/', () => {
    it('returns a single category', async () => {
      vi.mocked(prisma.category.findFirst).mockResolvedValue({
        id: 'cat-1',
        name: 'News',
        slug: 'news',
      } as never);

      const response = await request(app.server)
        .get('/v2/categories/news/')
        .query({ auth_token: readToken })
        .expect(200);

      expect(response.body.data.name).toBe('News');
    });

    it('returns 404 for non-existent category', async () => {
      vi.mocked(prisma.category.findFirst).mockResolvedValue(null);

      const response = await request(app.server)
        .get('/v2/categories/not-found/')
        .query({ auth_token: readToken })
        .expect(404);

      expect(response.body.code).toBe('NOT_FOUND');
    });
  });
});

describe('Tags API Routes', () => {
  let app: FastifyInstance;
  let readToken: string;

  beforeAll(async () => {
    app = await buildApp({ logger: false });
    await app.ready();
    readToken = generateApiToken('READ');
  });

  afterAll(async () => {
    await app.close();
  });

  beforeEach(() => {
    vi.clearAllMocks();

    vi.mocked(prisma.apiToken.findUnique).mockImplementation(async ({ where }) => {
      if (where.token === hashToken(readToken)) {
        return {
          id: 'token-read',
          token: hashToken(readToken),
          type: 'READ',
          organizationId: 'org-1',
          expiresAt: null,
          lastUsedAt: null,
          organization: { id: 'org-1', name: 'Test Org', slug: 'test-org' },
        } as never;
      }
      return null;
    });
    vi.mocked(prisma.apiToken.update).mockResolvedValue({} as never);
  });

  describe('GET /v2/tags/', () => {
    it('lists all tags', async () => {
      vi.mocked(prisma.tag.findMany).mockResolvedValue([
        { id: 'tag-1', name: 'JavaScript', slug: 'javascript' },
        { id: 'tag-2', name: 'TypeScript', slug: 'typescript' },
      ] as never);

      const response = await request(app.server)
        .get('/v2/tags/')
        .query({ auth_token: readToken })
        .expect(200);

      expect(response.body.data).toHaveLength(2);
      expect(response.body.data[0].name).toBe('JavaScript');
    });
  });

  describe('GET /v2/tags/:slug/', () => {
    it('returns a single tag', async () => {
      vi.mocked(prisma.tag.findFirst).mockResolvedValue({
        id: 'tag-1',
        name: 'JavaScript',
        slug: 'javascript',
      } as never);

      const response = await request(app.server)
        .get('/v2/tags/javascript/')
        .query({ auth_token: readToken })
        .expect(200);

      expect(response.body.data.name).toBe('JavaScript');
    });

    it('returns 404 for non-existent tag', async () => {
      vi.mocked(prisma.tag.findFirst).mockResolvedValue(null);

      const response = await request(app.server)
        .get('/v2/tags/not-found/')
        .query({ auth_token: readToken })
        .expect(404);

      expect(response.body.code).toBe('NOT_FOUND');
    });
  });
});
