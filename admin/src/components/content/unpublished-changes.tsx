'use client';

import { useEffect, useState } from 'react';
import { Button } from '@/components/ui/button';
import { proxyFetch } from '@/lib/proxy-fetch';
import { itemLookup, type ContentPresenceItem } from '@/lib/editing-presence';
import { fieldDifferences, type FieldDifference } from '@/lib/stale-draft';

interface Props {
  /** The item open in the editor */
  item: ContentPresenceItem;
  /** "page", "post", "item" */
  what: string;
  labels: ReadonlyArray<{ key: string; label: string }>;
  /** What is in the editor now, by field */
  mine: Record<string, unknown>;
  /** What the site shows now, by field (a read as a site makes it) */
  loadLive: () => Promise<Record<string, unknown>>;
  /** Counts up when the draft is saved again, so that the comparison is made again */
  savedAt?: number | string | null | undefined;
  disabled?: boolean;
  /** After the draft was discarded: load what is live */
  onDiscarded: () => Promise<void> | void;
}

/** In a list: this live item has a draft waiting */
export function UnpublishedBadge({ waiting }: { waiting?: boolean | undefined }) {
  if (!waiting) return null;
  return (
    <span className="rounded-md bg-amber-100 px-2 py-1 text-xs font-medium text-amber-900 dark:bg-amber-950 dark:text-amber-100" data-testid="unpublished-badge">
      Unpublished changes
    </span>
  );
}

/**
 * Shown in an editor when a live item has saved changes that are not on the site: what differs from the live
 * version, and the two things to do about it. Saving never changes the site; this is where that becomes visible.
 */
export function UnpublishedChanges({ item, what, labels, mine, loadLive, savedAt, disabled, onDiscarded }: Props) {
  const [differences, setDifferences] = useState<FieldDifference[] | null>(null);
  const [confirming, setConfirming] = useState(false);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const key = itemLookup(item);
  const shown = JSON.stringify(mine);

  useEffect(() => {
    let alive = true;
    loadLive().then(
      (live) => alive && setDifferences(fieldDifferences(JSON.parse(shown) as Record<string, unknown>, live, labels)),
      () => alive && setDifferences(null)
    );
    return () => {
      alive = false;
    };
    // (`labels` and `loadLive` are made anew on every render; the item and what is in the editor decide)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, shown, savedAt]);

  async function discard() {
    setBusy(true);
    setProblem(null);
    try {
      const found = await proxyFetch(`/api/cms/admin/content-items/?${key}`, { credentials: 'include' });
      const id = found.ok ? ((await found.json()) as { data?: Array<{ id: string }> }).data?.[0]?.id : undefined;
      if (!id) throw new Error('The item could not be found.');
      const response = await proxyFetch(`/api/cms/content/${item.type}/${encodeURIComponent(id)}/draft/discard/`, { method: 'POST', credentials: 'include', headers: { 'Content-Type': 'application/json' }, body: '{}' });
      if (!response.ok) {
        const refused = (await response.json().catch(() => ({}))) as { message?: string; error?: string };
        throw new Error(refused.message ?? refused.error ?? 'The changes could not be discarded.');
      }
      setConfirming(false);
      await onDiscarded();
    } catch (error) {
      setProblem(error instanceof Error ? error.message : 'The changes could not be discarded.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <section aria-label="Unpublished changes" className="mb-4 rounded-md border border-amber-500/50 bg-amber-500/10 p-4 text-sm" data-testid="unpublished-panel">
      <p className="font-medium">This {what} is live, and your saved changes are not on the site yet.</p>
      <p className="mt-1 text-muted-foreground">
        Saving keeps a draft. <strong>Publish changes</strong>, at the top of this page, puts it on the site; <strong>Discard changes</strong> goes back to what is live. The draft stays in the version history either way.
      </p>

      {differences === null ? (
        <p className="mt-3 text-muted-foreground">Comparing with what is live…</p>
      ) : differences.length === 0 ? (
        <p className="mt-3 text-muted-foreground">The fields are the same as what is live. The change may be in the SEO tab.</p>
      ) : (
        <details className="mt-3" open={differences.length <= 3}>
          <summary className="min-h-11 cursor-pointer font-medium">
            {differences.length === 1 ? '1 field differs' : `${differences.length} fields differ`} from what is live: {differences.map((d) => d.label).join(', ')}
          </summary>
          <ul className="mt-2 space-y-2">
            {differences.map((d) => (
              <li key={d.key} className="rounded-md border bg-background p-3">
                <p className="mb-2 font-medium">{d.label}</p>
                <div className="grid gap-3 sm:grid-cols-2">
                  <div>
                    <p className="text-xs uppercase text-muted-foreground">On the site now</p>
                    <p className="whitespace-pre-wrap break-words">{d.theirs}</p>
                  </div>
                  <div>
                    <p className="text-xs uppercase text-muted-foreground">Your draft</p>
                    <p className="whitespace-pre-wrap break-words">{d.mine}</p>
                  </div>
                </div>
              </li>
            ))}
          </ul>
        </details>
      )}

      {problem && (
        <p role="alert" className="mt-3 text-destructive">
          {problem}
        </p>
      )}

      <div className="mt-3 flex flex-wrap items-center gap-2">
        {confirming ? (
          <>
            <span>Go back to what is live? Your draft is kept in the version history.</span>
            <Button variant="destructive" className="min-h-11" disabled={busy} onClick={() => void discard()}>
              Discard changes
            </Button>
            <Button variant="outline" className="min-h-11" disabled={busy} onClick={() => setConfirming(false)}>
              Cancel
            </Button>
          </>
        ) : (
          <Button variant="outline" className="min-h-11" disabled={disabled || busy} onClick={() => setConfirming(true)}>
            Discard changes…
          </Button>
        )}
      </div>
    </section>
  );
}
