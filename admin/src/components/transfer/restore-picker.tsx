'use client';

/**
 * Granular restore (spec 064 §7.5): browse a backup and restore single items from it.
 *
 * Made for large backups of complex environments: one kind at a time with its counts, search and a filter on how
 * each item compares with the environment now, a page of rows per request, and "select all that match" without
 * loading them. The selection is kept across kinds, searches and pages. Restoring picked items never deletes
 * anything: a missing item is created, a different one gets a new version.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ChevronLeft, ChevronRight, Loader2, Search } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { ImportReportView } from '@/components/transfer/import-report';
import type { ContentsQuery, ContentsResult, ImportReport, ItemState, PickableKind } from '@/lib/transfer-client';

const KIND_LABELS: Record<PickableKind, string> = { pages: 'Pages', posts: 'Blog posts', collection_items: 'Collection items', media: 'Media', forms: 'Forms' };
const STATE_LABELS: Record<ItemState, string> = { missing: 'Not here now', different: 'Different now', same: 'Same as now' };
const STATE_STYLES: Record<ItemState, string> = {
  missing: 'bg-amber-100 text-amber-900 dark:bg-amber-900/40 dark:text-amber-200',
  different: 'bg-blue-100 text-blue-900 dark:bg-blue-900/40 dark:text-blue-200',
  same: 'bg-muted text-muted-foreground',
};
const PAGE_SIZE = 50;
export const MAX_PICK = 5000;

export interface RestorePickerProps {
  open: boolean;
  onClose: () => void;
  /** "the backup of 18 December", for the heading */
  what: string;
  envName: string;
  load: (query: ContentsQuery) => Promise<ContentsResult>;
  restore: (items: string[], dryRun: boolean) => Promise<ImportReport>;
  /** Called after items were restored, so lists behind the dialog can refresh */
  onRestored?: () => void;
}

