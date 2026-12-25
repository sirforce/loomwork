'use client';

import { useEffect, useRef, useState } from 'react';
import { Button } from '@/components/ui/button';
import { ContentHistory, type Restored } from '@/components/content/history-panel';
import type { EditorGuard } from '@/hooks/use-editor-guard';
import type { HistoryItem, Schema } from '@/lib/content-history';
import { useOptionalTenant } from '@/lib/tenant-context';
import { canRestoreVersions, useViewerAccess } from '@/lib/viewer-access';

interface Props {
  item: HistoryItem;
  /** "page", "post", "item" */
  what: string;
  schema: Schema;
  status: 'draft' | 'published';
  guard: EditorGuard;
  /** What autosave is doing, and whether the editor holds something that is not saved */
  saving: boolean;
  unsaved: boolean;
  failed: boolean;
  onRestored: (result: Restored) => Promise<void> | void;
}

/** Why an editor's History tab restores nothing just now: a restore is a save, and waits for the editor's own */
export function restoreBlockedBy({ guard, what, saving, unsaved, failed }: Pick<Props, 'guard' | 'what' | 'saving' | 'unsaved' | 'failed'>): string | null {
  const other = guard.presence.lockedBy;
  if (other) return `${other.name} is editing this ${what}. You can look at the history; to restore a version, take over editing first.`;
  if (guard.stale) return `A newer version was saved while you were editing. Choose what to keep, at the top of this page, before you restore a version.`;
  if (failed) return `Your last change could not be saved. Save it, or reload the page, before you restore a version.`;
  if (saving || unsaved) return 'Your changes are still being saved. You can restore a version as soon as they are saved.';
  return null;
}

/** The History tab of a content editor (spec 083, step 1): who may restore, and when, come from the editor */
export function EditorHistory({ item, what, schema, status, guard, saving, unsaved, failed, onRestored }: Props) {
  const access = useViewerAccess();
  const environment = useOptionalTenant()?.currentEnvironment ?? null;
  return (
    <ContentHistory
      item={item}
      what={what}
      schema={schema}
      canRestore={canRestoreVersions(access)}
      blockedBy={restoreBlockedBy({ guard, what, saving, unsaved, failed })}
      itemStatus={status}
      environment={environment ? { name: environment.name, type: environment.type } : null}
      onRestored={onRestored}
    />
  );
}

/** What a restore did, in one sentence */
export function restoredWords(restored: Restored): string {
  return restored.as === 'published'
    ? `Version ${restored.restored} is restored and published (version ${restored.version}). It is on the site and in the Content tab now.`
    : `Version ${restored.restored} is restored as a draft (version ${restored.version}). It is in the Content tab now; the site has not changed.`;
}

/** A restore that was said once is not said again when the editor reads the item another time (a publish) */
const said = new WeakSet<Restored>();

/**
 * Above the editor after a restore: what was done, and what it means for the site. The editor reads the item
 * again after a restore and is drawn anew, so the keyboard would be left nowhere: this takes it. It is a live
 * region that is there before it has anything to say, so that what it says is announced.
 */
export function RestoredNotice({ restored, onDismiss }: { restored: Restored | null; what?: string; onDismiss: () => void }) {
  const box = useRef<HTMLDivElement>(null);
  const [shown, setShown] = useState<Restored | null>(null);
  useEffect(() => {
    // (A moment after the empty region is there)
    const soon = setTimeout(() => {
      setShown(restored);
      if (restored && !said.has(restored)) {
        said.add(restored);
        box.current?.focus();
        box.current?.scrollIntoView?.({ block: 'nearest' });
      }
    }, 0);
    return () => clearTimeout(soon);
  }, [restored]);
  return (
    <div
      ref={box} role="status" aria-live="polite" tabIndex={-1} data-testid="restored-notice"
      className={shown ? 'mb-4 flex flex-wrap items-center justify-between gap-3 rounded-md border border-green-600/40 bg-green-600/10 p-3 text-sm focus:outline-none focus-visible:ring-2 focus-visible:ring-ring' : 'sr-only'}
    >
      {shown && (
        <>
          <span>{restoredWords(shown)}</span>
          <Button type="button" variant="outline" className="h-11" onClick={onDismiss}>Dismiss</Button>
        </>
      )}
    </div>
  );
}
