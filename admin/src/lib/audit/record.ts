/**
 * One call per mutating route (spec 056): who (from the session), what, where
 * and the request context. Never throws: auditing must not break a request.
 */
import { audit, type AuditLogInput } from './audit-service';
import { getAuditContext } from './audit-context';

export interface RecordAuditInput extends AuditLogInput {
  /** Overrides the session's active tenant (null: not tenant-scoped) */
  tenantId?: string | null;
  /** Overrides the session's active environment (null: none) */
  environmentId?: string | null;
}

export async function recordAudit(input: RecordAuditInput): Promise<void> {
  const { tenantId, environmentId, ...entry } = input;
  try {
    const context = await getAuditContext();
    audit(entry, {
      ...context,
      ...(tenantId !== undefined && { tenantId: tenantId ?? undefined }),
      ...(environmentId !== undefined && { environmentId: environmentId ?? undefined }),
      // A tenant given without an environment: a tenant-level action, not the session's environment
      ...(tenantId !== undefined && environmentId === undefined && { environmentId: undefined }),
    });
  } catch (error) {
    console.error('[audit] failed to record', input.action, error instanceof Error ? error.message : error);
  }
}
