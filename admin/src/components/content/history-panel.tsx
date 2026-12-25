'use client';

import { useCallback, useEffect, useId, useMemo, useRef, useState, type ReactNode } from 'react';
import { Loader2 } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { refusalFrom } from '@/lib/content-refusal';
import {
  changedWords,
  differences,
  historyApi,
  historyPath,
  problemWords,
  referenceNames,
  referenceTargets,
  sharedMinutes,
  statusWords,
  summaryWords,
  versionFields,
  when,
  whoWords,
  type Comparison,
  type HistoryItem,
  type Line,
  type RestoreAs,
  type Schema,
  type Version,
  type VersionDetail,
} from '@/lib/content-history';
import { staleFrom } from '@/lib/stale-draft';
import { cn } from '@/lib/utils';

export interface Restored {
  /** The version whose content was restored */
  restored: number;
  /** The new version that holds it */
  version: number;
  as: RestoreAs;
}

interface Props {
  /** The item open in the editor */
  item: HistoryItem;
  /** "page", "post", "item" */
  what: string;
  /** The fields of its page type or collection (a post's are fixed), to read values with */
  schema: Schema;
  /** Editors and above. The proxy and the API decide; this keeps a button that cannot work out of sight */
  canRestore: boolean;
  /** Why nothing can be restored just now (unsaved changes, someone else is editing), or null */
  blockedBy: string | null;
  itemStatus: 'draft' | 'published';
  /** Outside Development, publishing from here is confirmed with a tick */
  environment: { name: string; type: string } | null;
  /** The language whose history this is. Left out: the one the editors work in */
  locale?: string;
  /** After a restore: load what is saved now into the editor */
  onRestored: (result: Restored) => Promise<void> | void;
}

const NO_RESTORE = 'You do not have permission to restore versions here. Ask an Admin.';
/** Runs of lines that both versions have are folded when they are longer than this, with this many kept at each end */
const FOLD_OVER = 8;
const FOLD_KEEP = 2;

function LineText({ line }: { line: Line }) {
  return (
    <>
      {/* A thumbnail of a file in the media library, at its own address (as the media field shows it). Its name
          is the text beside it, so the picture itself says nothing more to a screen reader. */}
      {/* eslint-disable-next-line @next/next/no-img-element */}
      {line.media && <img src={line.media} alt="" loading="lazy" onError={(e) => { e.currentTarget.style.display = 'none'; }} className="mr-2 inline-block h-10 w-10 rounded border object-cover align-middle" />}
      {line.label && <span className="text-muted-foreground">{line.label}{line.text ? ': ' : ':'}</span>}
      {line.parts ? line.parts.map((part, i) => (part.changed ? <strong key={i} className="font-semibold underline decoration-2 underline-offset-2">{part.text}</strong> : <span key={i}>{part.text}</span>)) : line.heading || line.row ? <span className="font-semibold">{line.text}</span> : line.text}
    </>
  );
}

function OneLine({ line, side }: { line: Line; side?: 'before' | 'after' | undefined }) {
  const indent = { paddingLeft: `${line.depth}rem` };
  if (!line.changed || !side) {
    return <p className={cn('min-w-0 whitespace-pre-wrap break-words', side && 'border-l-4 border-transparent pl-2')} style={indent}><LineText line={line} /></p>;
  }
  // Not by colour alone: a sign in front, the word for a screen reader, and a border that forced colours keep
  const removed = side === 'before';
  return (
    <p className="min-w-0 whitespace-pre-wrap break-words" style={indent}>
      <span className={cn('block rounded-r border-l-4 pl-2', removed ? 'border-red-700 bg-red-500/15' : 'border-green-700 bg-green-500/20')} data-change={removed ? 'removed' : 'added'}>
        <span aria-hidden="true" className="mr-1 select-none font-mono font-bold">{removed ? '−' : '+'}</span>
        <span className="sr-only">{removed ? 'Removed: ' : 'Added: '}</span>
        {removed ? <del className="no-underline"><LineText line={line} /></del> : <ins className="no-underline"><LineText line={line} /></ins>}
      </span>
    </p>
  );
}

