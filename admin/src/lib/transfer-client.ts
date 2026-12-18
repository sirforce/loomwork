/**
 * Browser client for content export, import and backups (spec 050), through the
 * Admin UI's CMS proxy, so everything applies to the active environment.
 */
import { proxyFetch } from '@/lib/proxy-fetch';

export type ImportMode = 'merge' | 'skip_existing' | 'replace';
export type KindCounts = Record<string, number>;

export interface ImportReport {
  dry_run: boolean;
  mode: ImportMode;
  created: KindCounts;
  updated: KindCounts;
  skipped: KindCounts;
  deleted: KindCounts;
  warnings: string[];
}

export interface BackupSummary {
  id: string;
  label: string | null;
  includes_media: boolean;
  size: number;
  counts: KindCounts;
  created_at: string;
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
export type LoomworkPackage = Record<string, any>;

const BASE = '/api/cms/admin';

async function call<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await proxyFetch(`${BASE}${path}`, {
    ...init,
    headers: { 'Content-Type': 'application/json', ...(init?.headers ?? {}) },
  });
  if (res.status === 204) return undefined as T;
  const body = await res.json().catch(() => ({}));
  if (!res.ok) {
    const details = body.details ? Object.values(body.details).flat().join('; ') : '';
    throw new Error(details || body.error || body.message || `Request failed (${res.status})`);
  }
  return body as T;
}

const post = <T>(path: string, body: unknown) => call<T>(path, { method: 'POST', body: JSON.stringify(body) });

export function exportContent(options: { items?: string[]; includeMedia?: 'inline' | 'reference' } = {}) {
  return post<LoomworkPackage>('/export/', {
    ...(options.items && { items: options.items }),
    ...(options.includeMedia && { include_media: options.includeMedia }),
  });
}

export async function previewImport(pkg: LoomworkPackage, mode: ImportMode): Promise<ImportReport> {
  return (await post<{ data: ImportReport }>('/import/', { package: pkg, mode, dry_run: true })).data;
}

export async function runImport(pkg: LoomworkPackage, mode: ImportMode): Promise<ImportReport> {
  return (await post<{ data: ImportReport }>('/import/', { package: pkg, mode, dry_run: false })).data;
}

export async function listBackups(): Promise<BackupSummary[]> {
  return (await call<{ data: BackupSummary[] }>('/backups/')).data;
}

export async function createBackup(options: { label?: string; includeMedia?: boolean }): Promise<BackupSummary> {
  return (
    await post<{ data: BackupSummary }>('/backups/', {
      ...(options.label && { label: options.label }),
      ...(options.includeMedia !== undefined && { include_media: options.includeMedia }),
    })
  ).data;
}

export async function restoreBackup(id: string, options: { mode?: ImportMode; dryRun?: boolean }): Promise<ImportReport> {
  return (
    await post<{ data: ImportReport }>(`/backups/${encodeURIComponent(id)}/restore/`, {
      ...(options.mode && { mode: options.mode }),
      ...(options.dryRun !== undefined && { dry_run: options.dryRun }),
    })
  ).data;
}

export function deleteBackup(id: string): Promise<void> {
  return call<void>(`/backups/${encodeURIComponent(id)}/`, { method: 'DELETE' });
}

export function backupDownloadUrl(id: string): string {
  return `${BASE}/backups/${encodeURIComponent(id)}/`;
}

export function packageFilename(pkg: LoomworkPackage, now = new Date()): string {
  const slug = pkg?.source?.slug ?? 'content';
  const kind = pkg?.scope?.kind ?? 'export';
  return `loomwork-${slug}-${kind}-${now.toISOString().slice(0, 10)}.json`;
}

/** Save a package as a .json download in the browser. */
export function downloadPackage(pkg: LoomworkPackage): void {
  const blob = new Blob([JSON.stringify(pkg, null, 2)], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = packageFilename(pkg);
  a.click();
  URL.revokeObjectURL(url);
}
