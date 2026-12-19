'use client';

/* eslint-disable @next/next/no-img-element */
import { useEffect, useState } from 'react';
import { Loader2, RefreshCw } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from '@/components/ui/alert-dialog';
import { shareCardsApi, type ShareCardList } from '@/lib/share-cards';
import { canRedrawAllShareCards, useViewerAccess } from '@/lib/viewer-access';

/** Settings → SEO: how many share cards exist, the newest one, and Redraw all (spec 070). */
export function ShareCardsSection({ environmentName }: { environmentName: string }) {
  const canRedraw = canRedrawAllShareCards(useViewerAccess());
  const [list, setList] = useState<ShareCardList | null>(null);
  const [failed, setFailed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ kind: 'ok' | 'error'; text: string } | null>(null);

  useEffect(() => {
    let current = true;
    shareCardsApi.list().then(
      (result) => {
        if (current) setList(result);
      },
      () => {
        if (current) setFailed(true);
      }
    );
    return () => {
      current = false;
    };
  }, []);

  const redraw = async () => {
    setBusy(true);
    setMessage(null);
    try {
      await shareCardsApi.redrawAll();
      setMessage({ kind: 'ok', text: 'Asked for every card to be redrawn. This runs in the background; cards change as they finish.' });
    } catch (error) {
      setMessage({ kind: 'error', text: error instanceof Error ? error.message : 'Could not ask for the redraw' });
    } finally {
      setBusy(false);
    }
  };

  const sample = list?.data[0] ?? null;
  const off = list?.meta.mode === 'off';

  return (
    <Card>
      <CardHeader>
        <CardTitle>Share cards</CardTitle>
        <CardDescription>
          Published items with no image of their own get one drawn from their title, the site name, logo and theme. Items with an image, drafts and
          items hidden from search engines get none.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        {!list && !failed && (
          <p className="flex items-center gap-2 text-sm text-muted-foreground">
            <Loader2 className="h-4 w-4 animate-spin" aria-hidden /> Loading
          </p>
        )}
        {failed && <p className="text-sm text-muted-foreground">Could not load share cards.</p>}
        {list && (
          <>
            {off && <p className="text-sm text-muted-foreground">Share cards are switched off in this installation.</p>}
            <dl className="flex flex-wrap gap-6 text-sm">
              <div>
                <dt className="text-muted-foreground">Drawn</dt>
                <dd className="text-2xl font-semibold">{list.meta.counts.ready}</dd>
              </div>
              <div>
                <dt className="text-muted-foreground">Not drawn (characters the fonts lack)</dt>
                <dd className="text-2xl font-semibold">{list.meta.counts.skipped}</dd>
              </div>
            </dl>
            {sample?.url && (
              <div className="space-y-1">
                <p className="text-sm text-muted-foreground">Newest card</p>
                <img src={sample.url} alt="Newest share card" width={1200} height={630} className="h-auto w-full max-w-md rounded-md border" />
              </div>
            )}
            {canRedraw && !off && (
              <AlertDialog>
                <AlertDialogTrigger asChild>
                  <Button type="button" variant="outline" disabled={busy} className="min-h-[44px]">
                    {busy ? <Loader2 className="mr-2 h-4 w-4 animate-spin" aria-hidden /> : <RefreshCw className="mr-2 h-4 w-4" aria-hidden />}
                    Redraw all
                  </Button>
                </AlertDialogTrigger>
                <AlertDialogContent>
                  <AlertDialogHeader>
                    <AlertDialogTitle>Redraw every share card?</AlertDialogTitle>
                    <AlertDialogDescription>
                      Every card in {environmentName} is drawn again, also those that have not changed. Use this after replacing the logo file. Cards
                      redraw by themselves when a title, the site name or the theme changes.
                    </AlertDialogDescription>
                  </AlertDialogHeader>
                  <AlertDialogFooter>
                    <AlertDialogCancel>Cancel</AlertDialogCancel>
                    <AlertDialogAction onClick={redraw}>Redraw all</AlertDialogAction>
                  </AlertDialogFooter>
                </AlertDialogContent>
              </AlertDialog>
            )}
            {!canRedraw && <p className="text-sm text-muted-foreground">Admins and owners can redraw every card.</p>}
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
