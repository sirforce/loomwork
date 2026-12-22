import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { adminAuth } from '../../shared/middleware/admin-auth.js';
import { ApiError } from '../../shared/errors/api-error.js';
import { exportPackage } from './export.service.js';
import { createBackup, listBackups, getBackupPackage, restoreBackup, deleteBackup, verifyBackup } from './backup.service.js';
import { restoreWithSafety } from './restore.service.js';
import { listNightlyBackups, restoreNightlyBackup, getNightlyPackage, isValidNightlyDate } from './nightly.service.js';
import type { LoomworkPackage, ImportReport, VerifyReport } from './package.types.js';
import { verifyPackage } from './manifest.js';
import '../../shared/audit/request-augment.js';
import { MAX_PICK, PICKABLE_KINDS, packageContents } from './contents.js';
import { rememberTenant } from './tenant-link.js';

/** Audit metadata for imports and restores (spec 056): counts only. */
function reportCounts(report: ImportReport | undefined): Record<string, unknown> {
  if (!report) return {};
  return {
    dry_run: report.dry_run,
    mode: report.mode,
    counts: {
      created: report.created,
      updated: report.updated,
      skipped: report.skipped,
      deleted: report.deleted,
      warnings: report.warnings?.length ?? 0,
    },
  };
}

/** The API's own public address, as providers reach it. */
const publicBase = (request: { protocol: string; headers: Record<string, unknown> }) =>
  process.env.API_PUBLIC_URL?.trim().replace(/\/$/, '') || `${request.protocol}://${String(request.headers.host ?? 'localhost')}`;

/** Default import body limit (spec 058): fits the largest sample package (about 12 MB) with room to spare. */
export const DEFAULT_IMPORT_MAX_BYTES = 64 * 1024 * 1024;

/**
 * The import route's body limit in bytes: `IMPORT_MAX_BYTES` when it is a positive whole number, else 64 MiB
 * (sample packages carry their media inline, video and audio included).
 * Packages with media inline can be large; raise it for big restores.
 */
export function importBodyLimit(env: Record<string, string | undefined> = process.env): number {
  const raw = env.IMPORT_MAX_BYTES?.trim();
  if (!raw || !/^\d+$/.test(raw)) return DEFAULT_IMPORT_MAX_BYTES;
  const n = Number(raw);
  return Number.isSafeInteger(n) && n > 0 ? n : DEFAULT_IMPORT_MAX_BYTES;
}

/**
 * Spec 064 §5 and §6. The password is used for this one request and never stored, logged or audited; the hint is
 * stored in clear.
 */
const sensitiveFields = {
  level: z.enum(['content', 'personal', 'everything']).optional(),
  password: z.string().max(1024).optional(),
  hint: z.string().max(200).optional(),
};

const exportBody = z.object({
  items: z.array(z.string().min(1)).optional(),
  include_media: z.enum(['inline', 'reference']).optional(),
  /** Spec 064: also version history, schedules, settings and integrations (never secrets). Full exports only. */
  complete: z.boolean().optional(),
  ...sensitiveFields,
});
const importOptions = z.object({
  mode: z.enum(['merge', 'skip_existing', 'replace']).optional(),
  dry_run: z.boolean().optional(),
  /** Spec 064: import a package that fails its checksums, leaving out every damaged section and file */
  allow_damaged: z.boolean().optional(),
  /** Spec 064 §7.1: set to false to skip the backup of the target made before a Replace restore */
  safety_backup: z.boolean().optional(),
  /** Spec 064 §5: the password of a package with encrypted sections; without it they are skipped */
  password: z.string().max(1024).optional(),
  /**
   * Spec 064 §7.3: what to carry over from another environment of the same tenant, one item at a time:
   * `webhooks` (by id: `active`, `secret`), `provider_keys` (provider -> fields), `orders: "marked_copy"`,
   * `form_submissions`. The preview's `options` lists what can be chosen.
   */
  opt_in: z.record(z.string(), z.unknown()).optional(),
  /** Spec 064 §7.5: restore only these items (selectors from the contents listing), with what they need */
  items: z.array(z.string().min(1).max(600)).max(MAX_PICK).optional(),
});

