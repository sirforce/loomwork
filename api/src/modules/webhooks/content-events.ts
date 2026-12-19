import { invalidateFeedCache } from '../feeds/feeds.service.js';
import { prisma } from '../../shared/database/client.js';
import { WebhooksService } from './webhooks.service.js';
import type { WebhookEventString } from './webhooks.types.js';
import { requestShareCards } from '../share-cards/request.js';

export type ContentKind = 'page' | 'post' | 'collection_item';
export type ContentStatusValue = 'draft' | 'published';

export interface ContentChange {
  action: 'created' | 'updated' | 'deleted';
  /** Status after the change (omit when the write didn't touch it). */
  status?: ContentStatusValue | undefined;
  /** Status before the change, for updates. */
  previousStatus?: ContentStatusValue | undefined;
}

/** The webhook event for a content change. */
export function contentEventName(kind: ContentKind, change: ContentChange): WebhookEventString {
  if (change.action === 'deleted') return `${kind}.deleted` as WebhookEventString;
  const status = change.status ?? change.previousStatus ?? 'draft';
  if (status === 'published') return `${kind}.published` as WebhookEventString;
  if (change.previousStatus === 'published' && kind !== 'post') return `${kind}.unpublished` as WebhookEventString;
  return `${kind}.draft` as WebhookEventString;
}

const service = new WebhooksService();

/**
 * Notify webhooks about a content change. Delivery is queued and retried by
 * the webhook worker; failures here are logged, never thrown, so a webhook
 * problem can't fail the content write that caused it.
 */
export async function emitContentEvent(
  organizationId: string,
  kind: ContentKind,
  change: ContentChange,
  data: Record<string, unknown>,
  log: { error: (...args: unknown[]) => void } = console
): Promise<void> {
  try {
    await service.trigger(organizationId, contentEventName(kind, change), { type: kind, ...data });
  } catch (error) {
    log.error({ err: error, kind, change }, 'Failed to queue webhook delivery');
  }
  // Spec 073: a post that was just restricted (or unpublished) must not stay in a feed this process holds
  if (kind === 'post') invalidateFeedCache(organizationId);
  // Spec 070: the item's share card may need drawing, redrawing or removing. Never awaited, never throws.
  void requestShareCards(organizationId);
}

/** Current status of an item, for telling "unpublished" from "draft" on updates. */
export async function currentStatus(
  organizationId: string,
  kind: ContentKind,
  key: { slug?: string; collectionKey?: string; numericId?: number }
): Promise<ContentStatusValue | undefined> {
  // Only used to name the webhook event: never let it fail the write
  try {
    return await lookupStatus(organizationId, kind, key);
  } catch {
    return undefined;
  }
}

async function lookupStatus(
  organizationId: string,
  kind: ContentKind,
  key: { slug?: string; collectionKey?: string; numericId?: number }
): Promise<ContentStatusValue | undefined> {
  const row =
    kind === 'page'
      ? await prisma.page.findFirst({ where: { organizationId, slug: key.slug! }, select: { status: true } })
      : kind === 'post'
        ? await prisma.post.findFirst({ where: { organizationId, slug: key.slug! }, select: { status: true } })
        : await prisma.collectionItem.findFirst({
            where: { organizationId, numericId: key.numericId!, collection: { key: key.collectionKey! } },
            select: { status: true },
          });
  if (!row) return undefined;
  return row.status === 'PUBLISHED' ? 'published' : 'draft';
}
