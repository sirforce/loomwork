/**
 * Reading and pruning the API audit store (spec 056).
 */
import type { AuditEvent, Prisma } from '@prisma/client';
import { prisma } from '../../shared/database/client.js';
import { retentionCutoff, isAuditRetention } from '../../shared/audit/retention.js';

export interface AuditFilters {
  /** Action prefix, e.g. "content." or "content.page.updated" */
  action?: string | undefined;
  /** Matches the actor's label (email, key prefix) or id */
  actor?: string | undefined;
  actorType?: string | undefined;
  resourceType?: string | undefined;
  resourceId?: string | undefined;
  outcome?: string | undefined;
  from?: Date | undefined;
  to?: Date | undefined;
  /** Free text over action, actor, resource and path */
  q?: string | undefined;
}

export interface AuditPage {
  data: AuditEvent[];
  nextCursor: string | null;
}

export const MAX_AUDIT_PAGE = 200;
export const MAX_AUDIT_EXPORT = 50_000;

function encodeCursor(event: Pick<AuditEvent, 'timestamp' | 'id'>): string {
  return Buffer.from(`${event.timestamp.toISOString()}|${event.id}`).toString('base64url');
}

function decodeCursor(cursor: string): { timestamp: Date; id: string } | null {
  const [ts, id] = Buffer.from(cursor, 'base64url').toString('utf8').split('|');
  const timestamp = new Date(ts ?? '');
  if (!id || Number.isNaN(timestamp.getTime())) return null;
  return { timestamp, id };
}

export function auditWhere(organizationId: string, f: AuditFilters): Prisma.AuditEventWhereInput {
  const and: Prisma.AuditEventWhereInput[] = [{ organizationId }];
  if (f.action) and.push({ action: { startsWith: f.action } });
  if (f.actor) and.push({ OR: [{ actorLabel: { contains: f.actor, mode: 'insensitive' } }, { actorId: f.actor }] });
  if (f.actorType) and.push({ actorType: f.actorType });
  if (f.resourceType) and.push({ resourceType: f.resourceType });
  if (f.resourceId) and.push({ resourceId: f.resourceId });
  if (f.outcome) and.push({ outcome: f.outcome });
  if (f.from || f.to) and.push({ timestamp: { ...(f.from && { gte: f.from }), ...(f.to && { lte: f.to }) } });
  if (f.q) {
    const contains = { contains: f.q, mode: 'insensitive' as const };
    and.push({
      OR: [{ action: contains }, { actorLabel: contains }, { resourceId: contains }, { resourceName: contains }, { path: contains }],
    });
  }
  return { AND: and };
}

export async function listAuditEvents(
  organizationId: string,
  filters: AuditFilters,
  page: { limit?: number | undefined; cursor?: string | undefined } = {}
): Promise<AuditPage> {
  const limit = Math.min(Math.max(page.limit ?? 50, 1), MAX_AUDIT_PAGE);
  const where = auditWhere(organizationId, filters);
  const after = page.cursor ? decodeCursor(page.cursor) : null;
  if (after) {
    (where.AND as Prisma.AuditEventWhereInput[]).push({
      OR: [{ timestamp: { lt: after.timestamp } }, { timestamp: after.timestamp, id: { lt: after.id } }],
    });
  }
  const rows = await prisma.auditEvent.findMany({
    where,
    orderBy: [{ timestamp: 'desc' }, { id: 'desc' }],
    take: limit + 1,
  });
  const data = rows.slice(0, limit);
  return { data, nextCursor: rows.length > limit ? encodeCursor(data[data.length - 1]!) : null };
}

/** Every matching event, newest first, up to the export limit. */
export async function exportAuditEvents(organizationId: string, filters: AuditFilters): Promise<AuditEvent[]> {
  return prisma.auditEvent.findMany({
    where: auditWhere(organizationId, filters),
    orderBy: [{ timestamp: 'desc' }, { id: 'desc' }],
    take: MAX_AUDIT_EXPORT,
  });
}

