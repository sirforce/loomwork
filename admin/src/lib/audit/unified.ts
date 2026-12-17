/**
 * One audit timeline per tenant (spec 056): the Admin's own entries merged with
 * the API audit events of the tenant's environments (GET /v2/admin/audit/,
 * fetched with each environment's write key). Every row says where it came from.
 */
import type { AuditCategory, AuditOutcome, Prisma } from '@prisma/client';
import { prisma } from '@/lib/db';
import { getProxyKey } from '@/lib/environment-keys';

export type AuditSource = 'admin' | 'api';

export interface UnifiedAuditEntry {
  id: string;
  source: AuditSource;
  timestamp: string;
  actorType: string;
  actorId: string | null;
  actorLabel: string | null;
  action: string;
  category: AuditCategory;
  outcome: AuditOutcome;
  resourceType: string | null;
  resourceId: string | null;
  resourceName: string | null;
  environmentId: string | null;
  environmentName: string | null;
  ipAddress: string | null;
  userAgent: string | null;
  requestId: string | null;
  method: string | null;
  path: string | null;
  status: number | null;
  metadata: unknown;
}

export interface UnifiedFilters {
  environmentId?: string | undefined;
  source?: 'all' | AuditSource | undefined;
  category?: AuditCategory | undefined;
  /** Text match on the actor's email/label */
  actor?: string | undefined;
  outcome?: AuditOutcome | undefined;
  resourceType?: string | undefined;
  startDate?: Date | undefined;
  endDate?: Date | undefined;
  search?: string | undefined;
  /** Cursor: only entries older than this ISO timestamp */
  before?: string | undefined;
  limit: number;
}

export interface UnifiedPage {
  entries: UnifiedAuditEntry[];
  nextBefore: string | null;
  apiErrors: Array<{ environmentId: string; name: string; error: string }>;
}

/** API event as returned by GET /v2/admin/audit/ */
export interface ApiAuditEvent {
  id: string;
  timestamp: string;
  actor: { type: string; id: string | null; label: string | null };
  action: string;
  outcome: string;
  resource: { type: string | null; id: string | null; name: string | null };
  request: { method: string | null; path: string | null; status: number | null; request_id: string | null; ip: string | null; user_agent: string | null };
  metadata: unknown;
}

const CATEGORY_PREFIXES: Array<[string, AuditCategory]> = [
  ['content.', 'CONTENT'],
  ['workflow.', 'CONTENT'],
  ['preview.', 'CONTENT'],
  ['bulk.', 'CONTENT'],
  ['forms.', 'CONTENT'],
  ['seo.', 'CONTENT'],
  ['media.', 'MEDIA'],
  ['webhook.', 'WEBHOOK'],
  ['keys.', 'API_KEY'],
  ['provisioning.token.', 'API_KEY'],
  ['auth.', 'AUTH'],
  ['access.', 'AUTH'],
  ['audit.', 'SYSTEM'],
  ['data.', 'SYSTEM'],
];

export function apiCategory(action: string): AuditCategory {
  return CATEGORY_PREFIXES.find(([prefix]) => action.startsWith(prefix))?.[1] ?? 'ADMIN';
}

const API_OUTCOME: Record<string, AuditOutcome> = { success: 'SUCCESS', failure: 'FAILURE', denied: 'DENIED' };
const API_ACTOR: Record<string, string> = { api_key: 'API_KEY', user: 'USER', system: 'SYSTEM', mcp: 'MCP', anonymous: 'ANONYMOUS' };

type AdminLogRow = {
  id: string;
  timestamp: Date;
  actorType: string;
  actorId: string | null;
  actorEmail: string | null;
  action: string;
  category: AuditCategory;
  outcome: AuditOutcome;
  resourceType: string | null;
  resourceId: string | null;
  resourceName: string | null;
  environmentId: string | null;
  ipAddress: string | null;
  userAgent: string | null;
  requestId: string | null;
  metadata: unknown;
};

