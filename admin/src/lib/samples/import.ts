/**
 * Send a sample package to the CMS API's import endpoint (spec 050 `POST /v2/admin/import/`) for one environment,
 * with that environment's write key. Server only: keys never reach the browser.
 */
import { getProxyKey } from '@/lib/environment-keys';
import type { ImportReport } from '@/lib/transfer-client';
import { SampleError } from './index-format';
import { actorHeaders } from '@/lib/actor-headers';

type Env = Record<string, string | undefined>;
type FetchImpl = (input: string, init?: RequestInit) => Promise<Response>;

export type SampleImportMode = 'merge' | 'replace';

export interface ImportSampleInput {
  bytes: Buffer;
  tenantId: string;
  environmentId: string;
  mode: SampleImportMode;
  dryRun: boolean;
  /** Named in the API's audit log (spec 056) */
  actorEmail?: string | null;
  env?: Env;
  fetchImpl?: FetchImpl;
}

function apiBase(env: Env): string {
  return (env.CMS_API_URL || 'http://localhost:3800').replace(/\/+$/, '');
}

function apiMessage(body: unknown): string | null {
  if (!body || typeof body !== 'object') return null;
  const b = body as Record<string, unknown>;
  const details = b.details as Record<string, unknown> | undefined;
  const errors = details?.errors && typeof details.errors === 'object' ? Object.values(details.errors as object).flat() : [];
  const text = [typeof b.message === 'string' ? b.message : typeof b.error === 'string' ? b.error : null, ...errors]
    .filter(Boolean)
    .join('; ');
  return text || null;
}

export async function importSample(input: ImportSampleInput): Promise<ImportReport> {
  const env = input.env ?? process.env;
  const text = input.bytes.toString('utf8');
  let pkg: unknown;
  try {
    pkg = JSON.parse(text);
  } catch {
    throw new SampleError(422, 'The sample is not valid JSON.');
  }
  if (!pkg || typeof pkg !== 'object' || (pkg as { format?: unknown }).format !== 'loomwork-package') {
    throw new SampleError(422, 'The sample is not a Loomwork package.');
  }

  const key = await getProxyKey(input.environmentId, 'WRITE');
  if (!key) {
    throw new SampleError(409, 'This environment has no active write key. Create one under API Keys, then try again.');
  }

  // The package goes through as it was checked (no re-serialising a large document)
  const body = `{"mode":${JSON.stringify(input.mode)},"dry_run":${input.dryRun ? 'true' : 'false'},"package":${text}}`;
  const fetchImpl = input.fetchImpl ?? (fetch as FetchImpl);
  let res: Response;
  try {
    res = await fetchImpl(`${apiBase(env)}/v2/admin/import/`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${key}`,
        'X-Tenant-Id': input.tenantId,
        'X-Environment-Id': input.environmentId,
        ...actorHeaders(input.actorEmail),
      },
      body,
    });
  } catch (error) {
    throw new SampleError(502, `Couldn't reach the CMS API: ${error instanceof Error ? error.message : String(error)}`);
  }

  const json = (await res.json().catch(() => null)) as { data?: ImportReport } | null;
  if (!res.ok) {
    const message = apiMessage(json) ?? `The CMS API answered ${res.status}.`;
    const status = res.status >= 500 ? 502 : res.status;
    throw new SampleError(status, message);
  }
  if (!json?.data) throw new SampleError(502, 'The CMS API returned no import report.');
  return json.data;
}
