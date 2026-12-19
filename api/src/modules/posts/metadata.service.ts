import { visibleRelated } from '../visitor-access/access.js';
import { prisma } from '../../shared/database/client.js';
import { ApiError } from '../../shared/errors/api-error.js';
import type {
  AuthorListItem,
  TaxonomyListItem,
  ListMetadataOptions,
} from './posts.types.js';

/**
 * Authors service
 */
export class AuthorsService {
  async list(
    organizationId: string,
    options: ListMetadataOptions
  ): Promise<{ data: AuthorListItem[] }> {
    const { includeRecentPosts } = options;

    const authors = await prisma.author.findMany({
      where: { organizationId },
      ...(includeRecentPosts && {
        include: {
          posts: {
            where: {
              status: 'PUBLISHED',
              deletedAt: null,
              // Spec 073: recent posts are what this reader may read
              ...visibleRelated(),
            },
            orderBy: { publishedAt: 'desc' },
            take: 5,
            include: {
              versions: {
                where: { locale: 'en', isDraft: false },
                orderBy: { createdAt: 'desc' },
                take: 1,
              },
            },
          },
        },
      }),
      orderBy: { lastName: 'asc' },
    });

    const data = authors.map((author) => this.formatAuthor(author, includeRecentPosts));

    return { data };
  }

  async get(
    organizationId: string,
    slug: string,
    options: ListMetadataOptions
  ): Promise<AuthorListItem> {
    const { includeRecentPosts } = options;

    const author = await prisma.author.findFirst({
      where: { organizationId, slug },
      ...(includeRecentPosts && {
        include: {
          posts: {
            where: {
              status: 'PUBLISHED',
              deletedAt: null,
              // Spec 073: recent posts are what this reader may read
              ...visibleRelated(),
            },
            orderBy: { publishedAt: 'desc' },
            take: 5,
            include: {
              versions: {
                where: { locale: 'en', isDraft: false },
                orderBy: { createdAt: 'desc' },
                take: 1,
              },
            },
          },
        },
      }),
    });

    if (!author) {
      throw ApiError.notFound('Author not found');
    }

    return this.formatAuthor(author, includeRecentPosts);
  }

  private formatAuthor(
    author: {
      slug: string;
      firstName: string;
      lastName: string;
      email: string | null;
      bio: string | null;
      title: string | null;
      profileImage: string | null;
      linkedin: string | null;
      facebook: string | null;
      twitter: string | null;
      instagram: string | null;
      pinterest: string | null;
      posts?: Array<{
        slug: string;
        publishedAt: Date | null;
        versions: Array<{ title: string }>;
      }>;
    },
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
      result.recent_posts = author.posts.map((p) => ({
        slug: p.slug,
        title: p.versions[0]?.title ?? p.slug,
        published: p.publishedAt?.toISOString() ?? null,
      }));
    }

    return result;
  }
}

/**
 * Categories service
 */
export class CategoriesService {
  async list(
    organizationId: string,
    options: ListMetadataOptions
  ): Promise<{ data: TaxonomyListItem[] }> {
    const { includeRecentPosts } = options;

    const categories = await prisma.category.findMany({
      where: { organizationId },
      ...(includeRecentPosts && {
        include: {
          posts: {
            where: {
              post: {
                status: 'PUBLISHED',
                deletedAt: null,
                // Spec 073: recent posts are what this reader may read
                ...visibleRelated(),
              },
            },
            take: 5,
            include: {
              post: {
                include: {
                  versions: {
                    where: { locale: 'en', isDraft: false },
                    orderBy: { createdAt: 'desc' },
                    take: 1,
                  },
                },
              },
            },
          },
        },
      }),
      orderBy: { name: 'asc' },
    });

    const data = categories.map((cat) => this.formatTaxonomy(cat, includeRecentPosts));

    return { data };
  }

