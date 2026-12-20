import type { Comparison, SyncReport } from '@/lib/environment-sync-view';

export interface SyncProblem {
  error: string;
  code?: string;
  details?: { conflicts?: Array<{ key: string; title: string; state: string; changed: string[] }> };
}

/** POST /api/sync from a page. The answer or the problem, never a throw for a refusal. */
export async function postSync<T = Comparison | SyncReport>(body: object): Promise<{ ok: true; data: T } | { ok: false; status: number; problem: SyncProblem }> {
  let response: Response;
  try {
    response = await fetch('/api/sync', { method: 'POST', headers: { 'Content-Type': 'application/json' }, credentials: 'include', body: JSON.stringify(body) });
  } catch {
    return { ok: false, status: 0, problem: { error: 'Could not reach the server. Check your connection and try again.' } };
  }
  const json = (await response.json().catch(() => ({}))) as { data?: T } & Partial<SyncProblem>;
  if (!response.ok || json.data === undefined) return { ok: false, status: response.status, problem: { error: json.error ?? 'Something went wrong.', ...(json.code && { code: json.code }), ...(json.details && { details: json.details }) } };
  return { ok: true, data: json.data };
}
