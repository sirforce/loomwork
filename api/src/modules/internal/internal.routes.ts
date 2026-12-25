/**
 * Internal provisioning routes (spec 049), used by the Admin UI to give each of
 * its environments an organization here and to register its API keys.
 *
 * Authenticated with a shared secret (PROVISIONING_SECRET); the routes reject
 * every request when the secret is not configured.
 */
import { timingSafeEqual, createHash } from 'node:crypto';
import { requestShareCards } from '../share-cards/request.js';
import { markAuth } from '../../shared/http/auth-mark.js';
import { guardRoutes } from '../../shared/http/route-inventory.js';
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import { z } from 'zod';
import type { Prisma } from '@prisma/client';
import { prisma } from '../../shared/database/client.js';
import { ApiError } from '../../shared/errors/api-error.js';
import { getTokenType, hashToken, isValidTokenFormat } from '../../shared/auth/token.js';
import { siteSettingsSchema } from '../seo/seo.schemas.js';
import { applySiteDefaults } from '../seo/site.service.js';
import type { SiteSettings } from '../seo/seo.types.js';
import { AUDIT_RETENTION_OPTIONS, retentionCutoff } from '../../shared/audit/retention.js';
import { readRetention, retentionSchema, setRetention } from '../retention/retention.service.js';
import '../../shared/audit/request-augment.js';
import { previewService } from '../preview/preview.service.js';
import { clearBackupKey, setBackupKey, setBackupPassword } from '../transfer/backup-key.service.js';

function digest(value: string): Buffer {
  return createHash('sha256').update(value).digest();
}

async function requireProvisioningSecret(request: FastifyRequest): Promise<void> {
  const secret = process.env.PROVISIONING_SECRET;
  const header = request.headers.authorization ?? '';
  const supplied = header.startsWith('Bearer ') ? header.slice(7) : '';
  // Compare fixed-length digests so the check takes the same time for any input
  if (!secret || !supplied || !timingSafeEqual(digest(secret), digest(supplied))) {
    throw ApiError.unauthorized('Invalid provisioning credentials');
  }
  request.provisioning = true; // Audit: X-Loomwork-Actor is trusted from here (spec 056)
}

const slugField = z
  .string()
  .min(1)
  .max(200)
  .regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/);

const orgBody = z.object({
  name: z.string().min(1).max(255),
  slug: slugField,
  /** Spec 058: the Admin tenant and environment, for the nightly backup layout */
  tenant_slug: slugField.optional(),
  environment_slug: slugField.optional(),
  /**
   * Spec 078: the Admin UI's id of the tenant this environment belongs to. Environments of one tenant may copy
   * and sync between each other; before this was sent, the API learned it only from the first signed request.
   */
  tenant_id: z.string().regex(/^[A-Za-z0-9_-]{1,100}$/).optional(),
});

type JsonObject = Record<string, unknown>;
const asObject = (value: unknown): JsonObject =>
  value && typeof value === 'object' && !Array.isArray(value) ? (value as JsonObject) : {};

/**
 * Merge the tenant and environment slugs into settings.provisioning, keeping every
 * other settings key. Returns null when nothing changes.
 */
function mergeProvisioning(settings: unknown, slugs: { tenant_slug?: string | undefined; environment_slug?: string | undefined }): JsonObject | null {
  const current = asObject(settings);
  const provisioning = asObject(current.provisioning);
  const next: JsonObject = {
    ...provisioning,
    ...(slugs.tenant_slug && { tenant_slug: slugs.tenant_slug }),
    ...(slugs.environment_slug && { environment_slug: slugs.environment_slug }),
  };
  const changed = Object.keys(next).some((k) => next[k] !== provisioning[k]);
  return changed ? { ...current, provisioning: next } : null;
}

const tokenBody = z.object({
  token: z.string(),
  type: z.enum(['READ', 'WRITE']),
  name: z.string().min(1).max(255),
  /** ISO 8601 date-time, or null to clear. Present on update of an existing token. */
  expires_at: z.union([z.string().datetime(), z.null()]).optional(),
});

const formsSettingsBody = z.object({ notify_to: z.string().trim().email().max(320).nullable() }).strict();

const retentionBody = z.object({ retention: z.enum(AUDIT_RETENTION_OPTIONS) });

type ExternalIdParams = { Params: { externalId: string } };

async function findOrganization(externalId: string, request?: FastifyRequest) {
  const org = await prisma.organization.findUnique({ where: { externalId } });
  if (!org) throw ApiError.notFound(`Organization for environment ${externalId}`);
  if (request) request.auditContext = { ...request.auditContext, organizationId: org.id };
  return org;
}

/** A slug no other organization uses: the requested one, or with -2, -3, ... */
async function freeSlug(slug: string, externalId: string): Promise<string> {
  for (let n = 1; ; n++) {
    const candidate = n === 1 ? slug : `${slug}-${n}`;
    const taken = await prisma.organization.findFirst({
      where: { slug: candidate, NOT: { externalId } },
      select: { id: true },
    });
    if (!taken) return candidate;
  }
}

