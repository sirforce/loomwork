/**
 * Browser client for content export, import and backups (spec 050), through the
 * Admin UI's CMS proxy, so everything applies to the active environment.
 */
import { proxyFetch } from '@/lib/proxy-fetch';

export type ImportMode = 'merge' | 'skip_existing' | 'replace';
export type KindCounts = Record<string, number>;

/** The result of checking a package against the checksums in its manifest (spec 064). */
export interface VerifyReport {
  ok: boolean;
  /** false for a version 1 package: it has no checksums to check against */
  verifiable: boolean;
  version: number;
  manifest_ok: boolean;
  sections: Array<{ name: string; items: number; status: 'ok' | 'mismatch' | 'missing' }>;
  media: { files: number; checked: number; damaged: string[] };
  damaged: string[];
}

/** Spec 064 §7.3: what a preview offers when a backup comes from another environment of the same tenant. */
export interface CrossEnvironmentOptions {
  needs_password: boolean;
  /** `in_use_by`: other environments of this tenant that call the same address now; while any does it cannot be switched on here */
  webhooks: Array<{ id: string; name: string; url: string; was_active: boolean; has_secret: boolean; secret_in_backup: boolean; in_use_by: string[] }>;
  provider_keys: Array<{ provider: string; mode: string; live: boolean; fields: Array<{ field: string; hint: string; in_use_by?: string[] }>; never: string[]; blocked: string | null }>;
  orders: { count: number } | null;
  form_submissions: { count: number } | null;
}

/** The choices, one item at a time. Nothing is carried over that is not in here. */
export interface OptIn {
  webhooks?: Record<string, { active?: boolean; secret?: boolean }>;
  provider_keys?: Record<string, string[]>;
  orders?: 'marked_copy';
  form_submissions?: boolean;
}

/** A package that does not match its checksums: nothing was changed. Carries what is damaged. */
export class PackageDamagedError extends Error {
  constructor(message: string, public readonly verification: VerifyReport) {
    super(message);
    this.name = 'PackageDamagedError';
  }
}

export interface ImportReport {
  dry_run: boolean;
  mode: ImportMode;
  /** Present when the package was checked against its manifest */
  verification?: VerifyReport;
  /** `same`: made in this environment. `tenant`: another environment of this tenant. `other`: another tenant or installation. */
  relation?: 'same' | 'tenant' | 'other';
  /** What can be carried over from a sibling environment when chosen (spec 064 §7.3) */
  options?: CrossEnvironmentOptions;
  /** What was carried over because it was chosen */
  opted?: string[];
  /** What happened to the sections only a backup has */
  sections?: Array<{ name: string; outcome: 'restored' | 'skipped'; detail: string }>;
  /** What a person still has to do by hand */
  to_finish?: string[];
  /** The package has encrypted sections and no password was given */
  encryption?: { hint: string | null; sections: string[] };
  /** How many items were picked, when only picked items were restored */
  picked?: number;
  /** The backup of this environment made just before a Replace restore */
  safety_backup?: { id: string; label: string; expires_at: string };
  created: KindCounts;
  updated: KindCounts;
  skipped: KindCounts;
  deleted: KindCounts;
  /** The component library */
  components?: { created: number; updated: number; skipped: number };
  warnings: string[];
}

