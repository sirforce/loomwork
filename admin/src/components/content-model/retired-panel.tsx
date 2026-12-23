'use client';

import { useCallback, useEffect, useState } from 'react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { DeleteConfirmDialog } from '@/components/shared/delete-confirm-dialog';
import { ModelError, modelApi, type ModelThing, type RetiredField } from '@/lib/content-model/client';
import { KEY, kindLabel } from '@/lib/content-model/draft';
import { counted, when } from '@/lib/content-model/words';
import { DirectChange, FocusBack, Problem, Setting, outsideDevelopment, type Environment } from './controls';
import { ReviewDialog } from './review-dialog';

/** Fields that were taken out while content had values in them: put back, or deleted for good (spec 079, 4.4) */
export function RetiredPanel({ thing, canEdit, dirty, environment, onRestored }: { thing: ModelThing; canEdit: boolean; dirty: boolean; environment: Environment; onRestored: (words: string) => Promise<void> }) {
  const [fields, setFields] = useState<RetiredField[] | null>(null);
  const [error, setError] = useState<unknown>(null);
  const [busy, setBusy] = useState(false);
  const [purging, setPurging] = useState<RetiredField | null>(null);
  /** Its old key is in use: it needs another one */
  const [taken, setTaken] = useState<{ id: string; key: string } | null>(null);
  /** Outside Development a field is put back, or deleted for good, only after the person says so */
  const outside = outsideDevelopment(environment);
  const [asking, setAsking] = useState<{ field: RetiredField; key?: string } | null>(null);
  const [sure, setSure] = useState(false);

  const load = useCallback(() => modelApi.retired(thing).then(setFields, setError), [thing]);
  useEffect(() => { void load(); }, [load]);

  async function act(work: () => Promise<unknown>, after: () => Promise<unknown>) {
    setBusy(true);
    setError(null);
    try {
      await work();
      setTaken(null);
      await after();
    } catch (e) {
      setError(e);
      return e;
    } finally {
      setBusy(false);
    }
    return null;
  }
  async function putBack(f: RetiredField, key?: string) {
    const refused = await act(() => modelApi.restoreField(thing, f.id, key), () => onRestored(`“${key ?? f.key}” is back, at the end of the fields it was in.`));
    if (refused instanceof ModelError && refused.code === 'FIELD_KEY_TAKEN') {
      setTaken({ id: f.id, key: `${f.key}_2` });
      setTimeout(() => document.getElementById(`key-${f.id}`)?.focus(), 0);
    }
  }
  const askPutBack = (f: RetiredField, key?: string) => (outside ? setAsking({ field: f, ...(key !== undefined && { key }) }) : void putBack(f, key));

  if (!fields) return error ? <Problem error={error} onRetry={() => { setError(null); void load(); }} /> : <p className="text-sm text-muted-foreground">Loading…</p>;
  return (
    <div className="space-y-4">
      <p className="text-sm text-muted-foreground">When a field is removed, or gets a type that can&apos;t hold what was in it, its values are kept here. They are not on your site.</p>
      <Problem error={error} />
      {fields.length === 0 && <p className="text-sm">There are no removed fields.</p>}
      {dirty && fields.length > 0 && <p className="text-sm text-muted-foreground">Save or discard your changes before you put a field back.</p>}
      <ul className="space-y-2">
        {fields.map((f) => (
          <li key={f.id} className="space-y-3 rounded-lg border p-3">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div className="min-w-0 text-sm">
                <p className="font-medium">{f.definition.name || f.key} <span className="font-mono font-normal text-muted-foreground">{f.path}</span></p>
                <p className="text-muted-foreground">{kindLabel(f.definition.type)} · {f.reason === 'removed' ? 'removed' : 'its type changed'} {when(f.retired_at)} · values in {counted(f.items, ['item', 'items'])}</p>
              </div>
              {canEdit && (
                <div className="flex gap-2">
                  <Button type="button" variant="outline" className="h-11" disabled={busy || dirty} aria-label={`Put back ${f.path}`} onClick={() => askPutBack(f)}>Put back</Button>
                  <Button type="button" variant="outline" className="h-11 text-destructive" disabled={busy} aria-label={`Delete ${f.path} for good`} onClick={() => setPurging(f)}>Delete for good</Button>
                </div>
              )}
            </div>
            {taken?.id === f.id && (
              <div className="flex flex-wrap items-end gap-2">
                <Setting id={`key-${f.id}`} label="Put it back under another key" hint={taken.key && !KEY.test(taken.key) ? <span className="text-destructive">A key has small letters, digits and _, and starts with a letter.</span> : undefined}>
                  <Input id={`key-${f.id}`} value={taken.key} aria-invalid={(taken.key !== '' && !KEY.test(taken.key)) || undefined} autoCapitalize="none" spellCheck={false} onChange={(e) => setTaken({ id: f.id, key: e.target.value })} className="h-11 font-mono text-sm" />
                </Setting>
                <Button type="button" className="h-11" disabled={busy || !KEY.test(taken.key)} onClick={() => askPutBack(f, taken.key)}>Put back</Button>
              </div>
            )}
          </li>
        ))}
      </ul>
      {asking && (
        <ReviewDialog
          title={`Put “${asking.key ?? asking.field.path}” back`} action="Put back" environment={environment} onClose={() => setAsking(null)}
          says={[`It comes back at the end of the fields it was in, with its values in ${counted(asking.field.items, ['item', 'items'])}.`]}
          apply={async () => { const { field, key } = asking; setAsking(null); await putBack(field, key); }}
        />
      )}
      {purging && (
        <DeleteConfirmDialog
          open onOpenChange={(open) => { if (!open) { setPurging(null); setSure(false); } }} title={`Delete “${purging.path}” for good`} confirmText={purging.key}
          description={`Its values in ${counted(purging.items, ['item', 'items'])} are deleted. Only a backup made before still has them.`}
          ready={!outside || sure}
          onConfirm={() => { const f = purging; void act(() => modelApi.purgeField(thing, f.id, f.key), load); }}
        >
          <FocusBack />
          <DirectChange environment={environment} sure={sure} onChange={setSure} />
        </DeleteConfirmDialog>
      )}
    </div>
  );
}
