/**
 * Cancelling the schedule of an item that goes away (spec 083, step 2). On its own, with nothing but the
 * database: the content services call it when they move an item to the trash, and they must not depend on the
 * scheduler (which publishes through them).
 */
import type { ContentType } from '@prisma/client';
import { prisma } from '../../shared/database/client.js';
import { recordAuditEvent } from '../../shared/audit/writer.js';

/** The states in which a schedule still has something to do */
export const WAITING = ['PENDING', 'ACTIVE', 'INACTIVE'] as const;

/**
 * An item in the trash is no longer scheduled, and is not scheduled again when it is taken out: whoever restores
 * it decides anew. Recorded once, with the reason; nothing happens when there was no schedule waiting.
 */
export async function cancelSchedulesOf(organizationId: string, contentType: ContentType, contentId: string, reason = 'content_trashed'): Promise<void> {
  const { count } = await prisma.contentSchedule.updateMany({
    where: { organizationId, contentType, contentId, status: { in: [...WAITING] } },
    data: { status: 'CANCELLED', nextExecutionAt: null },
  });
  if (!count) return;
  const kind = contentType.toLowerCase();
  recordAuditEvent({ organizationId, actorType: 'system', actorLabel: 'scheduler', action: 'content.schedule.cancelled', resourceType: kind, resourceId: contentId, metadata: { reason } });
}
