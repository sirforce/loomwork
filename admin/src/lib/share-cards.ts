/**
 * Generated share cards (spec 070), through the content proxy.
 */
import { call } from './seo';

export type ShareCardType = 'page' | 'post' | 'collection_item';

/** How an editor knows an item: the API's id-based routes need its id, which `content-items` finds. */
export type ShareCardItem =
  | { type: 'page'; pageType: string; slug: string }
  | { type: 'post'; slug: string }
  | { type: 'collection_item'; collection: string; item: number };

export interface ShareCardRow {
  type: ShareCardType;
  id: string;
  locale: string;
  status: 'ready' | 'skipped';
  reason: string | null;
  url: string | null;
  updated_at: string;
}

export interface ShareCardList {
  data: ShareCardRow[];
  meta: { count: number; counts: { ready: number; skipped: number }; mode: 'queue' | 'inline' | 'off' };
}

export interface ShareCardLocale {
  locale: string;
  status: 'ready' | 'pending' | 'skipped' | 'none';
  reason: string | null;
  url: string | null;
  updated_at: string | null;
}

export interface ItemShareCards {
  type: ShareCardType;
  id: string;
  published: boolean;
  locales: ShareCardLocale[];
  mode: 'queue' | 'inline' | 'off';
}

function lookupQuery(item: ShareCardItem): string {
  const q = new URLSearchParams({ type: item.type, page_size: '1' });
  if (item.type === 'page') {
    q.set('slug', item.slug);
    q.set('page_type', item.pageType);
  } else if (item.type === 'post') {
    q.set('slug', item.slug);
  } else {
    q.set('collection', item.collection);
    q.set('item', String(item.item));
  }
  return q.toString();
}

export const shareCardsApi = {
  list: (query = 'page_size=1&status=ready') => call<ShareCardList>(`/admin/seo/share-cards/?${query}`),
  /** The item's id, or null when it does not exist (yet). */
  async itemId(item: ShareCardItem): Promise<string | null> {
    const found = await call<{ data: Array<{ id: string }> }>(`/admin/content-items/?${lookupQuery(item)}`);
    return found.data[0]?.id ?? null;
  },
  async forItem(type: ShareCardType, id: string): Promise<ItemShareCards> {
    return (await call<{ data: ItemShareCards }>(`/admin/seo/share-cards/${type}/${encodeURIComponent(id)}/`)).data;
  },
  redrawItem: (type: ShareCardType, id: string) =>
    call<{ data: { queued: boolean } }>('/admin/seo/share-cards/redraw/', { method: 'POST', body: JSON.stringify({ type, id }) }),
  redrawAll: () => call<{ data: { queued: boolean } }>('/admin/seo/share-cards/redraw/', { method: 'POST', body: JSON.stringify({ all: true }) }),
};

const NO_CARD: Record<string, string> = {
  noindex: 'Hidden from search engines, so no card is drawn.',
  has_image: 'Uses its own image, so no card is drawn.',
  no_url: 'This type has no URL pattern, so there is no page to share.',
  unsupported_characters: 'The title or description has characters the card fonts do not cover (another script, or symbols such as arrows). The site default image is used.',
  no_text: 'There is no title and no site name to put on a card.',
  draw_failed: 'The card could not be drawn. Regenerate tries again.',
};

/** One line for an editor about a locale's card. */
export function describeShareCard(entry: Pick<ShareCardLocale, 'status' | 'reason'>): string {
  if (entry.status === 'ready') return 'Drawn and in use.';
  if (entry.status === 'pending') return 'Waiting to be drawn. This usually takes under a minute.';
  return (entry.reason && NO_CARD[entry.reason]) || 'No card.';
}
