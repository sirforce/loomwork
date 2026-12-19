'use client';

import { Button } from '@/components/ui/button';
import { EditingBanner } from '@/components/content/editing-banner';
import { StaleDraftDialog } from '@/components/content/stale-draft-dialog';
import { staleWords } from '@/lib/stale-draft';
import { useViewerAccess } from '@/lib/viewer-access';
import type { EditorGuard } from '@/hooks/use-editor-guard';

/** The banner and the conflict dialog of a content editor (spec 076) */
export function EditorGuards({ guard }: { guard: EditorGuard }) {
  const access = useViewerAccess();
  const canTakeOver = !access.isDemoVisitor && (access.isSuperAdmin === true || access.role === 'SUPER_ADMIN' || access.role === 'OWNER' || access.role === 'ADMIN' || access.role === 'EDITOR');
  return (
    <>
      <EditingBanner presence={guard.presence} what={guard.what} canTakeOver={canTakeOver} onReload={() => void guard.reload()} />
      {guard.stale && !guard.dialogOpen && (
        <div role="alert" className="mb-4 flex flex-wrap items-center justify-between gap-3 rounded-md border border-destructive/50 bg-destructive/10 p-3 text-sm" data-testid="stale-waiting">
          <span>{staleWords(guard.stale, guard.what)} Nothing is saved until you choose.</span>
          <Button variant="outline" className="min-h-11" onClick={guard.openDialog}>
            Review the differences
          </Button>
        </div>
      )}
      <StaleDraftDialog stale={guard.dialogOpen ? guard.stale : null} what={guard.what} differences={guard.differences} busy={guard.busy} onKeepMine={() => void guard.keepMine()} onUseTheirs={() => void guard.useTheirs()} onClose={guard.closeDialog} />
    </>
  );
}
