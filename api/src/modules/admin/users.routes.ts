import type { FastifyInstance, FastifyRequest, FastifyReply } from 'fastify';
import { z } from 'zod';
import { prisma } from '../../shared/database/client.js';
import { jwtAuth } from '../../shared/middleware/jwt-auth.js';
import { hashPassword } from '../../shared/auth/password.js';
import { ApiError } from '../../shared/errors/api-error.js';
import crypto from 'crypto';

const inviteUserSchema = z.object({
  email: z.string().email(),
  first_name: z.string().min(1).max(255),
  last_name: z.string().min(1).max(255),
  role: z.enum(['ADMIN', 'EDITOR', 'VIEWER']),
});

const updateUserSchema = z.object({
  first_name: z.string().min(1).max(255).optional(),
  last_name: z.string().min(1).max(255).optional(),
  role: z.enum(['ADMIN', 'EDITOR', 'VIEWER']).optional(),
  is_active: z.boolean().optional(),
});

function formatUser(user: {
  id: string;
  email: string;
  name: string;
  firstName: string | null;
  lastName: string | null;
  role: string;
  isActive: boolean;
  lastLoginAt: Date | null;
  createdAt: Date;
}) {
  return {
    id: user.id,
    email: user.email,
    first_name: user.firstName || user.name.split(' ')[0] || '',
    last_name: user.lastName || user.name.split(' ').slice(1).join(' ') || '',
    role: user.role,
    is_active: user.isActive,
    last_login_at: user.lastLoginAt?.toISOString() || null,
    created_at: user.createdAt.toISOString(),
  };
}