export function RestorePicker({ open, onClose, what, envName, load, restore, onRestored }: RestorePickerProps) {
  const [kind, setKind] = useState<PickableKind>('pages');
  const [state, setState] = useState<ItemState | ''>('');
  const [search, setSearch] = useState('');
  const [q, setQ] = useState('');
  const [offset, setOffset] = useState(0);
  const [data, setData] = useState<ContentsResult | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const [preview, setPreview] = useState<ImportReport | null>(null);
  const [done, setDone] = useState<ImportReport | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const latest = useRef(0);

  // Start clean every time the dialog opens: a selection never carries over to another backup
  useEffect(() => {
    if (!open) return;
    setKind('pages'); setState(''); setSearch(''); setQ(''); setOffset(0); setData(null); setPicked(new Set()); setPreview(null); setDone(null); setError(null);
  }, [open]);

  // Search as you type, a moment after the last key
  useEffect(() => {
    // Only a changed search goes back to the first page: the timer must not undo paging
    if (search === q) return;
    const t = setTimeout(() => { setQ(search); setOffset(0); }, 250);
    return () => clearTimeout(t);
  }, [search, q]);

  const query = useMemo<ContentsQuery>(() => ({ kind, ...(q && { q }), ...(state && { state }), offset, limit: PAGE_SIZE }), [kind, q, state, offset]);

  const refresh = useCallback(async () => {
    const mine = ++latest.current;
    setLoading(true);
    try {
      const next = await load(query);
      // An older answer arriving late must not replace a newer one
      if (mine !== latest.current) return;
      setData(next);
      setError(null);
    } catch (e) {
      if (mine === latest.current) setError(e instanceof Error ? e.message : 'Could not read the backup');
    } finally {
      if (mine === latest.current) setLoading(false);
    }
  }, [load, query]);

  useEffect(() => {
    if (open) refresh();
  }, [open, refresh]);

  const changeSelection = (next: Set<string>) => {
    setPicked(next);
    // What was previewed is no longer what would be restored
    setPreview(null);
    setDone(null);
  };
  const toggle = (selector: string, on: boolean) => {
    const next = new Set(picked);
    if (on) next.add(selector); else next.delete(selector);
    changeSelection(next);
  };

  const rows = data?.items ?? [];
  const pageSelectors = rows.map((r) => r.selector);
  const allOnPage = pageSelectors.length > 0 && pageSelectors.every((s) => picked.has(s));
  const total = data?.total ?? 0;
  const tooMany = picked.size > MAX_PICK;

  async function selectAllMatching() {
    setBusy('all');
    try {
      const { selectors = [] } = await load({ kind, ...(q && { q }), ...(state && { state }), selectorsOnly: true });
      changeSelection(new Set([...picked, ...selectors]));
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not select the items');
    } finally {
      setBusy(null);
    }
  }

  async function run(dryRun: boolean) {
    setBusy(dryRun ? 'preview' : 'restore');
    setError(null);
    try {
      const report = await restore([...picked], dryRun);
      if (dryRun) setPreview(report);
      else {
        setDone(report);
        setPreview(null);
        setPicked(new Set());
        onRestored?.();
        await refresh();
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : 'The restore failed');
    } finally {
      setBusy(null);
    }
  }

  return (
    <Dialog open={open} onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="flex h-[90vh] max-h-[900px] w-[96vw] max-w-5xl flex-col gap-3 p-4 sm:p-6" data-testid="restore-picker">
        <DialogHeader>
          <DialogTitle>Restore items from {what}</DialogTitle>
          <DialogDescription>
            Pick what to bring back into {envName}. Nothing is deleted: an item that is not here is created, one that differs gets a new
            version, and whatever it needs (its type, author, media) comes with it.
          </DialogDescription>
        </DialogHeader>

        <div className="flex min-h-0 flex-1 flex-col gap-3 md:flex-row">
          {/* Kinds: a column beside the list on wide screens, a row above it on narrow ones */}
          <nav aria-label="Kinds of content" className="flex shrink-0 gap-1 overflow-x-auto md:w-52 md:flex-col md:overflow-visible">
            {(Object.keys(KIND_LABELS) as PickableKind[]).map((k) => {
              const c = data?.kinds.find((x) => x.kind === k);
              const changed = (c?.missing ?? 0) + (c?.different ?? 0);
              return (
                <button
                  key={k}
                  type="button"
                  aria-current={k === kind}
                  onClick={() => { setKind(k); setOffset(0); }}
                  className={`flex min-h-[44px] shrink-0 items-center justify-between gap-3 rounded-md px-3 text-left text-sm ${k === kind ? 'bg-primary text-primary-foreground' : 'hover:bg-muted'}`}
                >
                  <span>{KIND_LABELS[k]}</span>
                  <span className="text-xs tabular-nums opacity-80" title={c ? `${c.total} in the backup, ${changed} not the same as now` : undefined}>
                    {c ? (changed ? `${changed} / ${c.total}` : c.total) : ''}
                  </span>
                </button>
              );
            })}
            <p className="hidden px-3 pt-2 text-xs text-muted-foreground md:block">Counts: not the same as now / in the backup.</p>
          </nav>

          <div className="flex min-h-0 min-w-0 flex-1 flex-col gap-2">
            <div className="flex flex-wrap items-center gap-2">
              <div className="relative min-w-[200px] flex-1">
                <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
                <Input type="search" aria-label={`Search ${KIND_LABELS[kind].toLowerCase()}`} placeholder="Search by title or address" value={search} onChange={(e) => setSearch(e.target.value)} className="h-11 pl-9" />
              </div>
              <div role="group" aria-label="Compared with now" className="flex flex-wrap gap-1">
                {(['', 'missing', 'different', 'same'] as const).map((s) => (
                  <Button key={s || 'all'} type="button" size="sm" variant={state === s ? 'default' : 'outline'} aria-pressed={state === s} className="h-11" onClick={() => { setState(s); setOffset(0); }}>
                    {s ? STATE_LABELS[s] : 'All'}
                  </Button>
                ))}
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 text-sm">
              <label className="flex min-h-[44px] items-center gap-2">
                <Checkbox
                  checked={allOnPage}
                  disabled={rows.length === 0}
                  onCheckedChange={(v) => {
                    const next = new Set(picked);
                    for (const s of pageSelectors) if (v === true) next.add(s); else next.delete(s);
                    changeSelection(next);
                  }}
                />
                Select the {rows.length} on this page
              </label>
              {total > rows.length && (
                <Button type="button" variant="link" size="sm" className="h-11 px-1" disabled={busy !== null} onClick={selectAllMatching}>
                  {busy === 'all' && <Loader2 className="mr-1 h-4 w-4 animate-spin" />}
                  Select all {total} that match
                </Button>
              )}
            </div>

            <div className="min-h-0 flex-1 overflow-y-auto rounded-md border" aria-busy={loading}>
              {error && !preview && <p role="alert" className="p-3 text-sm text-destructive">{error}</p>}
              {!data && loading && <p className="p-3 text-sm text-muted-foreground">Reading the backup…</p>}
              {data && rows.length === 0 && <p className="p-3 text-sm text-muted-foreground">Nothing matches.</p>}
              <ul className="divide-y">
                {rows.map((r) => (
                  <li key={r.selector}>
                    <label className="flex min-h-[52px] cursor-pointer items-center gap-3 px-3 py-2 hover:bg-muted/50">
                      <Checkbox checked={picked.has(r.selector)} onCheckedChange={(v) => toggle(r.selector, v === true)} aria-label={`Restore ${r.title}`} />
                      <span className="min-w-0 flex-1">
                        <span className="block truncate font-medium">{r.title}</span>
                        <span className="block truncate text-xs text-muted-foreground">{r.detail}{r.status ? ` · ${r.status}` : ''}</span>
                      </span>
                      <span className={`shrink-0 rounded px-2 py-0.5 text-xs font-medium ${STATE_STYLES[r.state]}`}>{STATE_LABELS[r.state]}</span>
                    </label>
                  </li>
                ))}
              </ul>
            </div>

            <div className="flex items-center justify-between gap-2 text-sm text-muted-foreground">
              <span aria-live="polite">{total === 0 ? 'No items' : `${offset + 1} to ${Math.min(offset + rows.length, total)} of ${total}`}</span>
              <span className="flex gap-1">
                <Button type="button" variant="outline" size="sm" className="h-11" disabled={offset === 0 || loading} onClick={() => setOffset(Math.max(0, offset - PAGE_SIZE))}>
                  <ChevronLeft className="h-4 w-4" /> Previous
                </Button>
                <Button type="button" variant="outline" size="sm" className="h-11" disabled={offset + PAGE_SIZE >= total || loading} onClick={() => setOffset(offset + PAGE_SIZE)}>
                  Next <ChevronRight className="h-4 w-4" />
                </Button>
              </span>
            </div>
          </div>
        </div>

        {(preview || done) && (
          <div className="max-h-[30vh] overflow-y-auto rounded-md border p-3" data-testid="picker-report">
            {error && <p role="alert" className="mb-2 text-sm text-destructive">{error}</p>}
            <ImportReportView report={(preview ?? done)!} />
          </div>
        )}

        <div className="flex flex-wrap items-center justify-between gap-2 border-t pt-3">
          <p className="text-sm" aria-live="polite" data-testid="picked-count">
            <strong>{picked.size}</strong> {picked.size === 1 ? 'item' : 'items'} selected
            {picked.size > 0 && (
              <Button type="button" variant="link" size="sm" className="h-11 px-2" onClick={() => changeSelection(new Set())}>
                Clear
              </Button>
            )}
            {tooMany && <span className="ml-2 text-destructive">At most {MAX_PICK} at a time.</span>}
          </p>
          <div className="flex gap-2">
            <Button type="button" variant="outline" className="h-11" onClick={onClose}>
              {done ? 'Close' : 'Cancel'}
            </Button>
            <Button type="button" variant="outline" className="h-11" disabled={picked.size === 0 || tooMany || busy !== null} onClick={() => run(true)}>
              {busy === 'preview' && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
              Preview
            </Button>
            <Button type="button" className="h-11" disabled={!preview || picked.size === 0 || tooMany || busy !== null} onClick={() => run(false)}>
              {busy === 'restore' && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
              Restore {picked.size || ''} {picked.size === 1 ? 'item' : 'items'}
            </Button>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}