/** JSON shape of an event in API responses (snake_case, like the rest of the API). */
export function serializeAuditEvent(e: AuditEvent) {
  return {
    id: e.id,
    timestamp: e.timestamp.toISOString(),
    actor: { type: e.actorType, id: e.actorId, label: e.actorLabel },
    action: e.action,
    outcome: e.outcome,
    resource: { type: e.resourceType, id: e.resourceId, name: e.resourceName },
    request: { method: e.method, path: e.path, status: e.status, request_id: e.requestId, ip: e.ip, user_agent: e.userAgent },
    metadata: e.metadata,
  };
}

const CSV_COLUMNS = [
  'timestamp', 'actor_type', 'actor_id', 'actor_label', 'action', 'outcome', 'resource_type', 'resource_id',
  'resource_name', 'method', 'path', 'status', 'request_id', 'ip', 'user_agent', 'metadata',
] as const;

function csvCell(value: unknown): string {
  if (value === null || value === undefined) return '';
  let s = value instanceof Date ? value.toISOString() : typeof value === 'object' ? JSON.stringify(value) : String(value);
  // Spreadsheet formula injection: prefix cells that start with = + - @
  if (/^[=+\-@]/.test(s)) s = `'${s}`;
  return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

export function auditEventsToCsv(events: AuditEvent[]): string {
  const lines = [CSV_COLUMNS.join(',')];
  for (const e of events) {
    lines.push(
      [
        e.timestamp, e.actorType, e.actorId, e.actorLabel, e.action, e.outcome, e.resourceType, e.resourceId,
        e.resourceName, e.method, e.path, e.status, e.requestId, e.ip, e.userAgent, e.metadata,
      ].map(csvCell).join(',')
    );
  }
  return `${lines.join('\n')}\n`;
}

export interface PruneResult {
  organizations: Array<{ organizationId: string; retention: string; cutoff: string; deleted: number }>;
  unscoped?: { retention: string; cutoff: string; deleted: number };
}

/**
 * Delete events older than each organization's retention and record one
 * audit.pruned event per organization pruned (itself subject to retention).
 * Events without an organization (denials before a key was known) follow
 * AUDIT_RETENTION_UNSCOPED (default: forever).
 */
export async function pruneAuditEvents(options: { now?: Date; organizationId?: string } = {}): Promise<PruneResult> {
  const now = options.now ?? new Date();
  const orgs = await prisma.organization.findMany({
    where: { ...(options.organizationId && { id: options.organizationId }), NOT: { auditRetention: 'forever' } },
    select: { id: true, auditRetention: true },
  });

  const result: PruneResult = { organizations: [] };
  for (const org of orgs) {
    const cutoff = retentionCutoff(org.auditRetention, now);
    if (!cutoff) continue;
    const { count } = await prisma.auditEvent.deleteMany({ where: { organizationId: org.id, timestamp: { lt: cutoff } } });
    await prisma.auditEvent.create({
      data: {
        organizationId: org.id,
        timestamp: now,
        actorType: 'system',
        actorLabel: 'audit-prune',
        action: 'audit.pruned',
        resourceType: 'audit_log',
        metadata: { deleted: count, retention: org.auditRetention, cutoff: cutoff.toISOString() },
      },
    });
    result.organizations.push({ organizationId: org.id, retention: org.auditRetention, cutoff: cutoff.toISOString(), deleted: count });
  }

  const unscoped = process.env.AUDIT_RETENTION_UNSCOPED;
  if (!options.organizationId && unscoped && isAuditRetention(unscoped)) {
    const cutoff = retentionCutoff(unscoped, now);
    if (cutoff) {
      const { count } = await prisma.auditEvent.deleteMany({ where: { organizationId: null, timestamp: { lt: cutoff } } });
      result.unscoped = { retention: unscoped, cutoff: cutoff.toISOString(), deleted: count };
    }
  }
  return result;
}
