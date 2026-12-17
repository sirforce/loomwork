/** Browser client for the sample gallery (spec 058 §4). */
import type { ImportReport } from '@/lib/transfer-client';
import type { PublicSample } from './index-format';

export type { PublicSample };

export interface SampleGallery {
  source: 'dir' | 'url';
  generated_at: string | null;
  samples: PublicSample[];
}

export class GalleryRequestError extends Error {
  constructor(
    public readonly status: number,
    message: string
  ) {
    super(message);
    this.name = 'GalleryRequestError';
  }
}

async function call<T>(url: string, init?: RequestInit): Promise<T> {
  const res = await fetch(url, { ...init, headers: { 'Content-Type': 'application/json', ...(init?.headers ?? {}) } });
  const body = await res.json().catch(() => ({}));
  if (!res.ok) throw new GalleryRequestError(res.status, body.error || `Request failed (${res.status})`);
  return body as T;
}

export function listSamples(): Promise<SampleGallery> {
  return call<SampleGallery>('/api/samples');
}

export async function importSampleInto(
  tenantId: string,
  environmentId: string,
  options: { set: string; mode: 'merge' | 'replace'; dryRun: boolean }
): Promise<ImportReport> {
  const url = `/api/tenants/${encodeURIComponent(tenantId)}/environments/${encodeURIComponent(environmentId)}/samples/import`;
  return (await call<{ report: ImportReport }>(url, { method: 'POST', body: JSON.stringify(options) })).report;
}