  async get(
    organizationId: string,
    slug: string,
    options: ListMetadataOptions
  ): Promise<TaxonomyListItem> {
    const { includeRecentPosts } = options;

    const category = await prisma.category.findFirst({
      where: { organizationId, slug },
      ...(includeRecentPosts && {
        include: {
          posts: {
            where: {
              post: {
                status: 'PUBLISHED',
                deletedAt: null,
                // Spec 073: recent posts are what this reader may read
                ...visibleRelated(),
              },
            },
            take: 5,
            include: {
              post: {
                include: {
                  versions: {
                    where: { locale: 'en', isDraft: false },
                    orderBy: { createdAt: 'desc' },
                    take: 1,
                  },
                },
              },
            },
          },
        },
      }),
    });

    if (!category) {
      throw ApiError.notFound('Category not found');
    }

    return this.formatTaxonomy(category, includeRecentPosts);
  }

  private formatTaxonomy(
    item: {
      name: string;
      slug: string;
      posts?: Array<{
        post: {
          slug: string;
          publishedAt: Date | null;
          versions: Array<{ title: string }>;
        };
      }>;
    },
    includeRecentPosts: boolean
  ): TaxonomyListItem {
    const result: TaxonomyListItem = {
      name: item.name,
      slug: item.slug,
    };

    if (includeRecentPosts && item.posts) {
      result.recent_posts = item.posts.map((p) => ({
        slug: p.post.slug,
        title: p.post.versions[0]?.title ?? p.post.slug,
        published: p.post.publishedAt?.toISOString() ?? null,
      }));
    }

    return result;
  }
}

/**
 * Tags service
 */
export class TagsService {
  async list(
    organizationId: string,
    options: ListMetadataOptions
  ): Promise<{ data: TaxonomyListItem[] }> {
    const { includeRecentPosts } = options;

    const tags = await prisma.tag.findMany({
      where: { organizationId },
      ...(includeRecentPosts && {
        include: {
          posts: {
            where: {
              post: {
                status: 'PUBLISHED',
                deletedAt: null,
                // Spec 073: recent posts are what this reader may read
                ...visibleRelated(),
              },
            },
            take: 5,
            include: {
              post: {
                include: {
                  versions: {
                    where: { locale: 'en', isDraft: false },
                    orderBy: { createdAt: 'desc' },
                    take: 1,
                  },
                },
              },
            },
          },
        },
      }),
      orderBy: { name: 'asc' },
    });

    const data = tags.map((tag) => this.formatTaxonomy(tag, includeRecentPosts));

    return { data };
  }

  async get(
    organizationId: string,
    slug: string,
    options: ListMetadataOptions
  ): Promise<TaxonomyListItem> {
    const { includeRecentPosts } = options;

    const tag = await prisma.tag.findFirst({
      where: { organizationId, slug },
      ...(includeRecentPosts && {
        include: {
          posts: {
            where: {
              post: {
                status: 'PUBLISHED',
                deletedAt: null,
                // Spec 073: recent posts are what this reader may read
                ...visibleRelated(),
              },
            },
            take: 5,
            include: {
              post: {
                include: {
                  versions: {
                    where: { locale: 'en', isDraft: false },
                    orderBy: { createdAt: 'desc' },
                    take: 1,
                  },
                },
              },
            },
          },
        },
      }),
    });

    if (!tag) {
      throw ApiError.notFound('Tag not found');
    }

    return this.formatTaxonomy(tag, includeRecentPosts);
  }

  private formatTaxonomy(
    item: {
      name: string;
      slug: string;
      posts?: Array<{
        post: {
          slug: string;
          publishedAt: Date | null;
          versions: Array<{ title: string }>;
        };
      }>;
    },
    includeRecentPosts: boolean
  ): TaxonomyListItem {
    const result: TaxonomyListItem = {
      name: item.name,
      slug: item.slug,
    };

    if (includeRecentPosts && item.posts) {
      result.recent_posts = item.posts.map((p) => ({
        slug: p.post.slug,
        title: p.post.versions[0]?.title ?? p.post.slug,
        published: p.post.publishedAt?.toISOString() ?? null,
      }));
    }

    return result;
  }
}