/** A value in lines: its rows and sections indented, pictures with a thumbnail, what one side alone has marked */
function Lines({ lines, side }: { lines: Line[]; side?: 'before' | 'after' }) {
  // In a comparison, a long run that both versions have is folded: what differs is not pages apart
  const groups: Array<{ fold: boolean; from: number; to: number }> = [];
  for (let i = 0; i < lines.length; ) {
    let end = i;
    while (end < lines.length && !lines[end]!.changed) end++;
    if (side && end - i > FOLD_OVER) {
      groups.push({ fold: false, from: i, to: i + FOLD_KEEP }, { fold: true, from: i + FOLD_KEEP, to: end - FOLD_KEEP }, { fold: false, from: end - FOLD_KEEP, to: end });
      i = end;
    } else {
      const to = end > i ? end : i + 1;
      groups.push({ fold: false, from: i, to });
      i = to;
    }
  }
  return (
    <div className="space-y-0.5 text-sm">
      {groups.map((group) =>
        group.fold ? (
          <details key={group.from} className="text-muted-foreground">
            <summary className="flex min-h-11 cursor-pointer items-center pl-3">… {group.to - group.from} unchanged lines</summary>
            <div className="space-y-0.5 text-foreground">{lines.slice(group.from, group.to).map((line, i) => <OneLine key={i} line={line} side={side} />)}</div>
          </details>
        ) : (
          lines.slice(group.from, group.to).map((line, i) => <OneLine key={group.from + i} line={line} side={side} />)
        )
      )}
    </div>
  );
}

const TYPE_WORDS = { added: 'Added', removed: 'Removed', modified: 'Changed' } as const;
const Wait = ({ children }: { children: ReactNode }) => <p role="status" className="flex items-center gap-2 text-sm text-muted-foreground"><Loader2 className="h-4 w-4 animate-spin" aria-hidden /> {children}</p>;

type Panel = { kind: 'view'; n: number } | { kind: 'compare'; from: number; to: number } | null;