/** Spec 064 §7.5: browsing a package item by item */
const contentsQuery = z.object({
  kind: z.enum(PICKABLE_KINDS).optional(),
  q: z.string().max(200).optional(),
  state: z.enum(['missing', 'different', 'same']).optional(),
  offset: z.coerce.number().int().min(0).optional(),
  limit: z.coerce.number().int().min(1).max(200).optional(),
  selectors_only: z.enum(['true', 'false', '1', '0']).optional(),
});
const contentsOptions = (q: z.infer<typeof contentsQuery>) => ({ kind: q.kind, q: q.q, state: q.state, offset: q.offset, limit: q.limit, selectorsOnly: q.selectors_only === 'true' || q.selectors_only === '1' });
const verifyBody = z.object({ package: z.record(z.string(), z.unknown()) });

/** What the audit log keeps about a check that found damage, or an import that went ahead despite it. */
/** What the audit log keeps about a restore: which package, where it came from, and what is left to do. */
const restoreMeta = (report: ImportReport, pkg?: LoomworkPackage) => ({
  ...(pkg?.manifest?.package_sha256 && { package_sha256: pkg.manifest.package_sha256 }),
  ...(report.relation && { relation: report.relation }),
  ...(report.sections?.length && { sections: report.sections.map((s) => `${s.name}:${s.outcome}`) }),
  ...(report.to_finish?.length && { to_finish: report.to_finish.length }),
  ...(report.safety_backup && { safety_backup: report.safety_backup.id }),
  ...(report.picked !== undefined && { picked: report.picked }),
  ...(report.opted?.length && { opted: report.opted }),
  ...(report.encryption && { encrypted_sections_skipped: report.encryption.sections }),
});

const damageMeta = (v: VerifyReport | undefined, allowed: boolean | undefined) =>
  v && !v.ok ? { damaged: [...v.damaged, ...(v.media.damaged.length ? [`media_files:${v.media.damaged.length}`] : [])], ...(allowed && { override: 'damaged_parts_skipped' }) } : {};
/** Imports also take `update_media` (refresh existing media files and their references only); restores don't. */
const importBody = importOptions.extend({
  mode: z.enum(['merge', 'skip_existing', 'replace', 'update_media']).optional(),
  /** update_media only: replace text in place in all content (alt text and captions of replaced media) */
  replace_text: z.array(z.object({ from: z.string().min(8).max(2000), to: z.string().max(2000) })).max(500).optional(),
  /** Spec 079: import published content that does not fit its type as it is, instead of refusing the import */
  allow_invalid: z.boolean().optional(),
  package: z.record(z.string(), z.unknown()),
}).refine((b) => !b.replace_text || b.mode === 'update_media', { message: 'replace_text needs mode update_media', path: ['replace_text'] });
const backupBody = z.object({ label: z.string().max(200).optional(), include_media: z.boolean().optional(), ...sensitiveFields });

function parse<T>(schema: z.ZodType<T>, body: unknown): T {
  const result = schema.safeParse(body ?? {});
  if (!result.success) throw ApiError.validationError(result.error.flatten().fieldErrors as Record<string, string[]>);
  return result.data;
}

// The Admin UI vouches for the environment's tenant on these routes (spec 064 §7.3); it is remembered once known
const access = adminAuth(['OWNER', 'ADMIN']);
const writeAccess = Array.isArray(access) ? [...access, rememberTenant] : [access, rememberTenant];
const filename = (slug: string, kind: string) =>
  `loomwork-${slug}-${kind}-${new Date().toISOString().replace(/[:.]/g, '-')}.json`;

