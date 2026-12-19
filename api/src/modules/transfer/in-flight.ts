/**
 * Work in flight when content is replaced (spec 051). A Replace restore deletes the content it replaces and
 * creates it again, with new ids. Reviews in progress, preview links and queued bulk operations point at the old
 * ids, and are not in any package, so they are closed here and the report says so. Review history is kept.
 */
import { Prisma, type ContentType } from '@prisma/client';
import type { ContentKind, ImportReport } from './package.types.js';

type Tx = Prisma.TransactionClient;

const TYPE_OF: Partial<Record<ContentKind, ContentType>> = { pages: 'PAGE', posts: 'POST', collection_items: 'COLLECTION_ITEM' };
const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

export async function closeWorkInFlight(tx: Tx, organizationId: string, replacing: Set<ContentKind>, report: ImportReport): Promise<void> {
  const types = [...replacing].map((k) => TYPE_OF[k]).filter((t): t is ContentType => !!t);
  if (types.length === 0) return;
  const where = { organizationId, contentType: { in: types } };

  const reviews = await tx.workflowInstance.findMany({ where: { ...where, status: 'IN_PROGRESS' }, select: { id: true, currentStageId: true } });
  if (reviews.length) {
    await tx.workflowHistory.createMany({
      data: reviews.map((r) => ({
        instanceId: r.id, fromStageId: r.currentStageId, toStageId: r.currentStageId, action: 'CANCEL' as const,
        actor: { type: 'system', id: 'restore' }, comment: 'The content was replaced by a restore',
      })),
    });
    await tx.workflowInstance.updateMany({
      where: { id: { in: reviews.map((r) => r.id) } },
      data: { status: 'CANCELLED', completedAt: new Date(), changesRequested: false, assignedTo: Prisma.DbNull, assignedToId: null, assignedToRole: null },
    });
  }

  const links = await tx.previewLink.findMany({ where, select: { id: true } });
  if (links.length) {
    await tx.previewVerificationCode.deleteMany({ where: { previewLinkId: { in: links.map((l) => l.id) } } });
    await tx.previewLink.deleteMany({ where: { id: { in: links.map((l) => l.id) } } });
  }

  const bulk = await tx.bulkOperation.updateMany({
    where: { ...where, status: { in: ['PENDING', 'IN_PROGRESS'] } },
    data: { status: 'CANCELLED', completedAt: new Date(), errorMessage: 'The content was replaced by a restore' },
  });

  const closed = [
    reviews.length && `${plural(reviews.length, 'review')} in progress ${reviews.length === 1 ? 'was' : 'were'} cancelled`,
    links.length && `${plural(links.length, 'preview link')} ${links.length === 1 ? 'was' : 'were'} removed`,
    bulk.count && `${plural(bulk.count, 'bulk operation')} ${bulk.count === 1 ? 'was' : 'were'} stopped`,
  ].filter(Boolean);
  if (closed.length) {
    (report.to_finish ??= []).push(`The content they pointed at was replaced, so ${closed.join(', ')}. Send items for review again and make new preview links where they are still needed.`);
  }
}