/** The version history of a page, a post or a collection item: every version, one in full, two compared, one restored */
export function ContentHistory({ item, what, schema, canRestore, blockedBy, itemStatus, environment, locale, onRestored }: Props) {
  const [base, setBase] = useState<string | null>(null);
  const [versions, setVersions] = useState<Version[] | null>(null);
  const [total, setTotal] = useState(0);
  const [more, setMore] = useState<number | null>(null);
  /** There are more versions than one request brings: how many are shown is said */
  const [paged, setPaged] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const [moreError, setMoreError] = useState<unknown>(null);
  const [loadingMore, setLoadingMore] = useState(false);
  /** One panel at a time above the list: a version in full, or two compared */
  const [panel, setPanel] = useState<Panel>(null);
  const [loaded, setLoaded] = useState<VersionDetail | null>(null);
  const [found, setFound] = useState<Comparison | null>(null);
  /** What could not be read, and for which request: an answer that is not for what is shown now is not shown */
  const [failed, setFailed] = useState<{ of: string; error: unknown } | null>(null);
  const [restoring, setRestoring] = useState<Version | null>(null);
  /** The titles of what reference fields point at: asked for when a value is first shown */
  const [names, setNames] = useState<Map<string, string> | null>(null);
  const panelRef = useRef<HTMLElement>(null);
  const reasonRef = useRef<HTMLParagraphElement>(null);
  /** The button that opened the panel: the keyboard goes back to it when the panel closes */
  const opener = useRef<HTMLElement | null>(null);
  /** ...and the one that opened the restore dialog, likewise */
  const restoreOpener = useRef<HTMLElement | null>(null);
  const alive = useRef(true);
  const reasonId = useId();
  const key = JSON.stringify(item);
  const schemaKey = JSON.stringify([schema.fields, schema.components ?? null]);
  // (An editor makes `schema` anew on every render; what it says decides)
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const named = useMemo<Schema>(() => ({ fields: schema.fields, ...(schema.components && { components: schema.components }), ...(names && { names }) }), [schemaKey, names]);

  useEffect(() => {
    alive.current = true;
    return () => { alive.current = false; };
  }, []);

  const load = useCallback(
    async (page: number) => {
      const at = base ?? (await historyPath(JSON.parse(key) as HistoryItem));
      if (!alive.current) return;
      if (!base) setBase(at);
      const res = await historyApi.list(at, page, locale);
      if (!alive.current) return;
      setVersions((had) => (page === 1 ? res.data : [...(had ?? []), ...res.data.filter((v) => !(had ?? []).some((h) => h.version_number === v.version_number))]));
      setTotal(res.meta.count);
      setMore(res.meta.current_page < res.meta.total_pages ? res.meta.current_page + 1 : null);
      if (res.meta.total_pages > 1) setPaged(true);
    },
    [base, key, locale]
  );
  const first = useCallback(() => load(1).then(() => alive.current && setError(null), (e: unknown) => alive.current && setError(e)), [load]);
  useEffect(() => {
    // (Asks the API; what it sets, it sets when the answer is there)
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void first();
    // (Once for the item: `load` changes when the item's id has been found)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, locale]);

  const viewing = panel?.kind === 'view' ? panel.n : null;
  // The older version is always on the left, whichever way round the two were chosen
  const lo = panel?.kind === 'compare' ? Math.min(panel.from, panel.to) : null;
  const hi = panel?.kind === 'compare' ? Math.max(panel.from, panel.to) : null;

  useEffect(() => {
    if (viewing === null || !base) return;
    let on = true;
    historyApi.version(base, viewing, locale).then((d) => on && setLoaded(d), (e: unknown) => on && setFailed({ of: `view:${viewing}`, error: e }));
    return () => { on = false; };
  }, [viewing, base, locale]);

  useEffect(() => {
    if (lo === null || hi === null || !base || lo === hi) return;
    let on = true;
    historyApi.compare(base, lo, hi, locale).then((c) => on && setFound(c), (e: unknown) => on && setFailed({ of: `compare:${lo}:${hi}`, error: e }));
    return () => { on = false; };
  }, [lo, hi, base, locale]);

  // References are shown by the titles of what they point at, once a value is on the screen and they are known
  const wantsNames = (panel !== null || restoring !== null) && names === null;
  useEffect(() => {
    if (!wantsNames) return;
    const model = JSON.parse(schemaKey) as [Schema['fields'], Schema['components'] | null];
    const asked: Schema = { fields: model[0], ...(model[1] && { components: model[1] }) };
    if (!referenceTargets(asked).length) return;
    let on = true;
    void referenceNames(asked).then((known) => on && alive.current && setNames(known));
    return () => { on = false; };
  }, [wantsNames, schemaKey]);

  // Of what is chosen now, not of what was chosen before
  const compared = found && lo !== null && found.from_version === lo && found.to_version === hi ? found : null;
  const detail = loaded && loaded.version_number === viewing ? loaded : null;
  const shownFields = useMemo(() => (detail ? versionFields(detail, named) : []), [detail, named]);
  const diffs = useMemo(() => (compared ? differences(compared.changes, named) : []), [compared, named]);

  if (!versions) {
    return error ? (
      <div role="alert" className="rounded-md border border-destructive/40 bg-destructive/5 p-3 text-sm text-destructive">
        <p>{problemWords(error, 'The history could not be loaded.')}</p>
        <Button type="button" variant="outline" className="mt-2 h-11 text-foreground" onClick={() => { setError(null); void first(); }}>Try again</Button>
      </div>
    ) : (
      <Wait>Loading the history…</Wait>
    );
  }
  if (versions.length === 0) return <p className="text-sm text-muted-foreground" data-testid="history-empty">No versions yet. The first save of this {what} adds one.</p>;

  const newest = versions[0]!.version_number;
  const newestIsDraft = versions[0]!.is_draft;
  const live = versions.find((v) => v.live)?.version_number ?? null;
  const seconds = sharedMinutes(versions);
  const viewError = failed?.of === `view:${viewing}` ? failed.error : null;
  const compareError = lo !== null && failed?.of === `compare:${lo}:${hi}` ? failed.error : null;

  /** A panel opens above the list: it comes into view and takes the keyboard; the other one closes */
  const open = (next: NonNullable<Panel>, from: HTMLElement | null) => {
    if (!panel) opener.current = from;
    setPanel(next);
    setTimeout(() => { panelRef.current?.focus(); panelRef.current?.scrollIntoView?.({ block: 'nearest' }); }, 0);
  };
  const close = () => {
    setPanel(null);
    const back = opener.current;
    setTimeout(() => (back?.isConnected ? back : document.querySelector<HTMLElement>('[data-testid="content-history"] ol button'))?.focus(), 0);
  };
  /** The dialog closed without a restore: the keyboard is back where it was (a dialog without a trigger leaves it nowhere) */
  const closeRestore = () => {
    setRestoring(null);
    const back = restoreOpener.current;
    setTimeout(() => { if (back?.isConnected) back.focus(); }, 0);
  };
  /** Restore, where it is offered. While it cannot be done it says why, and stays reachable to be asked */
  const restoreButton = (v: Version, text: string, label = `Restore version ${v.version_number}`) => {
    if (!canRestore || v.version_number === newest) return null;
    const blocked = blockedBy !== null;
    return (
      <Button
        type="button" variant="outline" className={cn('h-11', blocked && 'cursor-not-allowed opacity-50')} aria-label={label}
        {...(blocked && { 'aria-disabled': true, 'aria-describedby': reasonId })}
        onClick={(e) => {
          if (!blocked) {
            restoreOpener.current = e.currentTarget;
            return setRestoring(v);
          }
          reasonRef.current?.focus();
          reasonRef.current?.scrollIntoView?.({ block: 'nearest' });
        }}
      >{text}</Button>
    );
  };
  const byNumber = (n: number | null) => versions.find((v) => v.version_number === n);
  // (A label beside its list, not around it: the name of the list is the word alone, not its versions too)
  const pick = (name: 'from' | 'to', label: string) => panel?.kind === 'compare' && (
    <div className="min-w-0 space-y-1 text-sm">
      <label htmlFor={`${reasonId}-${name}`} className="block font-medium">{label}</label>
      <select id={`${reasonId}-${name}`} className="h-11 w-full min-w-0 rounded-md border border-input bg-background px-3 text-sm" value={panel[name]} onChange={(e) => setPanel({ ...panel, [name]: Number(e.target.value) })}>
        {versions.map((v) => <option key={v.version_number} value={v.version_number}>Version {v.version_number} · {statusWords(v, newest).toLowerCase()} · {when(v.created_at, seconds.has(v.version_number))}</option>)}
      </select>
    </div>
  );

  return (
    <div className="space-y-4" data-testid="content-history">
      <p className="text-sm text-muted-foreground">
        Every save that changes something adds a version. {canRestore ? 'Restoring one writes a new version on top with its content, and deletes nothing.' : 'You can look at every version and compare them. Editors can restore a version.'}
      </p>
      {error !== null && <p role="alert" className="text-sm text-destructive">{problemWords(error, 'The history could not be loaded.')}</p>}
      {canRestore && blockedBy && <p ref={reasonRef} id={reasonId} tabIndex={-1} role="status" className="rounded-md border border-amber-500/40 bg-amber-500/10 p-3 text-sm focus:outline-none focus-visible:ring-2 focus-visible:ring-ring" data-testid="history-blocked">{blockedBy}</p>}

      {viewing !== null && (
        <section ref={panelRef} tabIndex={-1} aria-label={`Version ${viewing}`} className="min-w-0 space-y-3 rounded-lg border p-4 focus:outline-none">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <h2 className="text-base font-semibold">Version {viewing}</h2>
            <div className="flex flex-wrap gap-2">
              {byNumber(viewing) && restoreButton(byNumber(viewing)!, 'Restore this version')}
              <Button type="button" variant="outline" className="h-11" onClick={close}>Close</Button>
            </div>
          </div>
          {viewError !== null && !detail ? <p role="alert" className="text-sm text-destructive">{problemWords(viewError, 'This version could not be loaded.')}</p> : !detail ? <Wait>Loading version {viewing}…</Wait> : (
            <>
              <p className="text-sm text-muted-foreground">{statusWords(detail, newest)} · <time dateTime={detail.created_at}>{when(detail.created_at, seconds.has(detail.version_number))}</time>{whoWords(detail.saved_by) ? ` · ${whoWords(detail.saved_by)}` : ''}</p>
              <dl className="space-y-3">
                {shownFields.map((f) => (
                  <div key={f.field} className="min-w-0 rounded-md border p-3">
                    <dt className="mb-1 text-sm font-medium">{f.label}</dt>
                    <dd><Lines lines={f.lines} /></dd>
                  </div>
                ))}
              </dl>
            </>
          )}
        </section>
      )}

      {panel?.kind === 'compare' && lo !== null && hi !== null && (
        <section ref={panelRef} tabIndex={-1} aria-label="Comparison" className="min-w-0 space-y-3 rounded-lg border p-4 focus:outline-none">
          <div className="grid gap-3 sm:grid-cols-[1fr_1fr_auto] sm:items-end">
            {pick('from', 'From')}{pick('to', 'To')}
            <div className="flex flex-wrap gap-2">
              {lo !== hi && byNumber(lo) && restoreButton(byNumber(lo)!, `Restore version ${lo}`)}
              <Button type="button" variant="outline" className="h-11" onClick={close}>Close</Button>
            </div>
          </div>
          {/* Only the sentence that says what was found is announced; what differs is read at the reader's own pace */}
          <p role="status" className="text-sm font-medium" data-testid="compare-summary">
            {lo === hi ? 'Choose two different versions.' : compareError !== null && !compared ? '' : !compared ? 'Comparing…' : diffs.length === 0 ? 'These two versions are the same.' : `${diffs.length === 1 ? '1 field differs' : `${diffs.length} fields differ`}: ${diffs.map((d) => d.label).join(', ')}`}
          </p>
          {lo !== hi && compareError !== null && !compared && <p role="alert" className="text-sm text-destructive">{problemWords(compareError, 'These versions could not be compared.')}</p>}
          {lo !== hi && compared && diffs.length > 0 && (
            <ul className="space-y-3">
              {diffs.map((d) => (
                <li key={d.field} className="min-w-0 rounded-md border p-3">
                  <p className="mb-2 text-sm font-medium">{d.label} <span className="font-normal text-muted-foreground">· {TYPE_WORDS[d.type]}</span></p>
                  <div className="grid min-w-0 gap-3 md:grid-cols-2">
                    <div className="min-w-0"><p className="mb-1 text-xs uppercase text-muted-foreground">Version {lo} (older)</p><Lines lines={d.before} side="before" /></div>
                    <div className="min-w-0"><p className="mb-1 text-xs uppercase text-muted-foreground">Version {hi} (newer)</p><Lines lines={d.after} side="after" /></div>
                  </div>
                  {d.more && <p className="mt-2 text-sm text-muted-foreground">More differences are further down than can be shown.</p>}
                </li>
              ))}
            </ul>
          )}
        </section>
      )}

      <ol className="space-y-2" aria-label="Versions, newest first">
        {versions.map((v, index) => {
          const before = versions[index + 1]?.version_number ?? null;
          const changed = changedWords(v.changed_fields, schema, before);
          const summary = summaryWords(v.change_summary);
          const who = whoWords(v.saved_by);
          return (
            <li key={v.version_number} className="flex flex-wrap items-start justify-between gap-3 rounded-lg border p-3">
              <div className="min-w-0 space-y-1 text-sm">
                <div className="flex flex-wrap items-center gap-2 font-medium">
                  <span>Version {v.version_number}</span>
                  {v.version_number === newest && <Badge variant="secondary">Newest</Badge>}
                  <Badge variant={v.live ? 'default' : 'outline'}>{statusWords(v, newest)}</Badge>
                </div>
                <p className="break-words text-muted-foreground"><time dateTime={v.created_at}>{when(v.created_at, seconds.has(v.version_number))}</time>{who ? ` · ${who}` : ''}</p>
                {v.version_number === 1 ? <p>First version</p> : (
                  <>
                    {summary && <p className="break-words">{summary}</p>}
                    {changed && <p className="break-words">{changed}</p>}
                  </>
                )}
              </div>
              <div className="flex flex-wrap gap-2">
                <Button type="button" variant="outline" className="h-11" aria-label={`View version ${v.version_number}`} onClick={(e) => open({ kind: 'view', n: v.version_number }, e.currentTarget)}>View</Button>
                {v.version_number !== newest && (
                  <Button type="button" variant="outline" className="h-11" aria-label={`Compare version ${v.version_number} with the newest one`} onClick={(e) => open({ kind: 'compare', from: v.version_number, to: newest }, e.currentTarget)}>
                    Compare<span className="hidden sm:inline">&nbsp;with newest</span>
                  </Button>
                )}
                {restoreButton(v, 'Restore')}
              </div>
            </li>
          );
        })}
      </ol>
      {versions.length === 1 && more === null && (
        <p className="text-sm text-muted-foreground" data-testid="history-single">This is the only version. When this {what} is saved with a change, the version before stays here, to compare with and to restore.</p>
      )}
      {(more !== null || paged) && (
        <div className="flex flex-wrap items-center gap-3">
          {more !== null && (
            <Button
              type="button" variant="outline" className="h-11" aria-busy={loadingMore} disabled={loadingMore}
              onClick={() => { setLoadingMore(true); setMoreError(null); void load(more).catch((e: unknown) => alive.current && setMoreError(e)).finally(() => alive.current && setLoadingMore(false)); }}
            >
              {loadingMore && <Loader2 className="mr-2 h-4 w-4 animate-spin" aria-hidden />}{loadingMore ? 'Loading older versions…' : 'Show older versions'}
            </Button>
          )}
          <p role="status" className="text-sm text-muted-foreground" data-testid="history-count">Showing {versions.length} of {total}</p>
          {moreError !== null && <p role="alert" className="text-sm text-destructive">{problemWords(moreError, 'The older versions could not be loaded.')}</p>}
        </div>
      )}

      {restoring && base && (
        <RestoreDialog
          base={base} version={restoring} newest={newest} newestIsDraft={newestIsDraft} live={itemStatus === 'published' ? live : null} what={what} schema={named} environment={environment} locale={locale}
          seconds={seconds.has(restoring.version_number)}
          onClose={closeRestore}
          onStale={() => { closeRestore(); setPanel(null); void first(); }}
          onDone={async (result) => {
            setRestoring(null);
            await onRestored(result);
            // (The editor reads the item again, and this tab with it: only a panel that is still there reads its list)
            if (alive.current) void first();
          }}
        />
      )}
    </div>
  );
}

interface DialogProps {
  base: string;
  version: Version;
  /** The newest version the list shows: what the restore is written on top of */
  newest: number;
  newestIsDraft: boolean;
  /** The version the site shows, when the item is published */
  live: number | null;
  what: string;
  schema: Schema;
  environment: { name: string; type: string } | null;
  locale?: string | undefined;
  /** Its time is shown to the second (another version was saved in the same minute) */
  seconds: boolean;
  onClose: () => void;
  onStale: () => void;
  onDone: (result: Restored) => Promise<void>;
}

/** Restore as a draft (the default) or publish straight away, with what each does said before it is done */
function RestoreDialog({ base, version, newest, newestIsDraft, live, what, schema, environment, locale, seconds, onClose, onStale, onDone }: DialogProps) {
  const [as, setAs] = useState<RestoreAs>('draft');
  const [sure, setSure] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>(null);
  /** What a restore changes, by what it is compared with (the newest version, or the one on the site) */
  const [changes, setChanges] = useState<Record<number, Comparison | 'failed'>>({});
  const name = useId();
  const tickHint = useId();
  const n = version.version_number;
  const outside = environment !== null && environment.type !== 'DEVELOPMENT';
  // A draft goes on top of the newest version; publishing replaces what the site shows
  const against = as === 'published' && live !== null ? live : newest;

  useEffect(() => {
    if (against === n || changes[against] !== undefined) return;
    let on = true;
    historyApi.compare(base, against, n, locale).then(
      (c) => on && setChanges((had) => ({ ...had, [against]: c })),
      () => on && setChanges((had) => ({ ...had, [against]: 'failed' }))
    );
    return () => { on = false; };
    // (Asked once for each version it is compared with)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [against, base, n, locale]);

  async function go() {
    setBusy(true);
    setError(null);
    try {
      const done = await historyApi.restore(base, n, as, newest, locale);
      await onDone({ restored: n, version: done.new_version_number, as });
    } catch (e) {
      // (The button is there to try again)
      setError(e);
      setBusy(false);
    }
  }

  const stale = staleFrom(error);
  const refusal = refusalFrom(error);
  const told = against === n ? null : changes[against];
  const names = useMemo(() => (told && told !== 'failed' ? differences(told.changes, schema).map((d) => d.label) : []), [told, schema]);
  const publishing = as === 'published';
  const needsTick = publishing && outside && !sure;
  const effect = !publishing
    ? live !== null
      ? `The site stays as it is. The content of version ${n} becomes a new draft (version ${newest + 1}) that you can edit, and publish when it is ready.`
      : `The content of version ${n} becomes the newest draft (version ${newest + 1}). Nothing is published.`
    : live !== null
      ? `The site changes straight away: visitors see the content of version ${n} in place of what is on the site now (version ${live}).`
      : `This ${what} is not on the site yet. Publishing puts version ${n} there straight away.`;
  const option = (value: RestoreAs, title: string, says: string) => (
    <label className="flex min-h-11 cursor-pointer items-start gap-3 rounded-md border p-3 text-sm has-[:checked]:border-primary">
      <input type="radio" name={name} value={value} checked={as === value} disabled={busy} onChange={() => { setAs(value); setSure(false); setError(null); }} className="mt-1 h-4 w-4" />
      <span><span className="font-medium">{title}</span><span className="block text-muted-foreground">{says}</span></span>
    </label>
  );

  return (
    <Dialog open onOpenChange={(open) => !open && !busy && onClose()}>
      <DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-xl">
        <DialogHeader>
          <DialogTitle>Restore version {n}</DialogTitle>
          <DialogDescription>Saved <time dateTime={version.created_at}>{when(version.created_at, seconds)}</time>{whoWords(version.saved_by) ? ` by ${whoWords(version.saved_by)}` : ''}. Nothing is deleted: the versions since then stay in the history.</DialogDescription>
        </DialogHeader>
        <div className="space-y-4 text-sm">
          <fieldset className="space-y-2">
            <legend className="mb-2 font-medium">How to restore it</legend>
            {option('draft', 'Restore as a draft', 'The site does not change.')}
            {option('published', 'Restore and publish', 'The site changes now.')}
          </fieldset>
          <div aria-live="polite" className="space-y-2">
            <p data-testid="restore-effect">{effect}</p>
            {newestIsDraft && n !== newest && <p data-testid="restore-replaces">The draft you have now (version {newest}) is replaced in the editor. It stays in the history, and you can restore it.</p>}
            {against === n ? <p className="text-muted-foreground">Its fields are what {publishing ? 'the site shows' : 'the editor has'} now: nothing in them changes.</p> : told === undefined ? <p className="text-muted-foreground">Finding what changes…</p> : told === 'failed' ? <p className="text-muted-foreground">What changes could not be worked out. Compare the versions first if you are not sure.</p> : names.length === 0 ? <p className="text-muted-foreground">Its fields are the same as version {against}’s: nothing in them changes.</p> : (
              <p data-testid="restore-changes">Fields that change: {names.join(', ')}</p>
            )}
            <p className="text-muted-foreground">
              The SEO fields saved with version {n} come back with it. The address (slug) and who may read it do not change.{what === 'post' ? ' A post’s author, categories and tags are not part of a version, and do not change either.' : ''}
            </p>
          </div>
          {publishing && outside && (
            <label className="flex min-h-11 items-start gap-2 rounded-md border p-3">
              <Checkbox checked={sure} onCheckedChange={(on) => setSure(on === true)} className="mt-0.5" />
              <span>Publish to <strong>{environment.name}</strong> now. Visitors see the change straight away.</span>
            </label>
          )}
          {error !== null && (
            <div role="alert" className="rounded-md border border-destructive/40 bg-destructive/5 p-3 text-destructive">
              {stale ? (
                <p>{stale.savedBy ?? 'Someone'} saved a newer version while this was open. Nothing was restored. Look at the newest versions, then restore again if you still want to.</p>
              ) : (
                <>
                  <p>{problemWords(error, 'The version could not be restored.', NO_RESTORE)}</p>
                  {refusal && <ul className="mt-1 list-disc pl-5">{refusal.problems.map((p, i) => <li key={`${p.path}-${i}`}>{p.message}{/[.[]/.test(p.path) ? ` (in ${p.path})` : ''}</li>)}</ul>}
                </>
              )}
            </div>
          )}
          {needsTick && <p id={tickHint} className="text-muted-foreground" data-testid="restore-tick-hint">Tick the box above to confirm: this publishes to {environment.name}.</p>}
        </div>
        <DialogFooter>
          <Button type="button" variant="outline" className="h-11" disabled={busy} onClick={onClose}>Cancel</Button>
          {stale ? (
            <Button type="button" className="h-11" onClick={onStale}>Show the newest versions</Button>
          ) : (
            <Button type="button" className="h-11" disabled={busy || needsTick} {...(needsTick && { 'aria-describedby': tickHint })} onClick={() => void go()}>
              {busy && <Loader2 className="mr-2 h-4 w-4 animate-spin" aria-hidden />} {publishing ? 'Restore and publish' : 'Restore as a draft'}
            </Button>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