/** Spec 050: export, import, backups and restore under /v2/admin. */
export async function transferRoutes(fastify: FastifyInstance): Promise<void> {
  const importLimit = importBodyLimit();
  fastify.post('/export/', { preHandler: writeAccess, schema: { tags: ['Admin Transfer'], summary: 'Export content as a Loomwork package' } },
    async (request, reply) => {
      const body = parse(exportBody, request.body);
      const pkg = await exportPackage(request.user.organizationId, { items: body.items, includeMedia: body.include_media, complete: body.complete, level: body.level, password: body.password, hint: body.hint });
      request.auditContext = { metadata: { level: body.level ?? 'content', encrypted: !!pkg.manifest?.encryption } };
      reply.header('Content-Disposition', `attachment; filename="${filename(pkg.source.slug, pkg.scope.kind)}"`);
      return pkg;
    });

  fastify.post('/import/', { preHandler: writeAccess, bodyLimit: importLimit, schema: { tags: ['Admin Transfer'], summary: 'Import a Loomwork package', description: 'Imports a Loomwork package (spec 050). Refused (422 `CONTENT_INVALID`, nothing imported) when it would put content live that does not fit its page type or collection; a dry run lists that under `warnings`, and `allow_invalid: true` imports it anyway. The request body may be up to `IMPORT_MAX_BYTES` bytes (default 64 MiB); larger bodies get 413 PAYLOAD_TOO_LARGE.' } },
    async (request) => {
      const body = parse(importBody, request.body);
      const pkg = body.package as unknown as LoomworkPackage;
      const source = typeof pkg.source?.name === 'string' ? pkg.source.name.slice(0, 120) : 'an imported package';
      const report = await restoreWithSafety(request.user.organizationId, pkg, {
        mode: body.mode,
        dryRun: body.dry_run,
        allowDamaged: body.allow_damaged,
        safetyBackup: body.safety_backup,
        password: body.password,
        items: body.items,
        optIn: body.opt_in,
        apiBase: publicBase(request),
        checkContent: body.allow_invalid !== true,
        ...(body.replace_text && { replaceText: body.replace_text }),
      }, source);
      request.auditContext = { metadata: { ...reportCounts(report), ...restoreMeta(report, pkg), ...damageMeta(report.verification, body.allow_damaged), ...(body.allow_invalid && { allow_invalid: true }), fields: ['package'] } };
      return { data: report };
    });

  // Spec 064 §4: check a package against its manifest. Changes nothing.
  fastify.post('/verify/', { preHandler: writeAccess, bodyLimit: importLimit, schema: { tags: ['Admin Transfer'], summary: 'Verify a Loomwork package', description: 'Checks every section and media file of a package against the checksums in its manifest (spec 064) and reports per section. Nothing is imported or changed. A version 1 package has no checksums: `verifiable` is false.' } },
    async (request) => {
      const body = parse(verifyBody, request.body);
      const report = verifyPackage(body.package as unknown as LoomworkPackage);
      request.auditContext = { metadata: { ok: report.ok, verifiable: report.verifiable, ...damageMeta(report, false) } };
      return { data: report };
    });

  // Spec 064 §7.5: what a package holds, item by item, compared with the environment now. Changes nothing.
  fastify.post('/contents/', { preHandler: writeAccess, bodyLimit: importLimit, schema: { tags: ['Admin Transfer'], summary: 'Browse a Loomwork package', description: 'Lists the items of a package (one kind at a time, searched, filtered by how each compares with the environment now: `missing`, `different` or `same`) so single items can be picked for `items` on import. Changes nothing.' } },
    async (request) => {
      const body = parse(verifyBody.extend(contentsQuery.shape), request.body);
      request.auditContext = { metadata: { ...(body.kind && { kind: body.kind }) } };
      return { data: await packageContents(request.user.organizationId, body.package as unknown as LoomworkPackage, contentsOptions(body)) };
    });

  fastify.get('/backups/', { preHandler: writeAccess, schema: { tags: ['Admin Transfer'], summary: 'List backups' } },
    async (request) => ({ data: await listBackups(request.user.organizationId) }));

  fastify.post('/backups/', { preHandler: writeAccess, schema: { tags: ['Admin Transfer'], summary: 'Create a backup' } },
    async (request, reply) => {
      const body = parse(backupBody, request.body);
      reply.status(201);
      const backup = await createBackup(request.user.organizationId, { label: body.label, includeMedia: body.include_media, level: body.level, password: body.password, hint: body.hint });
      request.auditContext = { metadata: { level: body.level ?? 'content', encrypted: backup?.encrypted === true } };
      return { data: backup };
    });

  // Spec 058 §5: nightly backups in the private bucket (registered before /backups/:id/)
  fastify.get('/backups/nightly/', { preHandler: writeAccess, schema: { tags: ['Admin Transfer'], summary: 'List nightly backups' } },
    async (request) => {
      const { configured, items, backup_key } = await listNightlyBackups(request.user.organizationId);
      return { configured, data: items, backup_key };
    });

  fastify.post<{ Params: { date: string } }>('/backups/nightly/:date/restore/', { preHandler: writeAccess, bodyLimit: 1024 * 1024, schema: { tags: ['Admin Transfer'], summary: 'Restore a nightly backup' } },
    async (request) => {
      const { date } = request.params;
      if (!isValidNightlyDate(date)) throw ApiError.validationError({ date: ['Expected a date as YYYY-MM-DD'] });
      const body = parse(importOptions, request.body);
      const report = await restoreNightlyBackup(request.user.organizationId, date, { mode: body.mode, dryRun: body.dry_run, allowDamaged: body.allow_damaged, safetyBackup: body.safety_backup, password: body.password, items: body.items, optIn: body.opt_in, apiBase: publicBase(request) });
      request.auditContext = { metadata: { ...reportCounts(report), ...restoreMeta(report), ...damageMeta(report.verification, body.allow_damaged) } };
      return { data: report };
    });

  fastify.get<{ Params: { date: string } }>('/backups/nightly/:date/contents/', { preHandler: writeAccess, schema: { tags: ['Admin Transfer'], summary: 'Browse a nightly backup', description: 'As `GET /backups/{id}/contents/`.' } },
    async (request) => ({ data: await packageContents(request.user.organizationId, await getNightlyPackage(request.user.organizationId, request.params.date), contentsOptions(parse(contentsQuery, request.query))) }));

  fastify.get<{ Params: { date: string } }>('/backups/nightly/:date/verify/', { preHandler: writeAccess, schema: { tags: ['Admin Transfer'], summary: 'Verify a nightly backup', description: 'Reads the nightly backup and checks it against its manifest (spec 064). Changes nothing.' } },
    async (request) => ({ data: verifyPackage(await getNightlyPackage(request.user.organizationId, request.params.date)) }));

  fastify.get<{ Params: { id: string } }>('/backups/:id/', { preHandler: writeAccess, schema: { tags: ['Admin Transfer'], summary: 'Download a backup package' } },
    async (request, reply) => {
      const pkg = await getBackupPackage(request.user.organizationId, request.params.id);
      reply.header('Content-Disposition', `attachment; filename="${filename(pkg.source.slug, 'backup')}"`);
      return pkg;
    });

  fastify.post<{ Params: { id: string } }>('/backups/:id/restore/', { preHandler: writeAccess, schema: { tags: ['Admin Transfer'], summary: 'Restore a backup' } },
    async (request) => {
      const body = parse(importOptions, request.body);
      const report = await restoreBackup(request.user.organizationId, request.params.id, { mode: body.mode, dryRun: body.dry_run, allowDamaged: body.allow_damaged, safetyBackup: body.safety_backup, password: body.password, items: body.items, optIn: body.opt_in, apiBase: publicBase(request) });
      request.auditContext = { metadata: { ...reportCounts(report), ...restoreMeta(report), ...damageMeta(report.verification, body.allow_damaged) } };
      return { data: report };
    });

  fastify.get<{ Params: { id: string } }>('/backups/:id/contents/', { preHandler: writeAccess, schema: { tags: ['Admin Transfer'], summary: 'Browse a backup', description: 'Lists the items of a backup for granular restore: `kind` (pages, posts, collection_items, media, forms), `q` (search), `state` (`missing`, `different`, `same` compared with the environment now), `offset` and `limit` (up to 200), or `selectors_only=true` for every matching selector. Send the selectors as `items` to the restore route to restore only those. Changes nothing.' } },
    async (request) => ({ data: await packageContents(request.user.organizationId, await getBackupPackage(request.user.organizationId, request.params.id), contentsOptions(parse(contentsQuery, request.query))) }));

  fastify.get<{ Params: { id: string } }>('/backups/:id/verify/', { preHandler: writeAccess, schema: { tags: ['Admin Transfer'], summary: 'Verify a backup', description: 'Reads the stored backup and checks it against its manifest (spec 064). Changes nothing.' } },
    async (request) => ({ data: await verifyBackup(request.user.organizationId, request.params.id) }));

  fastify.delete<{ Params: { id: string } }>('/backups/:id/', { preHandler: writeAccess, schema: { tags: ['Admin Transfer'], summary: 'Delete a backup' } },
    async (request, reply) => {
      await deleteBackup(request.user.organizationId, request.params.id);
      reply.status(204);
    });
}
