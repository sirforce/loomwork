import { describe, it, expect, vi, beforeEach } from 'vitest';

// Mock prisma before importing the service
vi.mock('../../../src/shared/database/client.js', () => ({
  prisma: {
    author: {
      findMany: vi.fn(),
      findFirst: vi.fn(),
    },
    category: {
      findMany: vi.fn(),
      findFirst: vi.fn(),
    },
    tag: {
      findMany: vi.fn(),
      findFirst: vi.fn(),
    },
  },
}));

import { prisma } from '../../../src/shared/database/client.js';
import {
  AuthorsService,
  CategoriesService,
  TagsService,
} from '../../../src/modules/posts/metadata.service.js';

describe('AuthorsService', () => {
  let service: AuthorsService;
  const orgId = 'org-1';

  beforeEach(() => {
    vi.clearAllMocks();
    service = new AuthorsService();
  });

  describe('list', () => {
    it('lists all authors', async () => {
      const mockAuthors = [
        {
          id: 'author-1',
          slug: 'jane-smith',
          firstName: 'Jane',
          lastName: 'Smith',
          email: 'jane@example.com',
          bio: 'Author bio',
          title: 'CEO',
          profileImage: 'https://example.com/jane.jpg',
          linkedin: 'https://linkedin.com/in/jane',
          facebook: 'https://facebook.com/jane',
          twitter: 'janesmith',
          instagram: 'jane_smith',
          pinterest: 'https://pinterest.com/jane',
        },
      ];

      vi.mocked(prisma.author.findMany).mockResolvedValue(mockAuthors as never);

      const result = await service.list(orgId, { includeRecentPosts: false });

      expect(result.data).toHaveLength(1);
      expect(result.data[0].slug).toBe('jane-smith');
      expect(result.data[0].first_name).toBe('Jane');
      expect(result.data[0].recent_posts).toBeUndefined();
    });

    it('includes recent posts when requested', async () => {
      const mockAuthors = [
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
              publishedAt: new Date('2024-01-15'),
              versions: [{ locale: 'en', title: 'Post Title', isDraft: false }],
            },
          ],
        },
      ];

      vi.mocked(prisma.author.findMany).mockResolvedValue(mockAuthors as never);

      const result = await service.list(orgId, { includeRecentPosts: true });

      expect(result.data[0].recent_posts).toBeDefined();
      expect(result.data[0].recent_posts).toHaveLength(1);
      expect(result.data[0].recent_posts![0].slug).toBe('post-1');
      expect(result.data[0].recent_posts![0].title).toBe('Post Title');
    });
  });

  describe('get', () => {
    it('returns a single author', async () => {
      const mockAuthor = {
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
      };

      vi.mocked(prisma.author.findFirst).mockResolvedValue(mockAuthor as never);

      const result = await service.get(orgId, 'jane-smith', { includeRecentPosts: false });

      expect(result.slug).toBe('jane-smith');
      expect(result.twitter_handle).toBe('janesmith');
    });

    it('throws NOT_FOUND when author does not exist', async () => {
      vi.mocked(prisma.author.findFirst).mockResolvedValue(null);

      await expect(
        service.get(orgId, 'nonexistent', { includeRecentPosts: false })
      ).rejects.toThrow('Author not found');
    });

    it('includes recent posts when requested', async () => {
      const mockAuthor = {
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
            versions: [{ locale: 'en', title: 'Recent Post', isDraft: false }],
          },
        ],
      };

      vi.mocked(prisma.author.findFirst).mockResolvedValue(mockAuthor as never);

      const result = await service.get(orgId, 'jane-smith', { includeRecentPosts: true });

      expect(result.recent_posts).toHaveLength(1);
      expect(result.recent_posts![0].title).toBe('Recent Post');
    });
  });
});

