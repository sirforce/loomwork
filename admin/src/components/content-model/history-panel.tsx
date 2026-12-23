'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { modelApi, type Comparison, type ModelThing, type ModelVersion, type VersionDefinition } from '@/lib/content-model/client';
import { kindLabel, type FieldDef } from '@/lib/content-model/draft';
import { sourceWords, summaryLines, when } from '@/lib/content-model/words';
import { NativeSelect, Problem, Setting } from './controls';
import { ReviewDialog } from './review-dialog';

function Outline({ fields }: { fields: FieldDef[] }) {
  return (
    <ul className="space-y-1 text-sm">
      {fields.map((f) => (
        <li key={f.key}>
          <span className="font-mono">{f.key}</span> <span className="text-muted-foreground">{f.name ? `${f.name} · ` : ''}{kindLabel(f.type)}{f.required ? ' · required' : ''}</span>
          {f.fields && <div className="ml-4 mt-1 border-l pl-3"><Outline fields={f.fields} /></div>}
        </li>
      ))}
    </ul>
  );
}
const Side = ({ title, definition }: { title: string; definition: VersionDefinition }) => (
  <div className="min-w-0 break-words rounded-md border p-3"><h3 className="mb-2 text-sm font-medium">{title}</h3>{definition.fields?.length ? <Outline fields={definition.fields} /> : <p className="text-sm text-muted-foreground">No fields</p>}</div>
);

interface Props { thing: ModelThing; canEdit: boolean; dirty: boolean; environment: { name: string; type: string } | null; onRestored: (words: string) => Promise<void> }

/** Every version, what each changed, two of them side by side, and restoring one (spec 079, 4.6) */
export function HistoryPanel({ thing, canEdit, dirty, environment, onRestored }: Props) {
  const [versions, setVersions] = useState<ModelVersion[] | null>(null);
  const [next, setNext] = useState<number | null>(null);
  const [error, setError] = useState<unknown>(null);
  const [pair, setPair] = useState<{ from: number; to: number } | null>(null);
  const [found, setFound] = useState<Comparison | null>(null);
  // Of the two that are chosen now, not of those before
  const compared = found && pair && found.from.number === pair.from && found.to.number === pair.to ? found : null;
  const [restoring, setRestoring] = useState<number | null>(null);
  const comparison = useRef<HTMLElement>(null);
  /** The comparison is above the list: it comes into view and takes the keyboard when it is asked for */
  const compare = (from: number, to: number) => {
    setPair({ from, to });
    setTimeout(() => { comparison.current?.focus(); comparison.current?.scrollIntoView?.({ block: 'nearest' }); }, 0);
  };

  const load = useCallback((page: number) => modelApi.versions(thing, page).then((res) => {
    setVersions((had) => (page === 1 ? res.data : [...(had ?? []), ...res.data]));
    setNext(res.meta.next_page);
  }, setError), [thing]);
  useEffect(() => { void load(1); }, [load]);
  useEffect(() => {
    if (!pair) return;
    let alive = true;
    modelApi.compare(thing, pair.from, pair.to).then((c) => alive && setFound(c), (e: unknown) => alive && setError(e));
    return () => { alive = false; };
  }, [pair, thing]);

  if (!versions) return error ? <Problem error={error} onRetry={() => { setError(null); void load(1); }} /> : <p className="text-sm text-muted-foreground">Loading…</p>;
  const latest = versions[0]?.number ?? 0;
  const pick = (name: 'from' | 'to', label: string) => (
    <Setting id={`compare-${name}`} label={label}>
      <NativeSelect id={`compare-${name}`} value={pair![name]} onChange={(e) => setPair({ ...pair!, [name]: Number(e.target.value) })}>
        {versions.map((v) => <option key={v.number} value={v.number}>Version {v.number}, {when(v.created_at)}</option>)}
      </NativeSelect>
    </Setting>
  );
  const differences = compared ? summaryLines(compared.changes) : [];
  return (
    <div className="space-y-4">
      <Problem error={error} />
      {dirty && <p className="text-sm text-muted-foreground">Save or discard your changes before you restore a version.</p>}
      {pair && (
        <section ref={comparison} tabIndex={-1} aria-label="Comparison" className="min-w-0 space-y-3 rounded-lg border p-4 focus:outline-none">
          <div className="grid gap-3 sm:grid-cols-[1fr_1fr_auto] sm:items-end">
            {pick('from', 'From')}{pick('to', 'To')}
            <Button type="button" variant="outline" className="h-11" onClick={() => setPair(null)}>Close</Button>
          </div>
          {!compared ? <p className="text-sm text-muted-foreground">Comparing…</p> : (
            <>
              {differences.length ? <ul className="list-disc space-y-1 pl-5 text-sm">{differences.map((d) => <li key={d}>{d}</li>)}</ul> : <p className="text-sm">These two versions are the same.</p>}
              <div className="grid min-w-0 gap-3 md:grid-cols-2">
                <Side title={`Version ${compared.from.number}`} definition={compared.from.definition} />
                <Side title={`Version ${compared.to.number}`} definition={compared.to.definition} />
              </div>
            </>
          )}
        </section>
      )}
      <ol className="space-y-2" aria-label="Versions, newest first">
        {versions.map((v) => {
          const lines = summaryLines(v.summary);
          return (
            <li key={v.number} className="flex flex-wrap items-start justify-between gap-3 rounded-lg border p-3">
              <div className="min-w-0 space-y-1 text-sm">
                <p className="flex flex-wrap items-center gap-2 font-medium">Version {v.number} {v.number === latest && <Badge>Current</Badge>}</p>
                <p className="text-muted-foreground">{sourceWords(v)} · {when(v.created_at)}{v.saved_by ? ` · ${v.saved_by.name}` : ''}</p>
                {lines.length > 0 && <ul className="list-disc pl-5">{lines.map((l) => <li key={l}>{l}</li>)}</ul>}
              </div>
              {v.number !== latest && (
                <div className="flex gap-2">
                  <Button type="button" variant="outline" className="h-11" aria-label={`Compare version ${v.number} with the current one`} onClick={() => compare(v.number, latest)}>Compare</Button>
                  {canEdit && <Button type="button" variant="outline" className="h-11" aria-label={`Restore version ${v.number}`} disabled={dirty} onClick={() => setRestoring(v.number)}>Restore</Button>}
                </div>
              )}
            </li>
          );
        })}
      </ol>
      {next !== null && <Button type="button" variant="outline" className="h-11" onClick={() => void load(next)}>Show older versions</Button>}
      {restoring !== null && (
        <ReviewDialog
          title={`Restore version ${restoring}`} action="Restore" environment={environment} onClose={() => setRestoring(null)}
          preview={() => modelApi.previewRestore(thing, restoring)}
          apply={async () => { await modelApi.restore(thing, restoring); await onRestored(`Version ${restoring} is restored.`); setRestoring(null); }}
        />
      )}
    </div>
  );
}
