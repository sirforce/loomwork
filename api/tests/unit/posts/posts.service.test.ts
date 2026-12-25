import { describe, it, expect, vi, beforeEach } from 'vitest';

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

// Mock prisma before importing the service
vi.mock('../../../src/shared/database/client.js', () => ({
  prisma: {
    post: {
      findMany: vi.fn(),
      findFirst: vi.fn(),
      findUnique: vi.fn(),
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
    },
    category: {
      findMany: vi.fn(),
      upsert: vi.fn(),
    },
    tag: {
      findMany: vi.fn(),
      upsert: vi.fn(),
    },
    postCategory: {
      deleteMany: vi.fn(),
      createMany: vi.fn(),
    },
    postTag: {
      deleteMany: vi.fn(),
      createMany: vi.fn(),
    },
    $queryRaw: vi.fn(),
  },
}));

import { prisma } from '../../../src/shared/database/client.js';
import { PostsService } from '../../../src/modules/posts/posts.service.js';

describe('PostsService', () => {
  let service: PostsService;
  const orgId = 'org-1';

  beforeEach(() => {
    vi.clearAllMocks();
    service = new PostsService();
  });

  describe('list', () => {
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
              body: '<p>Content here</p>',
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

      const result = await service.list(orgId, {
        page: 1,
        pageSize: 10,
        excludeBody: false,
        locale: 'en',
        preview: false,
      });

      expect(result.meta.count).toBe(1);
      expect(result.meta.previous_page).toBeNull();
      expect(result.meta.next_page).toBeNull();
      expect(result.data).toHaveLength(1);
      expect(result.data[0].slug).toBe('hello-world');
      expect(result.data[0].title).toBe('Hello World');
      expect(result.data[0].body).toBe('<p>Content here</p>');
    });

    it('excludes body when excludeBody is true', async () => {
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

      const result = await service.list(orgId, {
        page: 1,
        pageSize: 10,
        excludeBody: true,
        locale: 'en',
        preview: false,
      });

      expect(result.data[0].body).toBeUndefined();
    });

    it('filters by author slug', async () => {
      vi.mocked(prisma.post.findMany).mockResolvedValue([]);
      vi.mocked(prisma.post.count).mockResolvedValue(0);

      await service.list(orgId, {
        page: 1,
        pageSize: 10,
        excludeBody: false,
        locale: 'en',
        preview: false,
        authorSlug: 'jane-smith',
      });

      expect(prisma.post.findMany).toHaveBeenCalledWith(
        expect.objectContaining({
          where: expect.objectContaining({
            author: { slug: 'jane-smith' },
          }),
        })
      );
    });

    it('filters by category slug', async () => {
      vi.mocked(prisma.post.findMany).mockResolvedValue([]);
      vi.mocked(prisma.post.count).mockResolvedValue(0);

      await service.list(orgId, {
        page: 1,
        pageSize: 10,
        excludeBody: false,
        locale: 'en',
        preview: false,
        categorySlug: 'news',
      });

      expect(prisma.post.findMany).toHaveBeenCalledWith(
        expect.objectContaining({
          where: expect.objectContaining({
            categories: { some: { category: { slug: 'news' } } },
          }),
        })
      );
    });

    it('filters by tag slug', async () => {
      vi.mocked(prisma.post.findMany).mockResolvedValue([]);
      vi.mocked(prisma.post.count).mockResolvedValue(0);

      await service.list(orgId, {
        page: 1,
        pageSize: 10,
        excludeBody: false,
        locale: 'en',
        preview: false,
        tagSlug: 'test',
      });

      expect(prisma.post.findMany).toHaveBeenCalledWith(
        expect.objectContaining({
          where: expect.objectContaining({
            tags: { some: { tag: { slug: 'test' } } },
          }),
        })
      );
    });

    it('includes drafts when preview is true', async () => {
      vi.mocked(prisma.post.findMany).mockResolvedValue([]);
      vi.mocked(prisma.post.count).mockResolvedValue(0);

      await service.list(orgId, {
        page: 1,
        pageSize: 10,
        excludeBody: false,
        locale: 'en',
        preview: true,
      });

      // When preview is true, should not filter by status
      expect(prisma.post.findMany).toHaveBeenCalledWith(
        expect.objectContaining({
          where: expect.not.objectContaining({
            status: 'PUBLISHED',
          }),
        })
      );
    });

    it('calculates pagination correctly', async () => {
      vi.mocked(prisma.post.findMany).mockResolvedValue([]);
      vi.mocked(prisma.post.count).mockResolvedValue(25);

      const result = await service.list(orgId, {
        page: 2,
        pageSize: 10,
        excludeBody: false,
        locale: 'en',
        preview: false,
      });

      expect(result.meta.count).toBe(25);
      expect(result.meta.previous_page).toBe(1);
      expect(result.meta.next_page).toBe(3);
    });
  });

  describe('get', () => {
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

      const nextPost = {
        slug: 'next-post',
        versions: [{ locale: 'en', title: 'Next Post', featuredImage: null }],
      };

      const prevPost = {
        slug: 'prev-post',
        versions: [{ locale: 'en', title: 'Previous Post', featuredImage: null }],
      };

      vi.mocked(prisma.post.findFirst)
        .mockResolvedValueOnce(mockPost as never) // Main post
        .mockResolvedValueOnce(nextPost as never) // Next post
        .mockResolvedValueOnce(prevPost as never); // Prev post

      const result = await service.get(orgId, 'hello-world', 'en');

      expect(result.data.slug).toBe('hello-world');
      expect(result.data.title).toBe('Hello World');
      expect(result.data.body).toBe('<p>Full content</p>');
      expect(result.data.author.email).toBe('jane@example.com');
      expect(result.meta.next_post?.slug).toBe('next-post');
      expect(result.meta.previous_post?.slug).toBe('prev-post');
    });

    it('throws NOT_FOUND when post does not exist', async () => {
      vi.mocked(prisma.post.findFirst).mockResolvedValue(null);

      await expect(service.get(orgId, 'not-found', 'en')).rejects.toThrow('Post not found');
    });

    it('returns null navigation when no adjacent posts', async () => {
      const mockPost = {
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
          email: null,
          bio: null,
          title: null,
          profileImage: null,
          linkedin: null,
          twitter: null,
        },
        versions: [
          {
            locale: 'en',
            title: 'Hello',
            body: '',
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
      };

      vi.mocked(prisma.post.findFirst)
        .mockResolvedValueOnce(mockPost as never)
        .mockResolvedValueOnce(null)
        .mockResolvedValueOnce(null);

      const result = await service.get(orgId, 'hello-world', 'en');

      expect(result.meta.next_post).toBeNull();
      expect(result.meta.previous_post).toBeNull();
    });
  });

  describe('search', () => {
    it('searches posts using full-text search', async () => {
      const mockResults = [
        {
          id: 'post-1',
          slug: 'hello-world',
          publishedAt: new Date('2024-01-15'),
          author: { slug: 'jane', firstName: 'Jane', lastName: 'Smith' },
          versions: [{ locale: 'en', title: 'Hello World', summary: 'Summary' }],
        },
      ];

      vi.mocked(prisma.$queryRaw).mockResolvedValue(mockResults as never);

      const result = await service.search(orgId, 'hello', {
        page: 1,
        pageSize: 10,
        locale: 'en',
      });

      expect(result.meta.count).toBe(1);
      expect(result.data).toHaveLength(1);
      expect(result.data[0].slug).toBe('hello-world');
    });

    it('returns empty results when no matches', async () => {
      vi.mocked(prisma.$queryRaw).mockResolvedValue([]);

      const result = await service.search(orgId, 'nonexistent', {
        page: 1,
        pageSize: 10,
        locale: 'en',
      });

      expect(result.meta.count).toBe(0);
      expect(result.data).toHaveLength(0);
    });
  });

  describe('create', () => {
    it('creates a post with all fields', async () => {
      const mockAuthor = { id: 'author-1', slug: 'jane-smith', organizationId: orgId };
      const mockCategories = [{ id: 'cat-1', slug: 'news', organizationId: orgId }];
      const mockTags = [{ id: 'tag-1', slug: 'test', organizationId: orgId }];
      const mockPost = { id: 'post-new', slug: 'new-post' };

      vi.mocked(prisma.author.findFirst).mockResolvedValue(mockAuthor as never);
      vi.mocked(prisma.category.findMany).mockResolvedValue(mockCategories as never);
      vi.mocked(prisma.category.upsert).mockResolvedValue(mockCategories[0] as never);
      vi.mocked(prisma.tag.findMany).mockResolvedValue(mockTags as never);
      vi.mocked(prisma.tag.upsert).mockResolvedValue(mockTags[0] as never);
      vi.mocked(prisma.post.create).mockResolvedValue(mockPost as never);
      vi.mocked(prisma.postVersion.create).mockResolvedValue({} as never);
      vi.mocked(prisma.postCategory.createMany).mockResolvedValue({ count: 1 });
      vi.mocked(prisma.postTag.createMany).mockResolvedValue({ count: 1 });

      await service.create(orgId, {
        title: 'New Post',
        slug: 'new-post',
        body: '<p>Content</p>',
        status: 'draft',
        author: 'jane-smith',
        categories: ['news'],
        tags: ['test'],
      });

      expect(prisma.post.create).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({
            slug: 'new-post',
            authorId: 'author-1',
            organizationId: orgId,
          }),
        })
      );

      expect(prisma.postVersion.create).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({
            title: 'New Post',
            body: '<p>Content</p>',
          }),
        })
      );
    });

    it('throws error when author not found', async () => {
      vi.mocked(prisma.author.findFirst).mockResolvedValue(null);

      await expect(
        service.create(orgId, {
          title: 'Test',
          slug: 'test',
          author: 'nonexistent',
        })
      ).rejects.toThrow('Author not found');
    });

    it('auto-creates categories and tags that do not exist', async () => {
      const mockAuthor = { id: 'author-1', slug: 'jane', organizationId: orgId };
      const mockPost = { id: 'post-new', slug: 'new-post' };

      vi.mocked(prisma.author.findFirst).mockResolvedValue(mockAuthor as never);
      vi.mocked(prisma.category.findMany).mockResolvedValue([]);
      vi.mocked(prisma.category.upsert).mockResolvedValue({
        id: 'cat-new',
        slug: 'new-category',
        name: 'New Category',
      } as never);
      vi.mocked(prisma.tag.findMany).mockResolvedValue([]);
      vi.mocked(prisma.tag.upsert).mockResolvedValue({
        id: 'tag-new',
        slug: 'new-tag',
        name: 'New Tag',
      } as never);
      vi.mocked(prisma.post.create).mockResolvedValue(mockPost as never);
      vi.mocked(prisma.postVersion.create).mockResolvedValue({} as never);
      vi.mocked(prisma.postCategory.createMany).mockResolvedValue({ count: 1 });
      vi.mocked(prisma.postTag.createMany).mockResolvedValue({ count: 1 });

      await service.create(orgId, {
        title: 'Test',
        slug: 'test',
        author: 'jane',
        categories: ['new-category'],
        tags: ['new-tag'],
      });

      expect(prisma.category.upsert).toHaveBeenCalledWith(
        expect.objectContaining({
          where: { slug_organizationId: { slug: 'new-category', organizationId: orgId } },
          create: expect.objectContaining({
            slug: 'new-category',
            name: 'New Category',
          }),
        })
      );

      expect(prisma.tag.upsert).toHaveBeenCalledWith(
        expect.objectContaining({
          where: { slug_organizationId: { slug: 'new-tag', organizationId: orgId } },
          create: expect.objectContaining({
            slug: 'new-tag',
            name: 'New Tag',
          }),
        })
      );
    });
  });

  describe('update', () => {
    it('updates a post with partial fields', async () => {
      const mockPost = {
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
            summary: 'Old summary',
            featuredImage: null,
            featuredImageAlt: null,
            seoTitle: null,
            seoDescription: null,
            isDraft: true,
          },
        ],
      };

      vi.mocked(prisma.post.findFirst).mockResolvedValue(mockPost as never);
      vi.mocked(prisma.post.update).mockResolvedValue({} as never);
      vi.mocked(prisma.postVersion.create).mockResolvedValue({} as never);

      await service.update(orgId, 'hello-world', {
        title: 'New Title',
        status: 'published',
      });

      expect(prisma.post.update).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({
            status: 'PUBLISHED',
          }),
        })
      );

      expect(prisma.postVersion.create).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({
            title: 'New Title',
            body: '<p>Old content</p>', // Preserved from existing
          }),
        })
      );
    });

    it('throws error when post not found', async () => {
      vi.mocked(prisma.post.findFirst).mockResolvedValue(null);

      await expect(service.update(orgId, 'not-found', { title: 'Test' })).rejects.toThrow(
        'Post not found'
      );
    });

    it('updates categories and tags when provided', async () => {
      const mockPost = {
        id: 'post-1',
        slug: 'hello-world',
        status: 'DRAFT',
        authorId: 'author-1',
        deletedAt: null,
        versions: [
          {
            locale: 'en',
            title: 'Title',
            body: '',
            summary: null,
            featuredImage: null,
            featuredImageAlt: null,
            seoTitle: null,
            seoDescription: null,
            isDraft: true,
          },
        ],
      };

      vi.mocked(prisma.post.findFirst).mockResolvedValue(mockPost as never);
      vi.mocked(prisma.post.update).mockResolvedValue({} as never);
      vi.mocked(prisma.postVersion.create).mockResolvedValue({} as never);
      vi.mocked(prisma.postCategory.deleteMany).mockResolvedValue({ count: 0 });
      vi.mocked(prisma.postTag.deleteMany).mockResolvedValue({ count: 0 });
      vi.mocked(prisma.category.upsert).mockResolvedValue({ id: 'cat-1' } as never);
      vi.mocked(prisma.tag.upsert).mockResolvedValue({ id: 'tag-1' } as never);
      vi.mocked(prisma.postCategory.createMany).mockResolvedValue({ count: 1 });
      vi.mocked(prisma.postTag.createMany).mockResolvedValue({ count: 1 });

      await service.update(orgId, 'hello-world', {
        categories: ['news'],
        tags: ['update'],
      });

      expect(prisma.postCategory.deleteMany).toHaveBeenCalledWith({
        where: { postId: 'post-1' },
      });
      expect(prisma.postTag.deleteMany).toHaveBeenCalledWith({
        where: { postId: 'post-1' },
      });
    });
  });

  describe('delete', () => {
    it('soft deletes a post', async () => {
      const mockPost = {
        id: 'post-1',
        slug: 'hello-world',
        deletedAt: null,
      };

      vi.mocked(prisma.post.findFirst).mockResolvedValue(mockPost as never);
      vi.mocked(prisma.post.update).mockResolvedValue({} as never);

      await service.delete(orgId, 'hello-world');

      expect(prisma.post.update).toHaveBeenCalledWith(
        expect.objectContaining({
          where: { id: 'post-1' },
          data: expect.objectContaining({
            deletedAt: expect.any(Date),
          }),
        })
      );
    });

    it('throws error when post not found', async () => {
      vi.mocked(prisma.post.findFirst).mockResolvedValue(null);

      await expect(service.delete(orgId, 'not-found')).rejects.toThrow('Post not found');
    });
  });
});
