import type { FastifyInstance, FastifyRequest, FastifyReply } from 'fastify';
import { z } from 'zod';
import { prisma } from '../../shared/database/client.js';
import { jwtAuth } from '../../shared/middleware/jwt-auth.js';
import { ApiError } from '../../shared/errors/api-error.js';

const createAuthorSchema = z.object({
  first_name: z.string().min(1).max(255),
  last_name: z.string().min(1).max(255),
  slug: z.string().min(1).max(255).regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/),
  email: z.string().email().optional(),
  bio: z.string().max(5000).optional(),
  title: z.string().max(255).optional(),
  profile_image: z.string().url().optional(),
  linkedin_url: z.string().url().optional(),
  twitter_handle: z.string().max(100).optional(),
  facebook_url: z.string().url().optional(),
  instagram_handle: z.string().max(100).optional(),
  pinterest_url: z.string().url().optional(),
});

const updateAuthorSchema = z.object({
  first_name: z.string().min(1).max(255).optional(),
  last_name: z.string().min(1).max(255).optional(),
  email: z.string().email().optional().nullable(),
  bio: z.string().max(5000).optional().nullable(),
  title: z.string().max(255).optional().nullable(),
  profile_image: z.string().url().optional().nullable(),
  linkedin_url: z.string().url().optional().nullable(),
  twitter_handle: z.string().max(100).optional().nullable(),
  facebook_url: z.string().url().optional().nullable(),
  instagram_handle: z.string().max(100).optional().nullable(),
  pinterest_url: z.string().url().optional().nullable(),
});

interface AuthorWithCount {
  id: string;
  slug: string;
  firstName: string;
  lastName: string;
  email: string | null;
  bio: string | null;
  title: string | null;
  profileImage: string | null;
  linkedin: string | null;
  twitter: string | null;
  facebook: string | null;
  instagram: string | null;
  pinterest: string | null;
  createdAt: Date;
  updatedAt: Date;
  _count?: { posts: number };
}

function formatAuthor(author: AuthorWithCount) {
  return {
    id: author.id,
    slug: author.slug,
    first_name: author.firstName,
    last_name: author.lastName,
    email: author.email,
    bio: author.bio,
    title: author.title,
    profile_image: author.profileImage,
    linkedin_url: author.linkedin,
    twitter_handle: author.twitter,
    facebook_url: author.facebook,
    instagram_handle: author.instagram,
    pinterest_url: author.pinterest,
    post_count: author._count?.posts ?? 0,
    created_at: author.createdAt.toISOString(),
    updated_at: author.updatedAt.toISOString(),
  };
}