export function fromAdmin(log: AdminLogRow, environmentNames: Map<string, string> = new Map()): UnifiedAuditEntry {
  return {
    id: `admin:${log.id}`,
    source: 'admin',
    timestamp: log.timestamp.toISOString(),
    actorType: log.actorType,
    actorId: log.actorId,
    actorLabel: log.actorEmail ?? log.actorId,
    action: log.action,
    category: log.category,
    outcome: log.outcome,
    resourceType: log.resourceType,
    resourceId: log.resourceId,
    resourceName: log.resourceName,
    environmentId: log.environmentId,
    environmentName: log.environmentId ? environmentNames.get(log.environmentId) ?? null : null,
    ipAddress: log.ipAddress,
    userAgent: log.userAgent,
    requestId: log.requestId,
    method: null,
    path: null,
    status: null,
    metadata: log.metadata,
  };
}

export function fromApi(event: ApiAuditEvent, env: { id: string; name: string }): UnifiedAuditEntry {
  return {
    id: `api:${env.id}:${event.id}`,
    source: 'api',
    timestamp: new Date(event.timestamp).toISOString(),
    actorType: API_ACTOR[event.actor.type] ?? event.actor.type.toUpperCase(),
    actorId: event.actor.id,
    actorLabel: event.actor.label ?? event.actor.id,
    action: event.action,
    category: apiCategory(event.action),
    outcome: API_OUTCOME[event.outcome] ?? 'SUCCESS',
    resourceType: event.resource.type,
    resourceId: event.resource.id,
    resourceName: event.resource.name,
    environmentId: env.id,
    environmentName: env.name,
    ipAddress: event.request.ip,
    userAgent: event.request.user_agent,
    requestId: event.request.request_id,
    method: event.request.method,
    path: event.request.path,
    status: event.request.status,
    metadata: event.metadata,
  };
}

/** Newest first across sources; nextBefore is set when more may follow. */
export function mergeTimelines(lists: UnifiedAuditEntry[][], limit: number): { entries: UnifiedAuditEntry[]; nextBefore: string | null } {
  const all = lists.flat().sort((a, b) => (a.timestamp < b.timestamp ? 1 : a.timestamp > b.timestamp ? -1 : a.id < b.id ? -1 : 1));
  const entries = all.slice(0, limit);
  const more = all.length > limit || lists.some((list) => list.length >= limit);
  return { entries, nextBefore: more && entries.length ? entries[entries.length - 1]!.timestamp : null };
}

function apiBaseUrl(): string {
  return (process.env.CMS_API_URL || 'http://localhost:3800').replace(/\/+$/, '');
}

/** Up to `max` API audit events of one environment, newest first. */
export async function fetchApiEvents(env: { id: string; name: string }, filters: UnifiedFilters, max: number): Promise<UnifiedAuditEntry[]> {
  const key = await getProxyKey(env.id, 'WRITE');
  if (!key) throw new Error('The environment has no active write key');

  const outcome = filters.outcome ? filters.outcome.toLowerCase() : undefined;
  const to = filters.before
    ? new Date(new Date(filters.before).getTime() - 1)
    : filters.endDate;
  const out: UnifiedAuditEntry[] = [];
  let cursor: string | null = null;
  do {
    const url = new URL('/v2/admin/audit/', apiBaseUrl());
    url.searchParams.set('limit', String(Math.min(200, max - out.length)));
    if (outcome) url.searchParams.set('outcome', outcome);
    if (filters.actor) url.searchParams.set('actor', filters.actor);
    if (filters.resourceType) url.searchParams.set('resource_type', filters.resourceType);
    if (filters.search) url.searchParams.set('q', filters.search);
    if (filters.startDate) url.searchParams.set('from', filters.startDate.toISOString());
    if (to) url.searchParams.set('to', (filters.endDate && filters.endDate < to ? filters.endDate : to).toISOString());
    if (cursor) url.searchParams.set('cursor', cursor);

    const res = await fetch(url.toString(), { headers: { Authorization: `Bearer ${key}` }, cache: 'no-store' });
    if (!res.ok) throw new Error(`API audit log answered ${res.status}`);
    const body = (await res.json()) as { data: ApiAuditEvent[]; meta?: { next_cursor?: string | null } };
    for (const event of body.data) {
      const entry = fromApi(event, env);
      if (!filters.category || entry.category === filters.category) out.push(entry);
    }
    cursor = body.meta?.next_cursor ?? null;
  } while (cursor && out.length < max);
  return out.slice(0, max);
}

