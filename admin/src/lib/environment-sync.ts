/**
 * Copy and sync between two environments of a tenant (spec 078): the Admin UI's part.
 *
 * Each environment's API answers for itself with its own key. This module holds both keys for the length of
 * one request and carries the answers across: the source's manifest to the target's comparison, the source's
 * package to the target's run, the run's record back to the source. Each call names the signed-in person with
 * the role they hold in *that* environment, so the API applies its rules per side (an Editor here and a Viewer
 * there is refused there).
 */
import { prisma } from '@/lib/db';
import { checkPermission } from '@/lib/permissions';
import type { TenantRole } from '@prisma/client';
import { getProxyKey } from '@/lib/environment-keys';
import { identityHeaders, tenantHeaders } from '@/lib/actor-headers';

const CMS_API_URL = () => process.env.CMS_API_URL || 'http://localhost:3800';
const ID = /^[A-Za-z0-9_-]{1,100}$/;

export interface SyncPerson { id: string; email: string }
export interface SyncSide {
  environmentId: string;
  tenantId: string;
  name: string;
  type: string;
  role: TenantRole;
  superAdmin: boolean;
  key: string;
}
export type Sides = { ok: true; source: SyncSide; target: SyncSide } | { ok: false; status: number; error: string };

/**
 * The two environments, when the person may work in both: the same tenant, two different environments, Editor
 * or above in each. The answer is the same whether an environment does not exist or is not theirs.
 */
export async function resolveSides(person: SyncPerson, sourceId: unknown, targetId: unknown): Promise<Sides> {
  const forbidden = { ok: false as const, status: 403, error: 'You need to be an Editor or above in both environments.' };
  if (typeof sourceId !== 'string' || typeof targetId !== 'string' || !ID.test(sourceId) || !ID.test(targetId)) return { ok: false, status: 400, error: 'Choose a source and a target environment.' };
  if (sourceId === targetId) return { ok: false, status: 400, error: 'Source and target are the same environment.' };
  const select = { id: true, tenantId: true, name: true, type: true } as const;
  const source = await prisma.environment.findUnique({ where: { id: sourceId }, select });
  const target = await prisma.environment.findUnique({ where: { id: targetId }, select });
  if (!source || !target || source.tenantId !== target.tenantId) return forbidden;
  const side = async (env: NonNullable<typeof source>): Promise<SyncSide | null> => {
    const permission = await checkPermission(person.id, env.tenantId, env.id, 'EDITOR');
    if (!permission.allowed || !permission.role) return null;
    const key = await getProxyKey(env.id, 'WRITE');
    if (!key) return null;
    return { environmentId: env.id, tenantId: env.tenantId, name: env.name, type: String(env.type), role: permission.role, superAdmin: permission.superAdmin === true, key };
  };
  const [s, t] = [await side(source), await side(target)];
  if (!s || !t) return forbidden;
  return { ok: true, source: s, target: t };
}

export interface ApiAnswer { status: number; body: Record<string, unknown> }
export type Fetcher = typeof fetch;

/** One call to an environment's API, as the person, with that environment's key. The key never leaves here. */
export async function callEnvironment(side: SyncSide, person: SyncPerson, method: 'GET' | 'POST', path: string, body?: unknown, fetcher: Fetcher = fetch): Promise<ApiAnswer> {
  const response = await fetcher(`${CMS_API_URL()}/v2/admin/sync/${path}/`, {
    method,
    headers: {
      Authorization: `Bearer ${side.key}`,
      ...(body !== undefined && { 'Content-Type': 'application/json' }),
      'X-Tenant-Id': side.tenantId,
      'X-Environment-Id': side.environmentId,
      ...identityHeaders({ email: person.email, id: person.id, role: side.role, superAdmin: side.superAdmin, environmentId: side.environmentId }),
      ...tenantHeaders(side.tenantId, side.environmentId),
    },
    ...(body !== undefined && { body: JSON.stringify(body) }),
    cache: 'no-store',
  });
  const parsed = (await response.json().catch(() => ({}))) as Record<string, unknown>;
  return { status: response.status, body: parsed };
}