export async function usersRoutes(fastify: FastifyInstance): Promise<void> {
  /**
   * GET /v2/admin/users
   * List all users in organization
   */
  fastify.get('/', {
    preHandler: jwtAuth(['OWNER', 'ADMIN']),
    schema: {
      tags: ['Admin Users'],
      summary: 'List all users',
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
                  email: { type: 'string' },
                  first_name: { type: 'string' },
                  last_name: { type: 'string' },
                  role: { type: 'string' },
                  is_active: { type: 'boolean' },
                  last_login_at: { type: 'string', format: 'date-time', nullable: true },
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

    const users = await prisma.user.findMany({
      where: { organizationId },
      orderBy: { createdAt: 'asc' },
    });

    return {
      data: users.map(formatUser),
    };
  });

  /**
   * GET /v2/admin/users/:id
   * Get a single user
   */
  fastify.get<{ Params: { id: string } }>('/:id', {
    preHandler: jwtAuth(['OWNER', 'ADMIN']),
    schema: {
      tags: ['Admin Users'],
      summary: 'Get user by ID',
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
                email: { type: 'string' },
                first_name: { type: 'string' },
                last_name: { type: 'string' },
                role: { type: 'string' },
                is_active: { type: 'boolean' },
                last_login_at: { type: 'string', format: 'date-time', nullable: true },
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

    const user = await prisma.user.findFirst({
      where: { id, organizationId },
    });

    if (!user) {
      throw ApiError.notFound('User');
    }

    return {
      data: formatUser(user),
    };
  });

  /**
   * POST /v2/admin/users/invite
   * Invite a new user
   */
  fastify.post('/invite', {
    preHandler: jwtAuth(['OWNER', 'ADMIN']),
    schema: {
      tags: ['Admin Users'],
      summary: 'Invite a new user',
      security: [{ bearerAuth: [] }],
      body: {
        type: 'object',
        required: ['email', 'first_name', 'last_name', 'role'],
        properties: {
          email: { type: 'string', format: 'email' },
          first_name: { type: 'string', minLength: 1, maxLength: 255 },
          last_name: { type: 'string', minLength: 1, maxLength: 255 },
          role: { type: 'string', enum: ['ADMIN', 'EDITOR', 'VIEWER'] },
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
                email: { type: 'string' },
                first_name: { type: 'string' },
                last_name: { type: 'string' },
                role: { type: 'string' },
                temporary_password: { type: 'string' },
              },
            },
            message: { type: 'string' },
          },
        },
      },
    },
  }, async (request: FastifyRequest, reply: FastifyReply) => {
    const organizationId = request.user!.organizationId;
    const validation = inviteUserSchema.safeParse(request.body);

    if (!validation.success) {
      throw ApiError.badRequest('Invalid request body', {
        errors: validation.error.flatten().fieldErrors,
      });
    }

    const { email, first_name, last_name, role } = validation.data;

    // Check if user already exists
    const existingUser = await prisma.user.findUnique({
      where: { email },
    });

    if (existingUser) {
      throw ApiError.alreadyExists('User', 'email', email);
    }

    // Generate temporary password
    const temporaryPassword = crypto.randomBytes(12).toString('base64url');
    const hashedPassword = await hashPassword(temporaryPassword);

    const user = await prisma.user.create({
      data: {
        email,
        name: `${first_name} ${last_name}`,
        firstName: first_name,
        lastName: last_name,
        password: hashedPassword,
        role: role as 'ADMIN' | 'EDITOR' | 'VIEWER',
        organizationId,
        isActive: true,
      },
    });

    // TODO: Send invitation email with temporary password

    reply.status(201);
    return {
      data: {
        id: user.id,
        email: user.email,
        first_name: user.firstName,
        last_name: user.lastName,
        role: user.role,
        temporary_password: temporaryPassword, // Only returned once at creation
      },
      message: 'User invited successfully. Please share the temporary password securely.',
    };
  });

  /**
   * PATCH /v2/admin/users/:id
   * Update a user
   */
  fastify.patch<{ Params: { id: string } }>('/:id', {
    preHandler: jwtAuth(['OWNER', 'ADMIN']),
    schema: {
      tags: ['Admin Users'],
      summary: 'Update user',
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
          role: { type: 'string', enum: ['ADMIN', 'EDITOR', 'VIEWER'] },
          is_active: { type: 'boolean' },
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
                email: { type: 'string' },
                first_name: { type: 'string' },
                last_name: { type: 'string' },
                role: { type: 'string' },
                is_active: { type: 'boolean' },
              },
            },
          },
        },
      },
    },
  }, async (request: FastifyRequest<{ Params: { id: string } }>, _reply: FastifyReply) => {
    const organizationId = request.user!.organizationId;
    const currentUserId = request.user!.id;
    const { id } = request.params;

    const validation = updateUserSchema.safeParse(request.body);
    if (!validation.success) {
      throw ApiError.badRequest('Invalid request body', {
        errors: validation.error.flatten().fieldErrors,
      });
    }

    const { first_name, last_name, role, is_active } = validation.data;

    // Find the user
    const user = await prisma.user.findFirst({
      where: { id, organizationId },
    });

    if (!user) {
      throw ApiError.notFound('User');
    }

    // Cannot change OWNER role (updateUserSchema never allows 'OWNER' as a role)
    if (user.role === 'OWNER' && role) {
      throw ApiError.forbidden('Cannot change the role of the organization owner');
    }

    // Cannot deactivate the OWNER (an ADMIN must not lock the tenant out)
    if (user.role === 'OWNER' && is_active === false) {
      throw ApiError.forbidden('Cannot deactivate the organization owner');
    }

    // Cannot deactivate yourself
    if (id === currentUserId && is_active === false) {
      throw ApiError.badRequest('Cannot deactivate your own account');
    }

    const updateData: Record<string, unknown> = {};
    if (first_name !== undefined) {
      updateData.firstName = first_name;
    }
    if (last_name !== undefined) {
      updateData.lastName = last_name;
    }
    if (first_name !== undefined || last_name !== undefined) {
      updateData.name = `${first_name || user.firstName || ''} ${last_name || user.lastName || ''}`.trim();
    }
    if (role !== undefined) {
      updateData.role = role;
    }
    if (is_active !== undefined) {
      updateData.isActive = is_active;
    }

    const updatedUser = await prisma.user.update({
      where: { id },
      data: updateData,
    });

    return {
      data: formatUser(updatedUser),
    };
  });

  /**
   * DELETE /v2/admin/users/:id
   * Remove a user
   */
  fastify.delete<{ Params: { id: string } }>('/:id', {
    preHandler: jwtAuth(['OWNER', 'ADMIN']),
    schema: {
      tags: ['Admin Users'],
      summary: 'Remove user',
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
    const currentUserId = request.user!.id;
    const { id } = request.params;

    // Cannot delete yourself
    if (id === currentUserId) {
      throw ApiError.badRequest('Cannot delete your own account');
    }

    // Find the user
    const user = await prisma.user.findFirst({
      where: { id, organizationId },
    });

    if (!user) {
      throw ApiError.notFound('User');
    }

    // Cannot delete OWNER
    if (user.role === 'OWNER') {
      throw ApiError.forbidden('Cannot remove the organization owner');
    }

    await prisma.user.delete({
      where: { id },
    });

    reply.status(204);
    return null;
  });
}
