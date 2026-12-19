'use client';

/* eslint-disable @next/next/no-img-element */
import { useCallback, useEffect, useRef, useState } from 'react';
import { Loader2, RefreshCw } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { describeShareCard, shareCardsApi, type ItemShareCards, type ShareCardItem } from '@/lib/share-cards';
import { canRegenerateShareCard, useViewerAccess } from '@/lib/viewer-access';

interface Props {
  item: ShareCardItem;
  /** After a redraw is asked for, look again this many milliseconds later (the queue batches for ten seconds). */
  recheckMs?: number;
}

interface Loaded {
  cards: ItemShareCards | null;
  state: 'ready' | 'missing' | 'error';
}

/** The item's cards, or that it is not saved yet, or that loading failed. Sets no state: callers apply it. */
async function fetchCards(ref: ShareCardItem): Promise<Loaded> {
  try {
    const id = await shareCardsApi.itemId(ref);
    if (!id) return { cards: null, state: 'missing' };
    return { cards: await shareCardsApi.forItem(ref.type, id), state: 'ready' };
  } catch {
    return { cards: null, state: 'error' };
  }
}

/** The item's generated share card per locale, or why there is none, with Regenerate (spec 070). */
export function ShareCardStatus({ item, recheckMs = 13_000 }: Props) {
  const canRegenerate = canRegenerateShareCard(useViewerAccess());
  const [cards, setCards] = useState<ItemShareCards | null>(null);
  const [state, setState] = useState<'loading' | 'ready' | 'missing' | 'error'>('loading');
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ kind: 'ok' | 'error'; text: string } | null>(null);
  const key = JSON.stringify(item);

  const apply = useCallback((result: Loaded) => {
    setCards(result.cards);
    setState(result.state);
  }, []);

  // The look-again timer of a regenerate; cleared when the item changes or the panel goes, so a late answer for
  // one item never lands on another
  const recheck = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    let current = true;
    void fetchCards(JSON.parse(key) as ShareCardItem).then((result) => {
      if (current) apply(result);
    });
    return () => {
      current = false;
      if (recheck.current) clearTimeout(recheck.current);
      recheck.current = null;
    };
  }, [key, apply]);

  const regenerate = async () => {
    if (!cards) return;
    setBusy(true);
    setMessage(null);
    try {
      await shareCardsApi.redrawItem(cards.type, cards.id);
      setMessage({ kind: 'ok', text: 'Asked for a new card. It is drawn in the background and replaces this one shortly.' });
      if (recheck.current) clearTimeout(recheck.current);
      const asked = key;
      recheck.current = setTimeout(() => {
        const timer = recheck.current;
        void fetchCards(JSON.parse(asked) as ShareCardItem).then((result) => {
          // Still the same item, and no newer regenerate since
          if (recheck.current === timer) apply(result);
        });
      }, recheckMs);
    } catch (error) {
      setMessage({ kind: 'error', text: error instanceof Error ? error.message : 'Could not ask for a new card' });
    } finally {
      setBusy(false);
    }
  };

  return (
    <Card>
      <CardHeader>
        <CardTitle>Generated share card</CardTitle>
        <CardDescription>Drawn from the title, description and site theme when this item has no image of its own.</CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        {state === 'loading' && (
          <p className="flex items-center gap-2 text-sm text-muted-foreground">
            <Loader2 className="h-4 w-4 animate-spin" aria-hidden /> Loading
          </p>
        )}
        {state === 'error' && <p className="text-sm text-muted-foreground">Could not load the share card.</p>}
        {state === 'missing' && <p className="text-sm text-muted-foreground">Save this item first. A card is drawn once it is published.</p>}
        {state === 'ready' && cards && (
          <>
            {cards.mode === 'off' && <p className="text-sm text-muted-foreground">Share cards are switched off in this installation.</p>}
            {!cards.published && <p className="text-sm text-muted-foreground">Not published yet. A card is drawn once it is.</p>}
            <ul className="space-y-4">
              {cards.locales.map((entry) => (
                <li key={entry.locale} className="space-y-2">
                  <p className="text-sm">
                    <span className="font-medium uppercase">{entry.locale}</span> <span className="text-muted-foreground">{describeShareCard(entry)}</span>
                  </p>
                  {entry.url && (
                    <img
                      src={entry.url}
                      alt={`Share card (${entry.locale})`}
                      width={1200}
                      height={630}
                      className="h-auto w-full max-w-md rounded-md border"
                    />
                  )}
                </li>
              ))}
            </ul>
            {canRegenerate && cards.published && cards.mode !== 'off' && (
              <Button type="button" variant="outline" onClick={regenerate} disabled={busy} className="min-h-[44px]">
                {busy ? <Loader2 className="mr-2 h-4 w-4 animate-spin" aria-hidden /> : <RefreshCw className="mr-2 h-4 w-4" aria-hidden />}
                Regenerate
              </Button>
            )}
          </>
        )}
        {message && (
          <p role="status" className={message.kind === 'error' ? 'text-sm text-destructive' : 'text-sm text-muted-foreground'}>
            {message.text}
          </p>
        )}
      </CardContent>
    </Card>
  );
}