describe('CategoriesService', () => {
  let service: CategoriesService;
  const orgId = 'org-1';

  beforeEach(() => {
    vi.clearAllMocks();
    service = new CategoriesService();
  });

  describe('list', () => {
    it('lists all categories', async () => {
      const mockCategories = [
        { id: 'cat-1', name: 'News', slug: 'news' },
        { id: 'cat-2', name: 'Tutorials', slug: 'tutorials' },
      ];

      vi.mocked(prisma.category.findMany).mockResolvedValue(mockCategories as never);

      const result = await service.list(orgId, { includeRecentPosts: false });

      expect(result.data).toHaveLength(2);
      expect(result.data[0].name).toBe('News');
      expect(result.data[0].slug).toBe('news');
    });

    it('includes recent posts when requested', async () => {
      const mockCategories = [
        {
          id: 'cat-1',
          name: 'News',
          slug: 'news',
          posts: [
            {
              post: {
                slug: 'post-1',
                publishedAt: new Date(),
                versions: [{ locale: 'en', title: 'News Post', isDraft: false }],
              },
            },
          ],
        },
      ];

      vi.mocked(prisma.category.findMany).mockResolvedValue(mockCategories as never);

      const result = await service.list(orgId, { includeRecentPosts: true });

      expect(result.data[0].recent_posts).toHaveLength(1);
      expect(result.data[0].recent_posts![0].title).toBe('News Post');
    });
  });

  describe('get', () => {
    it('returns a single category', async () => {
      const mockCategory = { id: 'cat-1', name: 'News', slug: 'news' };

      vi.mocked(prisma.category.findFirst).mockResolvedValue(mockCategory as never);

      const result = await service.get(orgId, 'news', { includeRecentPosts: false });

      expect(result.name).toBe('News');
      expect(result.slug).toBe('news');
    });

    it('throws NOT_FOUND when category does not exist', async () => {
      vi.mocked(prisma.category.findFirst).mockResolvedValue(null);

      await expect(
        service.get(orgId, 'nonexistent', { includeRecentPosts: false })
      ).rejects.toThrow('Category not found');
    });
  });
});

describe('TagsService', () => {
  let service: TagsService;
  const orgId = 'org-1';

  beforeEach(() => {
    vi.clearAllMocks();
    service = new TagsService();
  });

  describe('list', () => {
    it('lists all tags', async () => {
      const mockTags = [
        { id: 'tag-1', name: 'JavaScript', slug: 'javascript' },
        { id: 'tag-2', name: 'TypeScript', slug: 'typescript' },
      ];

      vi.mocked(prisma.tag.findMany).mockResolvedValue(mockTags as never);

      const result = await service.list(orgId, { includeRecentPosts: false });

      expect(result.data).toHaveLength(2);
      expect(result.data[0].name).toBe('JavaScript');
    });

    it('includes recent posts when requested', async () => {
      const mockTags = [
        {
          id: 'tag-1',
          name: 'JavaScript',
          slug: 'javascript',
          posts: [
            {
              post: {
                slug: 'post-1',
                publishedAt: new Date(),
                versions: [{ locale: 'en', title: 'JS Tutorial', isDraft: false }],
              },
            },
          ],
        },
      ];

      vi.mocked(prisma.tag.findMany).mockResolvedValue(mockTags as never);

      const result = await service.list(orgId, { includeRecentPosts: true });

      expect(result.data[0].recent_posts).toHaveLength(1);
      expect(result.data[0].recent_posts![0].title).toBe('JS Tutorial');
    });
  });

  describe('get', () => {
    it('returns a single tag', async () => {
      const mockTag = { id: 'tag-1', name: 'JavaScript', slug: 'javascript' };

      vi.mocked(prisma.tag.findFirst).mockResolvedValue(mockTag as never);

      const result = await service.get(orgId, 'javascript', { includeRecentPosts: false });

      expect(result.name).toBe('JavaScript');
    });

    it('throws NOT_FOUND when tag does not exist', async () => {
      vi.mocked(prisma.tag.findFirst).mockResolvedValue(null);

      await expect(service.get(orgId, 'nonexistent', { includeRecentPosts: false })).rejects.toThrow(
        'Tag not found'
      );
    });
  });
});
