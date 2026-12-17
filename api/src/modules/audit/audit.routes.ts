/**
 * The API audit log (spec 056): GET /v2/admin/audit/ and /v2/admin/audit/export.csv.
 * Write keys (and organization owners/admins) only.
 */
import type { FastifyInstance, FastifyRequest } from 'fastify';
import { z } from 'zod';
import { adminAuth } from '../../shared/middleware/admin-auth.js';
import { ApiError } from '../../shared/errors/api-error.js';
import {
  listAuditEvents,
  exportAuditEvents,
  auditEventsToCsv,
  serializeAuditEvent,
  type AuditFilters,
} from './audit.service.js';
import '../../shared/audit/request-augment.js';

const query = z.object({
  action: z.string().max(200).optional(),
  actor: z.string().max(320).optional(),
  actor_type: z.enum(['api_key', 'user', 'system', 'mcp', 'anonymous']).optional(),
  resource_type: z.string().max(100).optional(),
  resource_id: z.string().max(500).optional(),
  outcome: z.enum(['success', 'denied', 'failure']).optional(),
  from: z.coerce.date().optional(),
  to: z.coerce.date().optional(),
  q: z.string().max(200).optional(),
  limit: z.coerce.number().int().min(1).max(200).optional(),
  cursor: z.string().max(500).optional(),
});

function parseFilters(request: FastifyRequest): z.infer<typeof query> & { filters: AuditFilters } {
  const parsed = query.safeParse(request.query ?? {});
  if (!parsed.success) throw ApiError.validationError(parsed.error.flatten().fieldErrors as Record<string, string[]>);
  const q = parsed.data;
  return {
    ...q,
    filters: {
      action: q.action,
      actor: q.actor,
      actorType: q.actor_type,
      resourceType: q.resource_type,
      resourceId: q.resource_id,
      outcome: q.outcome,
      from: q.from,
      to: q.to,
      q: q.q,
    },
  };
}

const access = adminAuth(['OWNER', 'ADMIN']);

export async function auditRoutes(fastify: FastifyInstance): Promise<void> {
  fastify.get('/', { preHandler: access, schema: { tags: ['Admin Audit'], summary: 'Audit events, newest first' } }, async (request) => {
    const { filters, limit, cursor } = parseFilters(request);
    const page = await listAuditEvents(request.user!.organizationId, filters, { limit, cursor });
    return { data: page.data.map(serializeAuditEvent), meta: { count: page.data.length, next_cursor: page.nextCursor } };
  });

  fastify.get('/export.csv', { preHandler: access, schema: { tags: ['Admin Audit'], summary: 'Audit events as CSV' } }, async (request, reply) => {
    const { filters } = parseFilters(request);
    const events = await exportAuditEvents(request.user!.organizationId, filters);
    request.auditContext = { metadata: { count: events.length, filters: Object.keys(filters).filter((k) => filters[k as keyof AuditFilters] !== undefined) } };
    reply.header('Content-Type', 'text/csv; charset=utf-8');
    reply.header('Content-Disposition', `attachment; filename="loomwork-audit-${new Date().toISOString().slice(0, 10)}.csv"`);
    return auditEventsToCsv(events);
  });
}
