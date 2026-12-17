/**
 * Audit retention (spec 056): how long audit entries are kept before the
 * daily prune deletes them. Pruned entries cannot be recovered.
 */
export const AUDIT_RETENTION_OPTIONS = ['30d', '60d', '90d', '180d', '365d', '730d', 'forever'] as const;
export type AuditRetention = (typeof AUDIT_RETENTION_OPTIONS)[number];
export const DEFAULT_AUDIT_RETENTION: AuditRetention = 'forever';

export function isAuditRetention(value: unknown): value is AuditRetention {
  return typeof value === 'string' && (AUDIT_RETENTION_OPTIONS as readonly string[]).includes(value);
}

/** Days to keep, or null to keep forever (also for unknown values: never prune by mistake). */
export function retentionDays(value: string): number | null {
  if (!isAuditRetention(value) || value === 'forever') return null;
  return parseInt(value, 10);
}

/** Entries older than this date are pruned; null when nothing is. */
export function retentionCutoff(value: string, now: Date = new Date()): Date | null {
  const days = retentionDays(value);
  return days === null ? null : new Date(now.getTime() - days * 24 * 60 * 60 * 1000);
}
