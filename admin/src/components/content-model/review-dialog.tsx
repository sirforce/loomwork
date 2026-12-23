'use client';

import { useEffect, useState, type ReactNode } from 'react';
import { Loader2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import type { ModelPreview } from '@/lib/content-model/client';
import type { FieldDef } from '@/lib/content-model/draft';
import { changeLines, counted, curly } from '@/lib/content-model/words';
import { DirectChange, Notice, Problem, outsideDevelopment, useFocusBack } from './controls';

interface Props {
  title: string;
  /** What the button says */
  action: string;
  /** Asked when the dialog opens; changes nothing. Left out when `says` tells all there is */
  preview?: () => Promise<ModelPreview>;
  /** What happens, in place of what a preview finds */
  says?: string[];
  /** What changes besides content: said under what happens to content */
  notes?: string[];
  /** What is sent, to name the field a refusal is about */
  fields?: FieldDef[];
  /** Something to fill in first */
  children?: ReactNode;
  ready?: boolean;
  apply: () => Promise<void>;
  onClose: () => void;
  /** Outside Development a change is confirmed (spec 079, decision 3) */
  environment: { name: string; type: string } | null;
}

/** What a change does to content, before it is made. Saving, and restoring a version, both go through this. */
const NOTHING: ModelPreview = { changes: null, refused_when_next_published: null, warnings: [] };

export function ReviewDialog({ title, action, preview, says, notes = [], fields, children, ready = true, apply, onClose, environment }: Props) {
  const [told, setTold] = useState<ModelPreview | null>(preview ? null : NOTHING);
  const [error, setError] = useState<unknown>(null);
  const [busy, setBusy] = useState(false);
  const [sure, setSure] = useState(false);
  /** Counts up to ask the preview again after it failed */
  const [asked, setAsked] = useState(0);
  const outside = outsideDevelopment(environment);
  useFocusBack();

  useEffect(() => {
    if (!preview) return;
    let alive = true;
    preview().then((p) => alive && setTold(p), (e: unknown) => alive && setError(e));
    return () => { alive = false; };
    // (Asked for what is on the screen when the dialog opens, and again when the person asks)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [asked]);

  async function go() {
    setBusy(true);
    setError(null);
    try {
      await apply();
    } catch (e) {
      setError(e);
      setBusy(false);
    }
  }

  const lines = says ?? changeLines(told?.changes ?? null);
  const refused = told?.refused_when_next_published;
  return (
    <Dialog open onOpenChange={(open) => !open && !busy && onClose()}>
      <DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
          <DialogDescription>{told ? 'This is what happens to your content.' : error ? 'This can’t be done as it is.' : 'Checking what this does to your content…'}</DialogDescription>
        </DialogHeader>
        {children}
        <Problem error={error} fields={fields} onRetry={!told && error ? () => { setError(null); setAsked((n) => n + 1); } : undefined} />
        {!told && !error && <p className="flex items-center gap-2 text-sm text-muted-foreground"><Loader2 className="h-4 w-4 animate-spin" aria-hidden /> This can take a moment when there is a lot of content.</p>}
        {told && (
          <div className="space-y-4 text-sm">
            {lines.length > 0 ? <ul className="list-disc space-y-1 pl-5">{lines.map((l) => <li key={l}>{l}</li>)}</ul> : <p>Nothing in your content changes.</p>}
            {(told.changes?.page_types?.length ?? 0) > 1 && <p>Changes with it in: {told.changes!.page_types!.map((t) => t.slug).join(', ')}.</p>}
            {notes.map((n) => <p key={n}>{n}</p>)}
            {told.warnings.length > 0 && <Notice>{told.warnings.map((w) => <p key={w}>{curly(w)}</p>)}</Notice>}
            {refused && refused.items > 0 && (
              <Notice>
                <p>{counted(refused.items, ['item stays', 'items stay'])} as {refused.items === 1 ? 'it is' : 'they are'}, but can&apos;t be published again until this is filled in:</p>
                <ul className="list-disc pl-5">
                  {refused.examples.slice(0, 10).map((e) => <li key={`${e.id}-${e.locale}`}>{e.slug ?? `Item ${e.item}`} ({e.locale}): {e.problems.map((p) => p.message).join('; ')}</li>)}
                </ul>
                {refused.examples.length > 10 && <p>And more.</p>}
              </Notice>
            )}
            <DirectChange environment={environment} sure={sure} onChange={setSure} />
          </div>
        )}
        <DialogFooter>
          <Button type="button" variant="outline" className="h-11" disabled={busy} onClick={onClose}>Cancel</Button>
          <Button type="button" className="h-11" disabled={!told || !ready || busy || (outside && !sure)} onClick={() => void go()}>
            {busy && <Loader2 className="mr-2 h-4 w-4 animate-spin" aria-hidden />} {action}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