function adminWhere(tenantId: string, memberIds: string[], f: UnifiedFilters): Prisma.AuditLogWhereInput {
  const and: Prisma.AuditLogWhereInput[] = [
    f.environmentId
      ? { tenantId, environmentId: f.environmentId }
      : {
          OR: [
            { tenantId },
            // Members' sign-ins, sign-outs and password changes are not tenant-scoped
            ...(memberIds.length ? [{ tenantId: null, category: 'AUTH' as const, actorId: { in: memberIds } }] : []),
          ],
        },
  ];
  if (f.category) and.push({ category: f.category });
  if (f.outcome) and.push({ outcome: f.outcome });
  if (f.resourceType) and.push({ resourceType: f.resourceType });
  if (f.actor) and.push({ OR: [{ actorEmail: { contains: f.actor, mode: 'insensitive' } }, { actorId: f.actor }] });
  if (f.startDate || f.endDate) and.push({ timestamp: { ...(f.startDate && { gte: f.startDate }), ...(f.endDate && { lte: f.endDate }) } });
  if (f.before) and.push({ timestamp: { lt: new Date(f.before) } });
  if (f.search) {
    const contains = { contains: f.search, mode: 'insensitive' as const };
    and.push({ OR: [{ action: contains }, { actorEmail: contains }, { resourceName: contains }, { resourceId: contains }] });
  }
  return { AND: and };
}

export async function getUnifiedTimeline(tenantId: string, filters: UnifiedFilters): Promise<UnifiedPage> {
  const source = filters.source ?? 'all';
  const environments = await prisma.environment.findMany({
    where: { tenantId, ...(filters.environmentId && { id: filters.environmentId }) },
    select: { id: true, name: true },
    orderBy: { createdAt: 'asc' },
  });
  const names = new Map(environments.map((e) => [e.id, e.name]));

  const adminPromise =
    source === 'api'
      ? Promise.resolve([] as UnifiedAuditEntry[])
      : (async () => {
          const members = await prisma.tenantMember.findMany({ where: { tenantId }, select: { userId: true } });
          const rows = await prisma.auditLog.findMany({
            where: adminWhere(tenantId, members.map((m) => m.userId), filters),
            orderBy: [{ timestamp: 'desc' }, { id: 'desc' }],
            take: filters.limit,
          });
          return rows.map((row) => fromAdmin(row as AdminLogRow, names));
        })();

  const apiErrors: UnifiedPage['apiErrors'] = [];
  const apiPromise =
    source === 'admin'
      ? Promise.resolve([] as UnifiedAuditEntry[][])
      : Promise.all(
          environments.map((env) =>
            fetchApiEvents(env, filters, filters.limit).catch((error: unknown) => {
              apiErrors.push({ environmentId: env.id, name: env.name, error: error instanceof Error ? error.message : String(error) });
              return [] as UnifiedAuditEntry[];
            })
          )
        );

  const [adminEntries, apiLists] = await Promise.all([adminPromise, apiPromise]);
  const page = mergeTimelines([adminEntries, ...apiLists], filters.limit);
  apiErrors.sort((a, b) => environments.findIndex((e) => e.id === a.environmentId) - environments.findIndex((e) => e.id === b.environmentId));
  return { ...page, apiErrors };
}

const CSV_COLUMNS = [
  'timestamp', 'source', 'environment', 'actor_type', 'actor', 'action', 'category', 'outcome', 'resource_type',
  'resource_id', 'resource_name', 'method', 'path', 'status', 'ip', 'user_agent', 'request_id', 'metadata',
] as const;

function csvCell(value: unknown): string {
  if (value === null || value === undefined) return '';
  let s = typeof value === 'object' ? JSON.stringify(value) : String(value);
  if (/^[=+\-@]/.test(s)) s = `'${s}`;
  return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

export function unifiedToCsv(entries: UnifiedAuditEntry[]): string {
  const lines = [CSV_COLUMNS.join(',')];
  for (const e of entries) {
    lines.push(
      [
        e.timestamp, e.source, e.environmentName, e.actorType, e.actorLabel, e.action, e.category, e.outcome, e.resourceType,
        e.resourceId, e.resourceName, e.method, e.path, e.status, e.ipAddress, e.userAgent, e.requestId, e.metadata,
      ].map(csvCell).join(',')
    );
  }
  return `${lines.join('\n')}\n`;
}