export async function authorsRoutes(fastify: FastifyInstance): Promise<void> {
  /**
   * GET /v2/admin/authors
   * List all authors
   */
  fastify.get('/', {
    preHandler: jwtAuth(),
    schema: {
      tags: ['Admin Authors'],
      summary: 'List all authors',
      security: [{ bearerAuth: [] }],
      response: {
        200: {
          type: 'object',
          properties: {
            data: {
              type: 'array',
              items: {
                type: 'object',
                properties: {
                  id: { type: 'string' },
                  slug: { type: 'string' },
                  first_name: { type: 'string' },
                  last_name: { type: 'string' },
                  email: { type: 'string', nullable: true },
                  bio: { type: 'string', nullable: true },
                  title: { type: 'string', nullable: true },
                  profile_image: { type: 'string', nullable: true },
                  post_count: { type: 'integer' },
                  created_at: { type: 'string', format: 'date-time' },
                },
              },
            },
          },
        },
      },
    },
  }, async (request: FastifyRequest, _reply: FastifyReply) => {
    const organizationId = request.user!.organizationId;

    const authors = await prisma.author.findMany({
      where: { organizationId },
      include: {
        _count: {
          select: { posts: true },
        },
      },
      orderBy: { lastName: 'asc' },
    });

    return {
      data: authors.map(formatAuthor),
    };
  });

  /**
   * GET /v2/admin/authors/:id
   * Get a single author
   */
  fastify.get<{ Params: { id: string } }>('/:id', {
    preHandler: jwtAuth(),
    schema: {
      tags: ['Admin Authors'],
      summary: 'Get author by ID',
      security: [{ bearerAuth: [] }],
      params: {
        type: 'object',
        required: ['id'],
        properties: {
          id: { type: 'string' },
        },
      },
      response: {
        200: {
          type: 'object',
          properties: {
            data: {
              type: 'object',
              properties: {
                id: { type: 'string' },
                slug: { type: 'string' },
                first_name: { type: 'string' },
                last_name: { type: 'string' },
                email: { type: 'string', nullable: true },
                bio: { type: 'string', nullable: true },
                title: { type: 'string', nullable: true },
                profile_image: { type: 'string', nullable: true },
                linkedin_url: { type: 'string', nullable: true },
                twitter_handle: { type: 'string', nullable: true },
                post_count: { type: 'integer' },
                created_at: { type: 'string', format: 'date-time' },
              },
            },
          },
        },
      },
    },
  }, async (request: FastifyRequest<{ Params: { id: string } }>, _reply: FastifyReply) => {
    const organizationId = request.user!.organizationId;
    const { id } = request.params;

    const author = await prisma.author.findFirst({
      where: { id, organizationId },
      include: {
        _count: {
          select: { posts: true },
        },
      },
    });

    if (!author) {
      throw ApiError.notFound('Author');
    }

    return {
      data: formatAuthor(author),
    };
  });

  /**
   * POST /v2/admin/authors
   * Create a new author
   */
  fastify.post('/', {
    preHandler: jwtAuth(['OWNER', 'ADMIN', 'EDITOR']),
    schema: {
      tags: ['Admin Authors'],
      summary: 'Create a new author',
      security: [{ bearerAuth: [] }],
      body: {
        type: 'object',
        required: ['first_name', 'last_name', 'slug'],
        properties: {
          first_name: { type: 'string', minLength: 1, maxLength: 255 },
          last_name: { type: 'string', minLength: 1, maxLength: 255 },
          slug: { type: 'string', minLength: 1, maxLength: 255 },
          email: { type: 'string', format: 'email' },
          bio: { type: 'string', maxLength: 5000 },
          title: { type: 'string', maxLength: 255 },
          profile_image: { type: 'string', format: 'uri' },
          linkedin_url: { type: 'string', format: 'uri' },
          twitter_handle: { type: 'string', maxLength: 100 },
        },
      },
      response: {
        201: {
          type: 'object',
          properties: {
            data: {
              type: 'object',
              properties: {
                id: { type: 'string' },
                slug: { type: 'string' },
                first_name: { type: 'string' },
                last_name: { type: 'string' },
                email: { type: 'string', nullable: true },
                created_at: { type: 'string', format: 'date-time' },
              },
            },
          },
        },
      },
    },
  }, async (request: FastifyRequest, reply: FastifyReply) => {
    const organizationId = request.user!.organizationId;
    const validation = createAuthorSchema.safeParse(request.body);

    if (!validation.success) {
      throw ApiError.badRequest('Invalid request body', {
        errors: validation.error.flatten().fieldErrors,
      });
    }

    const {
      first_name,
      last_name,
      slug,
      email,
      bio,
      title,
      profile_image,
      linkedin_url,
      twitter_handle,
      facebook_url,
      instagram_handle,
      pinterest_url,
    } = validation.data;

    // Check if slug already exists
    const existing = await prisma.author.findFirst({
      where: { slug, organizationId },
    });

    if (existing) {
      throw ApiError.alreadyExists('Author', 'slug', slug);
    }

    const author = await prisma.author.create({
      data: {
        firstName: first_name,
        lastName: last_name,
        slug,
        email: email ?? null,
        bio: bio ?? null,
        title: title ?? null,
        profileImage: profile_image ?? null,
        linkedin: linkedin_url ?? null,
        twitter: twitter_handle ?? null,
        facebook: facebook_url ?? null,
        instagram: instagram_handle ?? null,
        pinterest: pinterest_url ?? null,
        organizationId,
      },
    });

    reply.status(201);
    return {
      data: formatAuthor({ ...author, _count: { posts: 0 } }),
    };
  });

  /**
   * PATCH /v2/admin/authors/:id
   * Update an author
   */
  fastify.patch<{ Params: { id: string } }>('/:id', {
    preHandler: jwtAuth(['OWNER', 'ADMIN', 'EDITOR']),
    schema: {
      tags: ['Admin Authors'],
      summary: 'Update author',
      security: [{ bearerAuth: [] }],
      params: {
        type: 'object',
        required: ['id'],
        properties: {
          id: { type: 'string' },
        },
      },
      body: {
        type: 'object',
        properties: {
          first_name: { type: 'string', minLength: 1, maxLength: 255 },
          last_name: { type: 'string', minLength: 1, maxLength: 255 },
          email: { type: 'string', format: 'email', nullable: true },
          bio: { type: 'string', maxLength: 5000, nullable: true },
          title: { type: 'string', maxLength: 255, nullable: true },
          profile_image: { type: 'string', format: 'uri', nullable: true },
          linkedin_url: { type: 'string', format: 'uri', nullable: true },
          twitter_handle: { type: 'string', maxLength: 100, nullable: true },
        },
      },
      response: {
        200: {
          type: 'object',
          properties: {
            data: {
              type: 'object',
              properties: {
                id: { type: 'string' },
                slug: { type: 'string' },
                first_name: { type: 'string' },
                last_name: { type: 'string' },
                post_count: { type: 'integer' },
              },
            },
          },
        },
      },
    },
  }, async (request: FastifyRequest<{ Params: { id: string } }>, _reply: FastifyReply) => {
    const organizationId = request.user!.organizationId;
    const { id } = request.params;

    const validation = updateAuthorSchema.safeParse(request.body);
    if (!validation.success) {
      throw ApiError.badRequest('Invalid request body', {
        errors: validation.error.flatten().fieldErrors,
      });
    }

    const {
      first_name,
      last_name,
      email,
      bio,
      title,
      profile_image,
      linkedin_url,
      twitter_handle,
      facebook_url,
      instagram_handle,
      pinterest_url,
    } = validation.data;

    // Find existing author
    const existing = await prisma.author.findFirst({
      where: { id, organizationId },
    });

    if (!existing) {
      throw ApiError.notFound('Author');
    }

    const updateData: Record<string, unknown> = {};
    if (first_name !== undefined) updateData.firstName = first_name;
    if (last_name !== undefined) updateData.lastName = last_name;
    if (email !== undefined) updateData.email = email;
    if (bio !== undefined) updateData.bio = bio;
    if (title !== undefined) updateData.title = title;
    if (profile_image !== undefined) updateData.profileImage = profile_image;
    if (linkedin_url !== undefined) updateData.linkedin = linkedin_url;
    if (twitter_handle !== undefined) updateData.twitter = twitter_handle;
    if (facebook_url !== undefined) updateData.facebook = facebook_url;
    if (instagram_handle !== undefined) updateData.instagram = instagram_handle;
    if (pinterest_url !== undefined) updateData.pinterest = pinterest_url;

    const author = await prisma.author.update({
      where: { id },
      data: updateData,
      include: {
        _count: {
          select: { posts: true },
        },
      },
    });

    return {
      data: formatAuthor(author),
    };
  });

  /**
   * DELETE /v2/admin/authors/:id
   * Delete an author
   */
  fastify.delete<{ Params: { id: string } }>('/:id', {
    preHandler: jwtAuth(['OWNER', 'ADMIN']),
    schema: {
      tags: ['Admin Authors'],
      summary: 'Delete author',
      security: [{ bearerAuth: [] }],
      params: {
        type: 'object',
        required: ['id'],
        properties: {
          id: { type: 'string' },
        },
      },
      response: {
        204: {
          type: 'null',
        },
      },
    },
  }, async (request: FastifyRequest<{ Params: { id: string } }>, reply: FastifyReply) => {
    const organizationId = request.user!.organizationId;
    const { id } = request.params;

    // Find existing author with post count
    const existing = await prisma.author.findFirst({
      where: { id, organizationId },
      include: {
        _count: {
          select: { posts: true },
        },
      },
    });

    if (!existing) {
      throw ApiError.notFound('Author');
    }

    // Cannot delete author with posts
    if (existing._count.posts > 0) {
      throw ApiError.badRequest(
        `Cannot delete author with existing posts. Please reassign or delete ${existing._count.posts} post(s) first.`
      );
    }

    await prisma.author.delete({
      where: { id },
    });

    reply.status(204);
    return null;
  });
}