export async function internalRoutes(fastify: FastifyInstance): Promise<void> {
  // On every route of this plugin (and visible to the route inventory, unlike a plugin-wide hook)
  guardRoutes(fastify, markAuth(requireProvisioningSecret, 'provisioning'));

  fastify.put<ExternalIdParams>(
    '/organizations/:externalId',
    { schema: { hide: true } },
    async (request) => {
      const parsed = orgBody.safeParse(request.body);
      if (!parsed.success) throw ApiError.validationError(parsed.error.flatten().fieldErrors);
      const { externalId } = request.params;

      const slug = await freeSlug(parsed.data.slug, externalId);
      const org = await prisma.organization.upsert({
        where: { externalId },
        create: { externalId, name: parsed.data.name, slug, ...(parsed.data.tenant_id && { tenantExternalId: parsed.data.tenant_id }) },
        update: { name: parsed.data.name, ...(parsed.data.tenant_id && { tenantExternalId: parsed.data.tenant_id }) },
      });
      const settings = mergeProvisioning(org.settings, parsed.data);
      if (settings) {
        await prisma.organization.update({ where: { id: org.id }, data: { settings: settings as Prisma.InputJsonValue } });
      }
      request.auditContext = { organizationId: org.id, resourceName: org.name };
      return { data: { id: org.id, external_id: org.externalId, name: org.name, slug: org.slug } };
    }
  );

  fastify.post<ExternalIdParams>(
    '/organizations/:externalId/tokens',
    { schema: { hide: true } },
    async (request, reply: FastifyReply) => {
      const parsed = tokenBody.safeParse(request.body);
      if (!parsed.success) throw ApiError.validationError(parsed.error.flatten().fieldErrors);
      const { token, type, name } = parsed.data;
      if (!isValidTokenFormat(token) || getTokenType(token) !== type) {
        throw ApiError.validationError({ token: ['Token format does not match its type'] });
      }

      const org = await findOrganization(request.params.externalId, request);
      const hashed = hashToken(token);
      const expiresAt =
        parsed.data.expires_at === undefined
          ? undefined
          : parsed.data.expires_at === null
            ? null
            : new Date(parsed.data.expires_at);
      const existing = await prisma.apiToken.findUnique({ where: { token: hashed } });
      if (existing) {
        if (existing.organizationId !== org.id) {
          throw ApiError.conflict('Token is registered to another organization');
        }
        // Re-register: update expiresAt when the body includes expires_at
        if (expiresAt !== undefined) {
          const updated = await prisma.apiToken.update({
            where: { id: existing.id },
            data: { expiresAt },
          });
          reply.status(200);
          return { data: { id: updated.id, expires_at: updated.expiresAt?.toISOString() ?? null } };
        }
        reply.status(200);
        return { data: { id: existing.id, expires_at: existing.expiresAt?.toISOString() ?? null } };
      }

      const created = await prisma.apiToken.create({
        data: {
          name,
          token: hashed,
          tokenPrefix: token.slice(0, 12),
          type,
          organizationId: org.id,
          ...(expiresAt !== undefined && expiresAt !== null ? { expiresAt } : {}),
        },
      });
      reply.status(201);
      return { data: { id: created.id, expires_at: created.expiresAt?.toISOString() ?? null } };
    }
  );

  fastify.delete<{ Params: { externalId: string; hash: string } }>(
    '/organizations/:externalId/tokens/:hash',
    { schema: { hide: true } },
    async (request, reply) => {
      const org = await findOrganization(request.params.externalId, request);
      await prisma.apiToken.deleteMany({ where: { token: request.params.hash, organizationId: org.id } });
      reply.status(204);
    }
  );

  /**
   * Site setting defaults (spec 039), applied only where the environment has
   * no value yet, e.g. noindex for non-production environments. Idempotent.
   */
  fastify.put<ExternalIdParams>(
    '/organizations/:externalId/site-defaults',
    { schema: { hide: true } },
    async (request) => {
      const parsed = siteSettingsSchema.safeParse(request.body ?? {});
      if (!parsed.success) throw ApiError.validationError(parsed.error.flatten().fieldErrors);
      const org = await findOrganization(request.params.externalId, request);
      const applied = await applySiteDefaults(org.id, parsed.data as SiteSettings);
      void requestShareCards(org.id);
      return { data: applied };
    }
  );

  /** Audit retention (spec 056), pushed from the tenant's setting in the Admin UI. */
  fastify.put<ExternalIdParams>(
    '/organizations/:externalId/audit-retention',
    { schema: { hide: true } },
    async (request) => {
      const parsed = retentionBody.safeParse(request.body ?? {});
      if (!parsed.success) throw ApiError.validationError(parsed.error.flatten().fieldErrors);
      const org = await findOrganization(request.params.externalId, request);
      await prisma.organization.update({ where: { id: org.id }, data: { auditRetention: parsed.data.retention } });
      request.auditContext = { ...request.auditContext, metadata: { retention: parsed.data.retention } };
      return { data: { retention: parsed.data.retention } };
    }
  );

  /**
   * Personal data retention (spec 058 §3): form submissions and test orders older than
   * the given days are deleted by the daily prune; null keeps them.
   */
  fastify.put<ExternalIdParams>(
    '/organizations/:externalId/retention',
    { schema: { hide: true } },
    async (request) => {
      const parsed = retentionSchema.strict().safeParse(request.body ?? {});
      if (!parsed.success) throw ApiError.validationError(parsed.error.flatten().fieldErrors);
      const org = await findOrganization(request.params.externalId, request);
      const data = await setRetention(org.id, parsed.data);
      request.auditContext = { ...request.auditContext, metadata: { ...data } };
      return { data };
    }
  );

  /** Where an environment's form notifications go by default (settings.forms.notify_to). */
  fastify.put<ExternalIdParams>(
    '/organizations/:externalId/forms-settings',
    { schema: { hide: true } },
    async (request) => {
      const parsed = formsSettingsBody.safeParse(request.body ?? {});
      if (!parsed.success) throw ApiError.validationError(parsed.error.flatten().fieldErrors);
      const org = await findOrganization(request.params.externalId, request);
      const data = await prisma.$transaction(async (tx) => {
        const current = await tx.organization.findUniqueOrThrow({ where: { id: org.id }, select: { settings: true } });
        const settings = (current.settings && typeof current.settings === 'object' && !Array.isArray(current.settings) ? current.settings : {}) as Record<string, unknown>;
        const forms = (settings.forms && typeof settings.forms === 'object' ? settings.forms : {}) as Record<string, unknown>;
        const next = { ...forms, notify_to: parsed.data.notify_to };
        await tx.organization.update({ where: { id: org.id }, data: { settings: { ...settings, forms: next } } });
        return { notify_to: parsed.data.notify_to };
      });
      request.auditContext = { ...request.auditContext, metadata: { fields: ['notify_to'] } };
      return { data };
    }
  );

  fastify.get<ExternalIdParams>(
    '/organizations/:externalId/retention',
    { schema: { hide: true } },
    async (request) => {
      const org = await findOrganization(request.params.externalId);
      return { data: await readRetention(org.id) };
    }
  );

  /**
   * Backup key (spec 064 §8), set from the tenant's backup password in the Admin UI. `{ password, hint }` derives
   * the key here and returns its public half; `{ key }` stores a public half derived for another environment of
   * the tenant. The password is used for this request only: never stored, logged or audited.
   */
  fastify.put<ExternalIdParams>(
    '/organizations/:externalId/backup-key',
    { schema: { hide: true } },
    async (request) => {
      const body = (request.body ?? {}) as { password?: unknown; hint?: unknown; key?: unknown };
      const org = await findOrganization(request.params.externalId, request);
      const hint = typeof body.hint === 'string' ? body.hint : null;
      const key = body.key !== undefined
        ? await setBackupKey(org.id, body.key)
        : await setBackupPassword(org.id, typeof body.password === 'string' ? body.password : '', hint);
      request.auditContext = { ...request.auditContext, metadata: { fingerprint: key.fingerprint, derived_here: body.key === undefined } };
      return { data: key };
    }
  );

  /** Remove the backup key: nightly backups from now on hold no personal data and no secrets. */
  fastify.delete<ExternalIdParams>(
    '/organizations/:externalId/backup-key',
    { schema: { hide: true } },
    async (request, reply) => {
      const org = await findOrganization(request.params.externalId, request);
      await clearBackupKey(org.id);
      reply.status(204);
    }
  );

  /** How many API audit events a retention would delete at the next prune. */
  fastify.get<ExternalIdParams & { Querystring: { retention?: string } }>(
    '/organizations/:externalId/audit-retention/preview',
    { schema: { hide: true } },
    async (request) => {
      const parsed = retentionBody.safeParse({ retention: request.query.retention });
      if (!parsed.success) throw ApiError.validationError(parsed.error.flatten().fieldErrors);
      const org = await findOrganization(request.params.externalId);
      const cutoff = retentionCutoff(parsed.data.retention);
      const count = cutoff
        ? await prisma.auditEvent.count({ where: { organizationId: org.id, timestamp: { lt: cutoff } } })
        : 0;
      return { data: { retention: parsed.data.retention, cutoff: cutoff?.toISOString() ?? null, count } };
    }
  );

  /**
   * Spec 083: which environment a live team preview link (`login_required`) belongs to. The Admin UI's preview
   * page asks before it shows anything, so that it can check the signed-in person's membership there. The token
   * goes in the body; 404 for every other link, with nothing said about why.
   */
  fastify.post('/preview-links/locate/', { schema: { hide: true } }, async (request) => {
    const body = z.object({ token: z.string().min(1).max(100) }).strict().safeParse(request.body);
    if (!body.success) throw ApiError.badRequest('Invalid request body');
    const environmentId = await previewService.environmentOfTeamLink(body.data.token);
    if (!environmentId) throw ApiError.notFound('Preview link');
    return { data: { environment_id: environmentId } };
  });
}