export class SyncRefused extends Error {
  constructor(readonly status: number, readonly body: Record<string, unknown>, readonly side: 'source' | 'target') {
    super(typeof body.message === 'string' ? body.message : 'The environment refused');
  }
}

const data = (answer: ApiAnswer, side: 'source' | 'target'): Record<string, unknown> => {
  if (answer.status < 200 || answer.status >= 300) throw new SyncRefused(answer.status, answer.body, side);
  return (answer.body.data ?? {}) as Record<string, unknown>;
};

interface Compared { target: { slug: string }; things: Array<{ key: string; state: string }> }

export async function compareSides(sides: { source: SyncSide; target: SyncSide }, person: SyncPerson, fetcher: Fetcher = fetch) {
  const manifest = data(await callEnvironment(sides.source, person, 'GET', 'manifest', undefined, fetcher), 'source');
  const compared = data(await callEnvironment(sides.target, person, 'POST', 'compare', { manifest }, fetcher), 'target');
  return { manifest, compared: compared as unknown as Compared & Record<string, unknown> };
}

export interface RunChoices {
  items: string[];
  remove?: string[];
  arrive?: 'draft' | 'keep';
  /** Kinds to make a mirror of the source: what of them is only in the target is removed */
  replace?: string[];
  resolutions?: Record<string, 'source' | 'target'>;
  run_past_schedules?: string[];
  dry_run: boolean;
}

/** Preview or apply: manifest and comparison again (never a stale one), the package, the run, the record. */
export async function runBetween(sides: { source: SyncSide; target: SyncSide }, person: SyncPerson, choices: RunChoices, fetcher: Fetcher = fetch): Promise<Record<string, unknown>> {
  const { manifest, compared } = await compareSides(sides, person, fetcher);
  const have = compared.things.filter((t) => t.state !== 'only_source').map((t) => t.key);
  const removing = (choices.remove?.length ?? 0) > 0 || (choices.replace?.length ?? 0) > 0;
  const items = choices.items;
  if (!items.length && !removing) throw new SyncRefused(400, { message: 'Choose something to bring or to remove.' }, 'target');
  const built = data(await callEnvironment(sides.source, person, 'POST', 'package', { items, have }, fetcher), 'source');
  const report = data(
    await callEnvironment(sides.target, person, 'POST', 'run', {
      ...built,
      ...(removing && { manifest }),
      arrive: choices.arrive ?? 'draft',
      ...(choices.remove?.length && { remove: choices.remove }),
      ...(choices.replace?.length && { replace: choices.replace }),
      ...(choices.resolutions && { resolutions: choices.resolutions }),
      ...(choices.run_past_schedules?.length && { run_past_schedules: choices.run_past_schedules }),
      dry_run: choices.dry_run,
      ...(!choices.dry_run && { confirm: compared.target.slug }),
    }, fetcher),
    'target'
  );
  if (!choices.dry_run && report.record) {
    // The source's side of the record. The sync itself is done: a failure here is reported, not thrown.
    const recorded = await callEnvironment(sides.source, person, 'POST', 'record', report.record, fetcher).catch(() => null);
    if (!recorded || recorded.status >= 300) report.record_warning = 'The sync is done. The source environment could not note it, so the next comparison may show these things as changed on one side.';
  }
  delete report.record;
  return report;
}

/** Must the person type the target's name? Into Production, and whenever anything is removed. */
export function needsTypedName(target: Pick<SyncSide, 'type'>, choices: Pick<RunChoices, 'remove' | 'replace'>): boolean {
  return target.type === 'PRODUCTION' || (choices.remove?.length ?? 0) > 0 || (choices.replace?.length ?? 0) > 0;
}
