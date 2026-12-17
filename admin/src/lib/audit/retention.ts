/**
 * Audit retention (spec 056). The same values are used by the CMS API, which
 * prunes its own audit events by the setting pushed from here.
 */
export const AUDIT_RETENTION_OPTIONS = [
  { value: '30d', label: '30 days', days: 30 },
  { value: '60d', label: '60 days', days: 60 },
  { value: '90d', label: '90 days', days: 90 },
  { value: '180d', label: '180 days', days: 180 },
  { value: '365d', label: '1 year', days: 365 },
  { value: '730d', label: '2 years', days: 730 },
  { value: 'forever', label: 'Keep forever (never prune)', days: null },
] as const;

export type AuditRetention = (typeof AUDIT_RETENTION_OPTIONS)[number]['value'];
export const DEFAULT_AUDIT_RETENTION: AuditRetention = 'forever';

export const RETENTION_WARNING =
  'Pruning permanently deletes audit entries older than the selected period. Deleted entries cannot be recovered. Export the log first if you need to keep a record.';

export function isAuditRetention(value: unknown): value is AuditRetention {
  return AUDIT_RETENTION_OPTIONS.some((o) => o.value === value);
}

export function retentionDays(value: string): number | null {
  return AUDIT_RETENTION_OPTIONS.find((o) => o.value === value)?.days ?? null;
}

export function retentionLabel(value: string): string {
  return AUDIT_RETENTION_OPTIONS.find((o) => o.value === value)?.label ?? value;
}

/** Entries older than this are pruned; null when nothing is. */
export function retentionCutoff(value: string, now: Date = new Date()): Date | null {
  const days = retentionDays(value);
  return days === null ? null : new Date(now.getTime() - days * 24 * 60 * 60 * 1000);
}

/** True when moving from one setting to the other deletes entries that would have been kept. */
export function isShorterRetention(from: string, to: string): boolean {
  const a = retentionDays(from) ?? Infinity;
  const b = retentionDays(to) ?? Infinity;
  return b < a;
}
