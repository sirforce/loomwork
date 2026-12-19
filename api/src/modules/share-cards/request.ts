/**
 * Asking for share cards to be brought up to date (spec 070). Nothing here draws in the caller's request: a
 * request becomes a queued job, or, without a queue, a run in this process after the caller has moved on.
 * Never throws: a card is an extra, and must not fail the save that asked for it.
 */
import { prisma } from '../../shared/database/client.js';
import { recordAuditEvent } from '../../shared/audit/writer.js';
import { addShareCardsJob, type ShareCardsJobData } from '../../jobs/share-cards/share-cards.queue.js';
import { OrganizationMismatchError, reconcileShareCards, type ReconcileResult } from './reconcile.js';

export type ShareCardsMode = 'queue' | 'inline' | 'off';

/** `SHARE_CARDS` when set; otherwise off in tests, the queue when Redis is configured, else in this process. */
export function shareCardsMode(env: NodeJS.ProcessEnv = process.env): ShareCardsMode {
  if (env.SHARE_CARDS === 'queue' || env.SHARE_CARDS === 'inline' || env.SHARE_CARDS === 'off') return env.SHARE_CARDS;
  if (env.NODE_ENV === 'test') return 'off';
  return env.REDIS_URL ? 'queue' : 'inline';
}

const EMPTY: ReconcileResult = { drawn: 0, skipped: 0, unchanged: 0, removed: 0, more: false };

/** One job: reconcile, and ask again when the run stopped at its limit. An organization that is gone is done. */
export async function runShareCardsJob(data: ShareCardsJobData): Promise<ReconcileResult> {
  const org = await prisma.organization.findUnique({ where: { id: data.organizationId }, select: { id: true } });
  if (!org) return EMPTY;
  try {
    const result = await reconcileShareCards(data.organizationId, { ...(data.item && { item: data.item }), ...(data.force && { force: true }) });
    // The rest are missing or changed cards, which a plain run draws; forcing again would start over
    if (result.more) await requestShareCards(data.organizationId, data.item ? { item: data.item } : {});
    return result;
  } catch (error) {
    if (error instanceof OrganizationMismatchError) {
      recordAuditEvent({
        organizationId: data.organizationId,
        actorType: 'system',
        actorLabel: 'share-cards',
        action: 'seo.share_cards.refused',
        outcome: 'denied',
        resourceType: 'share_cards',
        ...(data.item && { resourceId: data.item.id }),
        metadata: { reason: error.code },
      });
    }
    throw error;
  }
}

// --- in-process runs (no queue): one at a time per organization. What is asked for during a run waits, each
// distinct request once (the same scope and force), and runs afterwards with the scope and force it was asked with.

interface Lane {
  waiting: Map<string, ShareCardsJobData>;
  done: Promise<void>;
}
const running = new Map<string, Lane>();

const laneKey = (data: ShareCardsJobData): string => `${data.item ? `${data.item.kind}.${data.item.id}` : 'all'}.${data.force ? 'force' : 'sync'}`;

function runInline(data: ShareCardsJobData): void {
  const current = running.get(data.organizationId);
  if (current) {
    current.waiting.set(laneKey(data), data);
    return;
  }
  const lane: Lane = { waiting: new Map([[laneKey(data), data]]), done: Promise.resolve() };
  lane.done = new Promise<void>((resolve) => {
    setImmediate(() => {
      void (async () => {
        for (;;) {
          const next = lane.waiting.entries().next();
          if (next.done) break;
          const [key, job] = next.value;
          lane.waiting.delete(key);
          try {
            await runShareCardsJob(job);
          } catch (error) {
            console.error(`Share cards failed: ${error instanceof Error ? error.message : String(error)}`);
          }
        }
        running.delete(data.organizationId);
        resolve();
      })();
    });
  });
  running.set(data.organizationId, lane);
}

/** Tests: wait for in-process runs to finish. */
export async function shareCardsIdle(): Promise<void> {
  while (running.size) await Promise.all([...running.values()].map((r) => r.done));
}

/**
 * Ask for an organization's cards (or one item's) to be brought up to date.
 * @returns how it was taken: 'queue', 'inline', or 'off' when cards are switched off or the queue did not answer
 */
export async function requestShareCards(
  organizationId: string,
  options: { item?: ShareCardsJobData['item']; force?: boolean } = {},
  env: NodeJS.ProcessEnv = process.env
): Promise<ShareCardsMode> {
  try {
    const mode = shareCardsMode(env);
    if (mode === 'off') return 'off';
    const data: ShareCardsJobData = { organizationId, ...(options.item && { item: options.item }), ...(options.force && { force: true }) };
    if (mode === 'inline') {
      runInline(data);
      return 'inline';
    }
    return (await addShareCardsJob(data)) ? 'queue' : 'off';
  } catch {
    return 'off';
  }
}
