/**
 * Ready share cards for the items of a response (spec 070). One indexed query; nothing is drawn here.
 */
import { prisma } from '../../shared/database/client.js';
import type { SeoContext } from '../seo/site.service.js';
import type { CardKind } from './plan.js';

export const cardKey = (kind: CardKind, id: string, locale: string): string => `${kind}:${id}:${locale}`;

/**
 * The context with the ready cards of `ids`. A preview gets none: a card shows the published item. Any failure
 * leaves the context as it was: a card is an extra.
 */
export async function withCards(ctx: SeoContext, organizationId: string, kind: CardKind, ids: string[], preview = false): Promise<SeoContext> {
  if (preview || ids.length === 0) return ctx;
  try {
    const rows = await prisma.shareCard.findMany({
      where: { organizationId, kind, resourceId: { in: ids }, status: 'ready', url: { not: null } },
      select: { resourceId: true, locale: true, url: true },
    });
    if (rows.length === 0) return ctx;
    const cards = new Map(ctx.cards ?? []);
    for (const row of rows) cards.set(cardKey(kind, row.resourceId, row.locale), row.url!);
    return { ...ctx, cards };
  } catch {
    return ctx;
  }
}
