'use client';

import { Lock, Users } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { others, othersWords } from '@/lib/editing-presence';
import type { EditingPresence } from '@/hooks/use-editing-presence';

interface Props {
  presence: EditingPresence;
  /** "page", "post", "item" */
  what: string;
  /** Editors and above can take over; a Viewer is shown who is editing and no button */
  canTakeOver: boolean;
  /** Load the newest saved version (dropping what is unsaved here) */
  onReload: () => void;
}

/**
 * Above an editor (spec 076): who else is here, who is editing, and news of a save by someone else. Absent when
 * there is nothing to say, and when presence is unavailable.
 */
export function EditingBanner({ presence, what, canTakeOver, onReload }: Props) {
  const { lockedBy, savedByOther, notice } = presence;
  const also = othersWords(others(presence.state).filter((name) => name !== lockedBy?.name));
  if (!lockedBy && !savedByOther && !notice && !also) return null;
  return (
    <div className="mb-4 space-y-2" data-testid="editing-banner">
      {lockedBy && (
        <div role="status" className="flex flex-wrap items-center justify-between gap-3 rounded-md border border-amber-500/50 bg-amber-500/10 p-3 text-sm">
          <span className="flex items-center gap-2">
            <Lock className="h-4 w-4 shrink-0" aria-hidden />
            <span>
              <strong>{lockedBy.name}</strong> is editing this {what}. You are reading it; your editor is read-only.
            </span>
          </span>
          {canTakeOver && (
            <Button variant="outline" className="min-h-11" onClick={() => void presence.takeOver()}>
              Take over
            </Button>
          )}
        </div>
      )}
      {notice && (
        <div role="status" className="rounded-md border bg-muted/50 p-3 text-sm">
          {notice}
        </div>
      )}
      {savedByOther && (
        <div role="status" className="flex flex-wrap items-center justify-between gap-3 rounded-md border border-amber-500/50 bg-amber-500/10 p-3 text-sm">
          <span>
            {savedByOther.name ?? 'Someone'} saved a newer version of this {what}. What you see is older.
          </span>
          <Button variant="outline" className="min-h-11" onClick={onReload}>
            Load the newest
          </Button>
        </div>
      )}
      {also && (
        <p className="flex items-center gap-2 text-sm text-muted-foreground">
          <Users className="h-4 w-4" aria-hidden /> {also}.
        </p>
      )}
    </div>
  );
}
