/**
 * Browser client for nightly backups (spec 058 §5), through the Admin's
 * tenant/environment routes (owners and super admins only).
 */
import type { ImportMode, ImportReport, VerifyReport } from '@/lib/transfer-client';

export interface NightlyBackup {
  key: string;
  date: string;
  size: number;
}

export type NightlyList =
  | { allowed: false }
  | { allowed: true; configured: boolean; items: NightlyBackup[] };

const base = (tenantId: string, environmentId: string) =>
  `/api/tenants/${encodeURIComponent(tenantId)}/environments/${encodeURIComponent(environmentId)}/backups/nightly`;

function errorOf(body: { error?: string; message?: string }, status: number): Error {
  return new Error(body.error || body.message || `Request failed (${status})`);
}

/** The environment's nightly backups; `allowed: false` when the user is not an owner. */
export async function listNightlyBackups(tenantId: string, environmentId: string): Promise<NightlyList> {
  const res = await fetch(base(tenantId, environmentId));
  if (res.status === 403) return { allowed: false };
  const body = await res.json().catch(() => ({}));
  if (!res.ok) throw errorOf(body, res.status);
  return { allowed: true, configured: body.configured === true, items: Array.isArray(body.data) ? body.data : [] };
}

export async function restoreNightlyBackup(
  tenantId: string,
  environmentId: string,
  date: string,
  options: { dryRun?: boolean; mode?: ImportMode } = {}
): Promise<ImportReport> {
  const res = await fetch(`${base(tenantId, environmentId)}/${encodeURIComponent(date)}/restore`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ dryRun: options.dryRun === true, ...(options.mode && { mode: options.mode }) }),
  });
  const body = await res.json().catch(() => ({}));
  if (!res.ok) throw errorOf(body, res.status);
  return body.data as ImportReport;
}

/** Check a nightly backup against its manifest (spec 064). Changes nothing. */
export async function verifyNightlyBackup(tenantId: string, environmentId: string, date: string): Promise<VerifyReport> {
  const res = await fetch(`${base(tenantId, environmentId)}/${encodeURIComponent(date)}/verify`);
  const body = await res.json().catch(() => ({}));
  if (!res.ok) throw errorOf(body, res.status);
  return body.data as VerifyReport;
}
