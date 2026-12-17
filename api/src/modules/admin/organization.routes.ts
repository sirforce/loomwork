import type { FastifyInstance, FastifyRequest, FastifyReply } from 'fastify';
import type { Prisma } from '@prisma/client';
import { z } from 'zod';
import { prisma } from '../../shared/database/client.js';
import { jwtAuth } from '../../shared/middleware/jwt-auth.js';
import { ApiError } from '../../shared/errors/api-error.js';

const updateOrganizationSchema = z.object({
  name: z.string().min(1).max(255).optional(),
  settings: z.record(z.unknown()).optional(),
});

interface OrganizationSettings {
  locales?: string[];
  default_locale?: string;
  blog_base_url?: string;
  blog_title?: string;
  blog_description?: string;
  timezone?: string;
  posts_per_feed?: number;
  include_full_content?: boolean;
  [key: string]: unknown;
}

function formatOrganization(org: {
  id: string;
  name: string;
  slug: string;
  settings: unknown;
  createdAt: Date;
}) {
  return {
    id: org.id,
    name: org.name,
    slug: org.slug,
    settings: org.settings as OrganizationSettings,
    created_at: org.createdAt.toISOString(),
  };
}

export async function organizationRoutes(fastify: FastifyInstance): Promise<void> {
  /**
   * GET /v2/admin/organization
   * Get current organization
   */
  fastify.get('/', {
    preHandler: jwtAuth(),
    schema: {
      tags: ['Admin Organization'],
      summary: 'Get current organization',
      security: [{ bearerAuth: [] }],
      response: {
        200: {
          type: 'object',
          properties: {
            data: {
              type: 'object',
              properties: {
                id: { type: 'string' },
                name: { type: 'string' },
                slug: { type: 'string' },
                settings: { type: 'object' },
                created_at: { type: 'string', format: 'date-time' },
              },
            },
          },
        },
      },
    },
  }, async (request: FastifyRequest, _reply: FastifyReply) => {
    const organizationId = request.user!.organizationId;

    const org = await prisma.organization.findUnique({
      where: { id: organizationId },
    });

    if (!org) {
      throw ApiError.notFound('Organization');
    }

    return {
      data: formatOrganization(org),
    };
  });

  /**
   * PATCH /v2/admin/organization
   * Update organization settings
   */
  fastify.patch('/', {
    preHandler: jwtAuth(['OWNER', 'ADMIN']),
    schema: {
      tags: ['Admin Organization'],
      summary: 'Update organization settings',
      security: [{ bearerAuth: [] }],
      body: {
        type: 'object',
        properties: {
          name: { type: 'string', minLength: 1, maxLength: 255 },
          settings: { type: 'object' },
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
                name: { type: 'string' },
                slug: { type: 'string' },
                settings: { type: 'object' },
                created_at: { type: 'string', format: 'date-time' },
              },
            },
          },
        },
      },
    },
  }, async (request: FastifyRequest, _reply: FastifyReply) => {
    const organizationId = request.user!.organizationId;
    const validation = updateOrganizationSchema.safeParse(request.body);

    if (!validation.success) {
      throw ApiError.badRequest('Invalid request body', {
        errors: validation.error.flatten().fieldErrors,
      });
    }

    const { name, settings: newSettings } = validation.data;

    // Get current organization
    const currentOrg = await prisma.organization.findUnique({
      where: { id: organizationId },
    });

    if (!currentOrg) {
      throw ApiError.notFound('Organization');
    }

    // Merge settings (locales can only be added, not removed)
    const currentSettings = (currentOrg.settings as OrganizationSettings) || {};
    let mergedSettings = currentSettings;

    if (newSettings) {
      mergedSettings = { ...currentSettings, ...newSettings };

      // Ensure locales are only added, not removed
      if (newSettings.locales && currentSettings.locales) {
        const existingLocales = new Set(currentSettings.locales);
        const newLocales = newSettings.locales as string[];
        mergedSettings.locales = [...existingLocales, ...newLocales.filter(l => !existingLocales.has(l))];
      }
    }

    const updatedOrg = await prisma.organization.update({
      where: { id: organizationId },
      data: {
        ...(name && { name }),
        settings: mergedSettings as Prisma.InputJsonValue,
      },
    });

    return {
      data: formatOrganization(updatedOrg),
    };
  });
}
