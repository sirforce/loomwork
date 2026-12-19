'use client';

import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { staleWords, type FieldDifference, type StaleDraft } from '@/lib/stale-draft';

interface Props {
  /** The refusal, or null when there is none (the dialog is closed) */
  stale: StaleDraft | null;
  /** "page", "post", "item" */
  what: string;
  /** What differs between the editor and what was saved; null while it is being read */
  differences: FieldDifference[] | null;
  busy: boolean;
  onKeepMine: () => void;
  onUseTheirs: () => void;
  onClose: () => void;
}

/**
 * Shown when a save was refused because someone saved a newer version (spec 076). Nothing has been overwritten
 * and nothing of mine is lost: the person reviews the differences and chooses.
 */
export function StaleDraftDialog({ stale, what, differences, busy, onKeepMine, onUseTheirs, onClose }: Props) {
  return (
    <Dialog open={stale !== null} onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="max-w-3xl">
        <DialogHeader>
          <DialogTitle>A newer version was saved</DialogTitle>
          <DialogDescription>{stale ? staleWords(stale, what) : ''}</DialogDescription>
        </DialogHeader>
        <div className="max-h-[50vh] space-y-3 overflow-y-auto text-sm" data-testid="stale-differences">
          {differences === null ? (
            <p className="text-muted-foreground">Reading the saved version…</p>
          ) : differences.length === 0 ? (
            <p className="text-muted-foreground">Your text and the saved version are the same. Use the saved version to carry on.</p>
          ) : (
            <>
              <p className="font-medium">Review the differences</p>
              {differences.map((d) => (
                <div key={d.key} className="rounded-md border p-3">
                  <p className="mb-2 font-medium">{d.label}</p>
                  <div className="grid gap-3 sm:grid-cols-2">
                    <div>
                      <p className="text-xs uppercase text-muted-foreground">Saved by {stale?.savedBy ?? 'someone else'}</p>
                      <p className="whitespace-pre-wrap break-words">{d.theirs}</p>
                    </div>
                    <div>
                      <p className="text-xs uppercase text-muted-foreground">Yours</p>
                      <p className="whitespace-pre-wrap break-words">{d.mine}</p>
                    </div>
                  </div>
                </div>
              ))}
            </>
          )}
        </div>
        <DialogFooter className="gap-2">
          <Button variant="outline" className="min-h-11" disabled={busy} onClick={onClose}>
            Keep editing
          </Button>
          <Button variant="outline" className="min-h-11" disabled={busy} onClick={onUseTheirs}>
            Use theirs
          </Button>
          <Button className="min-h-11" disabled={busy || differences === null} onClick={onKeepMine}>
            Keep mine
          </Button>
        </DialogFooter>
        <p className="text-xs text-muted-foreground">Keep mine saves your text as the newest version; theirs stays in the version history. Use theirs drops your unsaved changes.</p>
      </DialogContent>
    </Dialog>
  );
}
