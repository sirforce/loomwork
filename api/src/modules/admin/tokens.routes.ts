import type { FastifyInstance, FastifyRequest, FastifyReply } from 'fastify';
import { z } from 'zod';
import { prisma } from '../../shared/database/client.js';
import { generateApiToken, hashToken } from '../../shared/auth/token.js';
import { jwtAuth } from '../../shared/middleware/jwt-auth.js';
import { ApiError } from '../../shared/errors/api-error.js';

// Validation schemas
const createTokenSchema = z.object({
  name: z.string().min(1).max(255),
  type: z.enum(['READ', 'WRITE']),
  expiresAt: z.string().datetime().optional(),
});

export async function adminTokenRoutes(fastify: FastifyInstance): Promise<void> {
  /**
   * GET /v2/admin/tokens
   * List all API tokens for the organization
   */
  fastify.get('/', {
    preHandler: jwtAuth(),
    schema: {
      tags: ['Admin Tokens'],
      summary: 'List API tokens',
      security: [{ bearerAuth: [] }],
      response: {
        200: {
          type: 'object',
          properties: {
            tokens: {
              type: 'array',
              items: {
                type: 'object',
                properties: {
                  id: { type: 'string' },
                  name: { type: 'string' },
                  type: { type: 'string', enum: ['READ', 'WRITE'] },
                  createdAt: { type: 'string', format: 'date-time' },
                  expiresAt: { type: 'string', format: 'date-time', nullable: true },
                  lastUsedAt: { type: 'string', format: 'date-time', nullable: true },
                },
              },
            },
          },
        },
      },
    },
  }, async (request: FastifyRequest, _reply: FastifyReply) => {
    const organizationId = request.user!.organizationId;

    const tokens = await prisma.apiToken.findMany({
      where: { organizationId },
      select: {
        id: true,
        name: true,
        type: true,
        createdAt: true,
        expiresAt: true,
        lastUsedAt: true,
      },
      orderBy: { createdAt: 'desc' },
    });

    return { tokens };
  });

  /**
   * POST /v2/admin/tokens
   * Create a new API token
   */
  fastify.post('/', {
    preHandler: jwtAuth(['OWNER', 'ADMIN']),
    schema: {
      tags: ['Admin Tokens'],
      summary: 'Create API token',
      security: [{ bearerAuth: [] }],
      body: {
        type: 'object',
        required: ['name', 'type'],
        properties: {
          name: { type: 'string', minLength: 1, maxLength: 255 },
          type: { type: 'string', enum: ['READ', 'WRITE'] },
          expiresAt: { type: 'string', format: 'date-time' },
        },
      },
      response: {
        201: {
          type: 'object',
          properties: {
            token: { type: 'string', description: 'The plain text token - store securely, shown only once' },
            apiToken: {
              type: 'object',
              properties: {
                id: { type: 'string' },
                name: { type: 'string' },
                type: { type: 'string' },
                createdAt: { type: 'string', format: 'date-time' },
                expiresAt: { type: 'string', format: 'date-time', nullable: true },
              },
            },
          },
        },
      },
    },
  }, async (request: FastifyRequest, reply: FastifyReply) => {
    const validation = createTokenSchema.safeParse(request.body);
    if (!validation.success) {
      throw ApiError.badRequest('Invalid request body', {
        errors: validation.error.flatten().fieldErrors,
      });
    }

    const { name, type, expiresAt } = validation.data;
    const organizationId = request.user!.organizationId;

    // Generate the plain text token
    const plainToken = generateApiToken(type);
    const hashedToken = hashToken(plainToken);
    const tokenPrefix = plainToken.substring(0, 8);

    // Create token in database
    const apiToken = await prisma.apiToken.create({
      data: {
        name,
        type,
        token: hashedToken,
        tokenPrefix,
        organizationId,
        expiresAt: expiresAt ? new Date(expiresAt) : null,
      },
    });

    reply.status(201);
    return {
      // Return plain token only on creation - this is the only time it's visible
      token: plainToken,
      apiToken: {
        id: apiToken.id,
        name: apiToken.name,
        type: apiToken.type,
        createdAt: apiToken.createdAt,
        expiresAt: apiToken.expiresAt,
      },
    };
  });

  /**
   * DELETE /v2/admin/tokens/:id
   * Revoke/delete an API token
   */
  fastify.delete('/:id', {
    preHandler: jwtAuth(['OWNER', 'ADMIN']),
    schema: {
      tags: ['Admin Tokens'],
      summary: 'Delete API token',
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
            message: { type: 'string' },
          },
        },
      },
    },
  }, async (request, _reply) => {
    const { id } = request.params as { id: string };
    const organizationId = request.user!.organizationId;

    // Find token and verify it belongs to user's organization
    const token = await prisma.apiToken.findUnique({
      where: { id },
    });

    if (!token || token.organizationId !== organizationId) {
      throw ApiError.notFound('Token', id);
    }

    // Delete the token
    await prisma.apiToken.delete({
      where: { id },
    });

    return {
      message: 'Token deleted successfully',
    };
  });
}
