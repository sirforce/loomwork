/** Who is editing an item (spec 076): what the API answers, and how the editors word it. */

export interface PresenceWho {
  type: 'person' | 'api_key' | 'system';
  id?: string;
  name: string;
}

export interface PresenceState {
  present: Array<{ who: PresenceWho; you: boolean; editing: boolean; since: string }>;
  lock: { who: PresenceWho; you: boolean; since: string } | null;
  heartbeat_seconds: number;
  ttl_seconds: number;
}

export type PresenceItem = { type: 'page'; pageType: string; slug: string } | { type: 'post'; slug: string } | { type: 'collection_item'; collection: string; item: number };

/** The query that finds an item's id */
export function itemLookup(item: PresenceItem): string {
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

/** A session id for one open editor: random, and nobody else's to know */
export function newSession(): string {
  const bytes = new Uint8Array(18);
  crypto.getRandomValues(bytes);
  return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
}

/** The other people here, by name, each once */
export function others(state: PresenceState | null): string[] {
  if (!state) return [];
  return [...new Set(state.present.filter((p) => !p.you).map((p) => p.who.name))];
}

/** Someone else holds the edit lock */
export function lockedByOther(state: PresenceState | null): PresenceWho | null {
  return state?.lock && !state.lock.you ? state.lock.who : null;
}

export function othersWords(names: string[]): string {
  if (names.length === 0) return '';
  if (names.length === 1) return `${names[0]} is also here`;
  if (names.length === 2) return `${names[0]} and ${names[1]} are also here`;
  return `${names[0]}, ${names[1]} and ${names.length - 2} more are also here`;
}

/** Splits what has arrived of an event stream into whole events and the rest */
export function readEvents(buffer: string): { events: Array<{ event: string; data: unknown }>; rest: string } {
  const events: Array<{ event: string; data: unknown }> = [];
  let rest = buffer;
  for (;;) {
    const cut = rest.indexOf('\n\n');
    if (cut === -1) break;
    const block = rest.slice(0, cut);
    rest = rest.slice(cut + 2);
    const event = /^event: (.+)$/m.exec(block)?.[1];
    const data = /^data: (.+)$/m.exec(block)?.[1];
    if (!event || !data) continue;
    try {
      events.push({ event, data: JSON.parse(data) as unknown });
    } catch {
      // Not ours to understand
    }
  }
  return { events, rest };
}
