import { prisma } from '@/lib/db';
import type { ActorType, AuditCategory, AuditOutcome, Prisma } from '@prisma/client';
import { sanitizeAuditMetadata } from './metadata';

export interface AuditLogInput {
  action: string;
  category: AuditCategory;
  outcome?: AuditOutcome;
  resourceType?: string;
  resourceId?: string;
  resourceName?: string;
  metadata?: Record<string, unknown>;
}

export interface AuditContext {
  actorType: ActorType;
  actorId?: string;
  actorEmail?: string;
  tenantId?: string;
  environmentId?: string;
  ipAddress?: string;
  userAgent?: string;
  requestId?: string;
}

interface AuditEntry extends AuditLogInput, AuditContext {
  timestamp: Date;
}

/**
 * Audit Service with batched writes for performance
 */
class AuditService {
  private queue: AuditEntry[] = [];
  private flushTimer: ReturnType<typeof setTimeout> | null = null;
  private readonly BATCH_SIZE = 100;
  private readonly FLUSH_INTERVAL_MS = 100;

  /**
   * Log an audit event (non-blocking)
   */
  log(input: AuditLogInput, context: AuditContext): void {
    const entry: AuditEntry = {
      ...input,
      ...context,
      timestamp: new Date(),
      outcome: input.outcome || 'SUCCESS',
    };

    this.queue.push(entry);

    // Immediate flush if queue is large
    if (this.queue.length >= this.BATCH_SIZE) {
      this.flush();
    } else if (!this.flushTimer) {
      // Schedule flush
      this.flushTimer = setTimeout(() => this.flush(), this.FLUSH_INTERVAL_MS);
    }
  }

  /**
   * Log an audit event and wait for it to be written
   */
  async logSync(input: AuditLogInput, context: AuditContext): Promise<void> {
    const entry: AuditEntry = {
      ...input,
      ...context,
      timestamp: new Date(),
      outcome: input.outcome || 'SUCCESS',
    };

    try {
      await prisma.auditLog.create({
        data: this.mapEntryToData(entry),
      });
    } catch (error) {
      console.error('Failed to write audit log:', error);
    }
  }

  private mapEntryToData(entry: AuditEntry): Prisma.AuditLogUncheckedCreateInput {
    return {
      timestamp: entry.timestamp,
      actorType: entry.actorType,
      actorId: entry.actorId,
      actorEmail: entry.actorEmail,
      action: entry.action,
      category: entry.category,
      outcome: entry.outcome,
      resourceType: entry.resourceType,
      resourceId: entry.resourceId,
      resourceName: entry.resourceName,
      tenantId: entry.tenantId,
      environmentId: entry.environmentId,
      ipAddress: entry.ipAddress,
      userAgent: entry.userAgent,
      requestId: entry.requestId,
      metadata: (entry.metadata ? sanitizeAuditMetadata(entry.metadata) : undefined) as Prisma.InputJsonValue | undefined,
      userId: entry.actorType === 'USER' ? entry.actorId : undefined,
    };
  }

  private async flush(): Promise<void> {
    if (this.flushTimer) {
      clearTimeout(this.flushTimer);
      this.flushTimer = null;
    }

    if (this.queue.length === 0) return;

    const entries = this.queue.splice(0, this.queue.length);

    const rows = entries.map((entry) => this.mapEntryToData(entry));
    try {
      await prisma.auditLog.createMany({ data: rows });
    } catch (error) {
      // One bad row (e.g. a tenant or environment deleted meanwhile) fails the whole batch:
      // write the rows one by one so the others are kept. Never throw.
      console.error('Failed to write audit logs in a batch, retrying one by one:', error instanceof Error ? error.message : error);
      for (const row of rows) {
        try {
          await prisma.auditLog.create({ data: row });
        } catch {
          try {
            // Last resort: keep the entry without its tenant/environment/user links
            await prisma.auditLog.create({
              data: { ...row, tenantId: null, environmentId: null, userId: null, metadata: { ...((row.metadata as object) ?? {}), unlinked: { tenantId: row.tenantId ?? null, environmentId: row.environmentId ?? null } } },
            });
          } catch (finalError) {
            console.error('Failed to write audit log', row.action, finalError instanceof Error ? finalError.message : finalError);
          }
        }
      }
    }
  }

  /**
   * Force flush all pending logs (useful for graceful shutdown)
   */
  async forceFlush(): Promise<void> {
    await this.flush();
  }
}

// Export singleton instance
export const auditService = new AuditService();

// Export convenience function
export function audit(input: AuditLogInput, context: AuditContext): void {
  auditService.log(input, context);
}

export async function auditSync(
  input: AuditLogInput,
  context: AuditContext
): Promise<void> {
  return auditService.logSync(input, context);
}

/**
 * Combined interface for logAuditEvent convenience function
 */
export interface LogAuditEventParams {
  action: string;
  category: AuditCategory;
  outcome?: AuditOutcome;
  actorType?: ActorType;
  actorId?: string;
  actorEmail?: string;
  resourceType?: string;
  resourceId?: string;
  resourceName?: string;
  tenantId?: string;
  environmentId?: string;
  ipAddress?: string;
  userAgent?: string;
  requestId?: string;
  metadata?: Record<string, unknown>;
}

/**
 * Convenience function for logging audit events with a single object
 * Defaults actorType to 'USER' if not specified
 */
export async function logAuditEvent(params: LogAuditEventParams): Promise<void> {
  const {
    action,
    category,
    outcome,
    actorType = 'USER',
    actorId,
    actorEmail,
    resourceType,
    resourceId,
    resourceName,
    tenantId,
    environmentId,
    ipAddress,
    userAgent,
    requestId,
    metadata,
  } = params;

  const input: AuditLogInput = {
    action,
    category,
    outcome,
    resourceType,
    resourceId,
    resourceName,
    metadata,
  };

  const context: AuditContext = {
    actorType,
    actorId,
    actorEmail,
    tenantId,
    environmentId,
    ipAddress,
    userAgent,
    requestId,
  };

  return auditService.logSync(input, context);
}
