import type { FastifyInstance, FastifyRequest, FastifyReply } from 'fastify';
import type { Prisma } from '@prisma/client';
import { z } from 'zod';
import { prisma } from '../../shared/database/client.js';
import { jwtAuth } from '../../shared/middleware/jwt-auth.js';
import { ApiError } from '../../shared/errors/api-error.js';

/** Settings keys this route may change. Reserved keys (provisioning, site, forms, retention, commerce, …) change only through their own routes or /v2/internal. */
const ORGANIZATION_SETTINGS_ALLOWLIST = [
  'locales',
  'default_locale',
  'blog_base_url',
  'blog_title',
  'blog_description',
  'timezone',
  'posts_per_feed',
  'include_full_content',
] as const;

const RESERVED_SETTINGS_KEYS = [
  'provisioning',
  'site',
  'forms',
  'retention',
  'commerce',
  'auditRetention',
  'audit_retention',
] as const;

const updateOrganizationSchema = z.object({
  name: z.string().min(1).max(255).optional(),
  settings: z.record(z.string(), z.unknown()).optional(),
});

function pickAllowedSettings(input: Record<string, unknown>): Record<string, unknown> {
  const reserved = RESERVED_SETTINGS_KEYS.filter((k) => k in input);
  if (reserved.length) {
    throw ApiError.badRequest(
      `settings may not set reserved keys: ${reserved.join(', ')}. Use the dedicated routes or provisioning.`,
      { code: 'RESERVED_SETTINGS_KEY', keys: reserved }
    );
  }
  const out: Record<string, unknown> = {};
  for (const key of ORGANIZATION_SETTINGS_ALLOWLIST) {
    if (key in input) out[key] = input[key];
  }
  const unknown = Object.keys(input).filter((k) => !(ORGANIZATION_SETTINGS_ALLOWLIST as readonly string[]).includes(k));
  if (unknown.length) {
    throw ApiError.badRequest(
      `settings may only include: ${ORGANIZATION_SETTINGS_ALLOWLIST.join(', ')}. Unknown: ${unknown.join(', ')}`,
      { code: 'UNKNOWN_SETTINGS_KEY', keys: unknown }
    );
  }
  return out;
}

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
      const allowed = pickAllowedSettings(newSettings as Record<string, unknown>);
      // Keep reserved keys from the current settings; never take them from the body
      mergedSettings = { ...currentSettings, ...allowed };

      // Ensure locales are only added, not removed
      if (allowed.locales && currentSettings.locales) {
        const existingLocales = new Set(currentSettings.locales);
        const newLocales = allowed.locales as string[];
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
