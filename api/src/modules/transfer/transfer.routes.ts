import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { adminAuth } from '../../shared/middleware/admin-auth.js';
import { ApiError } from '../../shared/errors/api-error.js';
import { exportPackage } from './export.service.js';
import { importPackage } from './import.service.js';
import { createBackup, listBackups, getBackupPackage, restoreBackup, deleteBackup } from './backup.service.js';
import { listNightlyBackups, restoreNightlyBackup, isValidNightlyDate } from './nightly.service.js';
import type { LoomworkPackage, ImportReport } from './package.types.js';
import '../../shared/audit/request-augment.js';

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

const exportBody = z.object({
  items: z.array(z.string().min(1)).optional(),
  include_media: z.enum(['inline', 'reference']).optional(),
});
const importOptions = z.object({
  mode: z.enum(['merge', 'skip_existing', 'replace']).optional(),
  dry_run: z.boolean().optional(),
});
/** Imports also take `update_media` (refresh existing media files and their references only); restores don't. */
const importBody = importOptions.extend({
  mode: z.enum(['merge', 'skip_existing', 'replace', 'update_media']).optional(),
  /** update_media only: replace text in place in all content (alt text and captions of replaced media) */
  replace_text: z.array(z.object({ from: z.string().min(8).max(2000), to: z.string().max(2000) })).max(500).optional(),
  package: z.record(z.string(), z.unknown()),
}).refine((b) => !b.replace_text || b.mode === 'update_media', { message: 'replace_text needs mode update_media', path: ['replace_text'] });
const backupBody = z.object({ label: z.string().max(200).optional(), include_media: z.boolean().optional() });

function parse<T>(schema: z.ZodType<T>, body: unknown): T {
  const result = schema.safeParse(body ?? {});
  if (!result.success) throw ApiError.validationError(result.error.flatten().fieldErrors as Record<string, string[]>);
  return result.data;
}

const writeAccess = adminAuth(['OWNER', 'ADMIN']);
const filename = (slug: string, kind: string) =>
  `loomwork-${slug}-${kind}-${new Date().toISOString().replace(/[:.]/g, '-')}.json`;

/** Spec 050: export, import, backups and restore under /v2/admin. */
export async function transferRoutes(fastify: FastifyInstance): Promise<void> {
  const importLimit = importBodyLimit();
  fastify.post('/export/', { preHandler: writeAccess, schema: { tags: ['Admin Transfer'], summary: 'Export content as a Loomwork package' } },
    async (request, reply) => {
      const body = parse(exportBody, request.body);
      const pkg = await exportPackage(request.user!.organizationId, { items: body.items, includeMedia: body.include_media });
      reply.header('Content-Disposition', `attachment; filename="${filename(pkg.source.slug, pkg.scope.kind)}"`);
      return pkg;
    });

  fastify.post('/import/', { preHandler: writeAccess, bodyLimit: importLimit, schema: { tags: ['Admin Transfer'], summary: 'Import a Loomwork package', description: 'Imports a Loomwork package (spec 050). The request body may be up to `IMPORT_MAX_BYTES` bytes (default 64 MiB); larger bodies get 413 PAYLOAD_TOO_LARGE.' } },
    async (request) => {
      const body = parse(importBody, request.body);
      const report = await importPackage(request.user!.organizationId, body.package as unknown as LoomworkPackage, {
        mode: body.mode,
        dryRun: body.dry_run,
        ...(body.replace_text && { replaceText: body.replace_text }),
      });
      request.auditContext = { metadata: { ...reportCounts(report), fields: ['package'] } };
      return { data: report };
    });

  fastify.get('/backups/', { preHandler: writeAccess, schema: { tags: ['Admin Transfer'], summary: 'List backups' } },
    async (request) => ({ data: await listBackups(request.user!.organizationId) }));

  fastify.post('/backups/', { preHandler: writeAccess, schema: { tags: ['Admin Transfer'], summary: 'Create a backup' } },
    async (request, reply) => {
      const body = parse(backupBody, request.body);
      reply.status(201);
      return { data: await createBackup(request.user!.organizationId, { label: body.label, includeMedia: body.include_media }) };
    });

  // Spec 058 §5: nightly backups in the private bucket (registered before /backups/:id/)
  fastify.get('/backups/nightly/', { preHandler: writeAccess, schema: { tags: ['Admin Transfer'], summary: 'List nightly backups' } },
    async (request) => {
      const { configured, items } = await listNightlyBackups(request.user!.organizationId);
      return { configured, data: items };
    });

  fastify.post<{ Params: { date: string } }>('/backups/nightly/:date/restore/', { preHandler: writeAccess, bodyLimit: 1024 * 1024, schema: { tags: ['Admin Transfer'], summary: 'Restore a nightly backup' } },
    async (request) => {
      const { date } = request.params;
      if (!isValidNightlyDate(date)) throw ApiError.validationError({ date: ['Expected a date as YYYY-MM-DD'] });
      const body = parse(importOptions, request.body);
      const report = await restoreNightlyBackup(request.user!.organizationId, date, { mode: body.mode, dryRun: body.dry_run });
      request.auditContext = { metadata: reportCounts(report) };
      return { data: report };
    });

  fastify.get<{ Params: { id: string } }>('/backups/:id/', { preHandler: writeAccess, schema: { tags: ['Admin Transfer'], summary: 'Download a backup package' } },
    async (request, reply) => {
      const pkg = await getBackupPackage(request.user!.organizationId, request.params.id);
      reply.header('Content-Disposition', `attachment; filename="${filename(pkg.source.slug, 'backup')}"`);
      return pkg;
    });

  fastify.post<{ Params: { id: string } }>('/backups/:id/restore/', { preHandler: writeAccess, schema: { tags: ['Admin Transfer'], summary: 'Restore a backup' } },
    async (request) => {
      const body = parse(importOptions, request.body);
      const report = await restoreBackup(request.user!.organizationId, request.params.id, { mode: body.mode, dryRun: body.dry_run });
      request.auditContext = { metadata: reportCounts(report) };
      return { data: report };
    });

  fastify.delete<{ Params: { id: string } }>('/backups/:id/', { preHandler: writeAccess, schema: { tags: ['Admin Transfer'], summary: 'Delete a backup' } },
    async (request, reply) => {
      await deleteBackup(request.user!.organizationId, request.params.id);
      reply.status(204);
    });
}