export interface BackupSummary {
  id: string;
  label: string | null;
  includes_media: boolean;
  size: number;
  counts: KindCounts;
  created_at: string;
  /** `safety`: made automatically before a Replace restore; removed when it expires */
  kind?: 'manual' | 'safety';
  expires_at?: string | null;
  /** content, media, history, schedules, settings, integrations; empty for older backups */
  holds?: string[];
  last_verified_at?: string | null;
  last_verified_ok?: boolean | null;
  /** Part of it is encrypted with a backup password, which is not stored anywhere */
  encrypted?: boolean;
  hint?: string | null;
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
    if (body.code === 'PACKAGE_DAMAGED' && body.details?.verification) {
      throw new PackageDamagedError(body.message ?? 'This package does not match its checksums.', body.details.verification as VerifyReport);
    }
    // Spec 079: the message names the problems; `details` is for programs
    if (body.code === 'CONTENT_INVALID') throw new Error(body.message);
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

/** `allowDamaged`: leave out every damaged section and file, and import the rest (spec 064). */
export async function previewImport(pkg: LoomworkPackage, mode: ImportMode, allowDamaged = false, password = '', optIn?: OptIn): Promise<ImportReport> {
  return (await post<{ data: ImportReport }>('/import/', { package: pkg, mode, dry_run: true, ...(allowDamaged && { allow_damaged: true }), ...(password && { password }), ...(optIn && { opt_in: optIn }) })).data;
}

export async function runImport(pkg: LoomworkPackage, mode: ImportMode, allowDamaged = false, password = '', optIn?: OptIn): Promise<ImportReport> {
  return (await post<{ data: ImportReport }>('/import/', { package: pkg, mode, dry_run: false, ...(allowDamaged && { allow_damaged: true }), ...(password && { password }), ...(optIn && { opt_in: optIn }) })).data;
}

/** Check a package file against its manifest. Changes nothing. */
export async function verifyPackageFile(pkg: LoomworkPackage): Promise<VerifyReport> {
  return (await post<{ data: VerifyReport }>('/verify/', { package: pkg })).data;
}

/** Check a stored backup against its manifest. Changes nothing. */
export async function verifyBackup(id: string): Promise<VerifyReport> {
  return (await call<{ data: VerifyReport }>(`/backups/${encodeURIComponent(id)}/verify/`)).data;
}

export async function listBackups(): Promise<BackupSummary[]> {
  return (await call<{ data: BackupSummary[] }>('/backups/')).data;
}

export async function createBackup(options: {
  label?: string;
  includeMedia?: boolean;
  /** `personal` and `everything` are encrypted and need `password` (spec 064) */
  level?: 'content' | 'personal' | 'everything';
  password?: string;
  hint?: string;
}): Promise<BackupSummary> {
  return (
    await post<{ data: BackupSummary }>('/backups/', {
      ...(options.label && { label: options.label }),
      ...(options.includeMedia !== undefined && { include_media: options.includeMedia }),
      ...(options.level && options.level !== 'content' && { level: options.level, password: options.password, ...(options.hint && { hint: options.hint }) }),
    })
  ).data;
}

export async function restoreBackup(id: string, options: { mode?: ImportMode; dryRun?: boolean; allowDamaged?: boolean; password?: string; items?: string[]; optIn?: OptIn }): Promise<ImportReport> {
  return (
    await post<{ data: ImportReport }>(`/backups/${encodeURIComponent(id)}/restore/`, {
      ...(options.mode && { mode: options.mode }),
      ...(options.dryRun !== undefined && { dry_run: options.dryRun }),
      ...(options.allowDamaged && { allow_damaged: true }),
      ...(options.password && { password: options.password }),
      ...(options.items && { items: options.items }),
      ...(options.optIn && { opt_in: options.optIn }),
    })
  ).data;
}

/** Granular restore (spec 064 §7.5): how an item in a backup compares with the environment now. */
export type ItemState = 'missing' | 'different' | 'same';
export type PickableKind = 'pages' | 'posts' | 'collection_items' | 'media' | 'forms';

export interface ContentsItem {
  selector: string;
  kind: PickableKind;
  title: string;
  detail: string;
  status: string;
  state: ItemState;
}

export interface ContentsResult {
  kinds: Array<{ kind: PickableKind; total: number; missing: number; different: number; same: number }>;
  items: ContentsItem[];
  selectors?: string[];
  total: number;
  offset: number;
  limit: number;
}

export interface ContentsQuery {
  kind?: PickableKind;
  q?: string;
  state?: ItemState;
  offset?: number;
  limit?: number;
  selectorsOnly?: boolean;
}

export function contentsQueryString(query: ContentsQuery): string {
  const p = new URLSearchParams();
  if (query.kind) p.set('kind', query.kind);
  if (query.q?.trim()) p.set('q', query.q.trim());
  if (query.state) p.set('state', query.state);
  if (query.offset) p.set('offset', String(query.offset));
  if (query.limit) p.set('limit', String(query.limit));
  if (query.selectorsOnly) p.set('selectors_only', 'true');
  const s = p.toString();
  return s ? `?${s}` : '';
}

/** One page of what a stored backup holds, compared with the environment now. Changes nothing. */
export async function backupContents(id: string, query: ContentsQuery = {}): Promise<ContentsResult> {
  return (await call<{ data: ContentsResult }>(`/backups/${encodeURIComponent(id)}/contents/${contentsQueryString(query)}`)).data;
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
