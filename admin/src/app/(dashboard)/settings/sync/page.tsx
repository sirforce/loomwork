'use client';

import { useCallback, useMemo, useState } from 'react';
import { AlertCircle, ArrowRight, GitCompareArrows } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { useTenant } from '@/lib/tenant-context';
import { postSync, type SyncProblem } from '@/lib/environment-sync-client';
import { SyncReportView } from '@/components/sync/report';
import {
  KIND_ORDER, REMOVABLE, bringable, changedSummary, defaultArrive, defaultSelection, groups, isAdmin, mustTypeName, needsChoice, removable, requestOf, stateLabel, stateTone,
  type ComparedThing, type Comparison, type Selection, type SyncReport,
} from '@/lib/environment-sync-view';

const field = 'h-11 w-full rounded-md border border-input bg-background px-3 text-sm';
const emptySelection = (arrive: 'draft' | 'keep'): Selection => ({ bring: new Set(), remove: new Set(), resolutions: {}, arrive, replace: new Set(), pastSchedules: new Set() });

/** Settings → Copy and sync (spec 078): compare two environments, choose, preview, run. */
export default function SyncPage() {
  const { environments, currentEnvironment } = useTenant();
  // From the environment you are in, to the next one, until someone chooses otherwise
  const [sourceChoice, setSource] = useState<string | null>(null);
  const [targetChoice, setTarget] = useState<string | null>(null);
  const source = sourceChoice ?? currentEnvironment?.id ?? '';
  const nextAfter = environments[environments.findIndex((e) => e.id === source) + 1] ?? environments.find((e) => e.id !== source);
  const target = targetChoice ?? nextAfter?.id ?? '';
  const [comparison, setComparison] = useState<Comparison | null>(null);
  const [selection, setSelection] = useState<Selection>(emptySelection('draft'));
  const [show, setShow] = useState<'differences' | 'all'>('differences');
  const [busy, setBusy] = useState<'compare' | 'preview' | 'run' | null>(null);
  const [problem, setProblem] = useState<SyncProblem | null>(null);
  const [preview, setPreview] = useState<SyncReport | null>(null);
  const [done, setDone] = useState<SyncReport | null>(null);
  const [confirming, setConfirming] = useState(false);
  const [typed, setTyped] = useState('');


  const names = comparison?.environments;
  const admin = isAdmin(comparison?.roles.source) && isAdmin(comparison?.roles.target);
  const titles = useMemo(() => new Map((comparison?.things ?? []).map((t) => [t.key, t.title])), [comparison]);
  const grouped = useMemo(() => groups(comparison?.things ?? [], show), [comparison, show]);
  const differences = comparison ? comparison.things.filter((t) => t.state !== 'same').length : 0;

  const reset = () => {
    setPreview(null);
    setDone(null);
    setProblem(null);
  };
  const change = (next: Partial<Selection>) => {
    setSelection((s) => ({ ...s, ...next }));
    setPreview(null);
  };

  const compare = useCallback(async () => {
    reset();
    setBusy('compare');
    const answer = await postSync<Comparison>({ action: 'compare', source, target });
    setBusy(null);
    if (!answer.ok) {
      setComparison(null);
      setProblem(answer.problem);
      return;
    }
    setComparison(answer.data);
    setSelection({ ...emptySelection(defaultArrive(answer.data.environments.target)), bring: isAdmin(answer.data.roles.source) && isAdmin(answer.data.roles.target) ? defaultSelection(answer.data.things) : new Set() });
  }, [source, target]);

  const send = async (action: 'preview' | 'run') => {
    if (!comparison) return;
    setProblem(null);
    setBusy(action);
    const answer = await postSync<SyncReport>(requestOf(comparison, selection, action, action === 'run' ? typed : undefined));
    setBusy(null);
    if (!answer.ok) {
      // The problem is shown on the page, so the dialog gets out of its way
      setConfirming(false);
      setTyped('');
      setProblem(answer.problem);
      return;
    }
    if (action === 'preview') setPreview(answer.data);
    else {
      setConfirming(false);
      setTyped('');
      setPreview(null);
      setDone(answer.data);
      // What is here now is no longer what was compared
      const again = await postSync<Comparison>({ action: 'compare', source, target });
      if (again.ok) {
        setComparison(again.data);
        setSelection(emptySelection(selection.arrive));
      }
    }
  };

  const toggle = (set: Set<string>, key: string, on: boolean) => {
    const next = new Set(set);
    if (on) next.add(key);
    else next.delete(key);
    return next;
  };
  const tickGroup = (things: ComparedThing[], on: boolean) => {
    const bring = new Set(selection.bring);
    for (const t of things.filter((x) => bringable(x) && !needsChoice(x))) {
      if (on) bring.add(t.key);
      else bring.delete(t.key);
    }
    change({ bring });
  };

  const chosen = comparison ? requestOf(comparison, selection, 'preview') : null;
  const nothingChosen = !chosen || (chosen.items.length === 0 && !chosen.remove && !chosen.replace);
  const mirroring = selection.replace.size > 0;
  const replaceable = comparison ? KIND_ORDER.filter((k) => REMOVABLE.has(k) && comparison.things.some((t) => t.kind === k)) : [];
  const allReplaced = replaceable.length > 0 && replaceable.every((k) => selection.replace.has(k));
  const typeName = comparison ? mustTypeName(comparison, selection) : false;

  if (environments.length < 2) {
    return (
      <div className="space-y-6">
        <h1 className="text-2xl font-semibold tracking-tight">Copy and sync</h1>
        <p className="text-muted-foreground">This tenant has one environment. Add another under Settings → Environments to copy content between them.</p>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">Copy and sync</h1>
        <p className="text-muted-foreground">Compare two environments, choose what to bring across, look at what would happen, then run it.</p>
      </div>

      <Card>
        <CardHeader>
          <CardTitle className="text-base">Environments</CardTitle>
          <CardDescription>Orders, form submissions, analytics, API keys, members and the site address never move. Stock stays as it is in the target.</CardDescription>
        </CardHeader>
        <CardContent className="grid gap-4 sm:grid-cols-[1fr_auto_1fr_auto] sm:items-end">
          <div className="space-y-2">
            <Label htmlFor="sync-source">From</Label>
            <select id="sync-source" className={field} value={source} onChange={(e) => { setSource(e.target.value); setComparison(null); reset(); }}>
              {environments.map((e) => <option key={e.id} value={e.id}>{e.name}</option>)}
            </select>
          </div>
          <ArrowRight className="mb-3 hidden h-5 w-5 text-muted-foreground sm:block" aria-hidden />
          <div className="space-y-2">
            <Label htmlFor="sync-target">To</Label>
            <select id="sync-target" className={field} value={target} onChange={(e) => { setTarget(e.target.value); setComparison(null); reset(); }}>
              {environments.map((e) => <option key={e.id} value={e.id}>{e.name}</option>)}
            </select>
          </div>
          <Button className="min-h-11" onClick={compare} disabled={busy !== null || !source || !target || source === target}>
            <GitCompareArrows className="mr-2 h-4 w-4" aria-hidden />
            {busy === 'compare' ? 'Comparing…' : 'Compare'}
          </Button>
          {source === target && source !== '' && <p className="text-sm text-destructive sm:col-span-4">Choose two different environments.</p>}
        </CardContent>
      </Card>

      {problem && (
        <div role="alert" className="flex gap-3 rounded-md border border-destructive/40 bg-destructive/10 p-4 text-sm">
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-destructive" aria-hidden />
          <div className="space-y-1">
            <p>{problem.error}</p>
            {problem.details?.conflicts && (
              <ul className="list-disc pl-5">
                {problem.details.conflicts.map((c) => <li key={c.key}>{c.title}{c.changed.length ? `: ${changedSummary(c.changed)}` : ''}</li>)}
              </ul>
            )}
          </div>
        </div>
      )}

      {done && names && (
        <Card>
          <CardHeader><CardTitle className="text-base">Done</CardTitle></CardHeader>
          <CardContent><SyncReportView report={done} target={names.target.name} titles={titles} /></CardContent>
        </Card>
      )}

      {comparison && names && (
        <>
          <Card>
            <CardHeader>
              <CardTitle className="text-base">{names.source.name} compared with {names.target.name}</CardTitle>
              <CardDescription>
                {differences === 0 ? 'Everything is the same.' : `${differences} ${differences === 1 ? 'thing differs' : 'things differ'}.`}{' '}
                {comparison.last_synced_at ? `Last synced ${new Date(comparison.last_synced_at).toLocaleString('en-US', { dateStyle: 'medium', timeStyle: 'short' })}.` : 'These two have not been synced before, so things are matched by name where they can be.'}
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-6">
              {!admin && (
                <p className="rounded-md border bg-muted/50 p-3 text-sm">
                  You can look at the comparison. Syncing needs an Admin of both environments. To copy one page, post or item as a draft, use <strong>Copy to…</strong> in its editor.
                </p>
              )}
              <label className="flex min-h-11 items-center gap-2 text-sm">
                <input type="checkbox" className="h-4 w-4" checked={show === 'all'} onChange={(e) => setShow(e.target.checked ? 'all' : 'differences')} />
                Also show what is the same
              </label>

              {grouped.map((group) => {
                const tickable = group.things.filter((t) => bringable(t) && !needsChoice(t));
                const allOn = tickable.length > 0 && tickable.every((t) => selection.bring.has(t.key));
                const mirrored = selection.replace.has(group.kind);
                return (
                  <section key={group.kind} aria-label={group.label} className="space-y-2">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <h3 className="font-medium">{group.label} <span className="text-muted-foreground">({group.things.length})</span></h3>
                      <div className="flex flex-wrap items-center gap-2">
                        {admin && REMOVABLE.has(group.kind) && (
                          <label className="flex min-h-11 items-center gap-2 text-sm">
                            <input type="checkbox" className="h-4 w-4" aria-label={`Replace ${group.label.toLowerCase()} in ${names.target.name}`} checked={mirrored} onChange={(e) => change({ replace: toggle(selection.replace, group.kind, e.target.checked) as Set<typeof group.kind> })} />
                            Replace
                          </label>
                        )}
                        {admin && tickable.length > 1 && !mirrored && (
                          <Button variant="ghost" size="sm" className="min-h-11" onClick={() => tickGroup(group.things, !allOn)}>{allOn ? 'Untick all' : 'Tick all'}</Button>
                        )}
                      </div>
                    </div>
                    {mirrored && <p className="text-sm text-muted-foreground">{group.label} in {names.target.name} will be a mirror of {names.source.name}: everything is brought, and what is only in {names.target.name} is removed.</p>}
                    <ul className="divide-y rounded-md border">
                      {group.things.map((t) => (
                        <li key={t.key} className="flex flex-col gap-2 p-3 sm:flex-row sm:items-center sm:justify-between">
                          <div className="min-w-0">
                            <p className="truncate font-medium">{t.title}</p>
                            <p className="truncate text-sm text-muted-foreground">
                              {t.detail}
                              {t.changed.length > 0 && ` · differs in ${changedSummary(t.changed)}`}
                              {t.paired_by && ` · matched by ${t.paired_by === 'name' ? 'name' : 'identical content'}`}
                            </p>
                          </div>
                          <div className="flex shrink-0 flex-wrap items-center gap-3">
                            <Badge variant={stateTone(t.state)}>{stateLabel(t.state, names.source.name, names.target.name)}</Badge>
                            {admin && bringable(t) && !needsChoice(t) && (
                              <label className="flex min-h-11 items-center gap-2 text-sm">
                                <input type="checkbox" className="h-4 w-4" aria-label={`Bring ${t.title}`} checked={mirrored || selection.bring.has(t.key)} disabled={mirrored} onChange={(e) => change({ bring: toggle(selection.bring, t.key, e.target.checked) })} />
                                Bring
                              </label>
                            )}
                            {admin && needsChoice(t) && (
                              <select
                                aria-label={`What to do with ${t.title}`}
                                className="h-11 rounded-md border border-input bg-background px-2 text-sm"
                                value={selection.resolutions[t.key] ?? 'target'}
                                onChange={(e) => change({ resolutions: { ...selection.resolutions, [t.key]: e.target.value as 'source' | 'target' }, bring: toggle(selection.bring, t.key, e.target.value === 'source') })}
                              >
                                <option value="target">Keep {names.target.name}&apos;s</option>
                                <option value="source">Use {names.source.name}&apos;s</option>
                              </select>
                            )}
                            {admin && removable(t) && (
                              <label className="flex min-h-11 items-center gap-2 text-sm">
                                <input type="checkbox" className="h-4 w-4" aria-label={`Remove ${t.title} from ${names.target.name}`} checked={mirrored || selection.remove.has(t.key)} disabled={mirrored} onChange={(e) => change({ remove: toggle(selection.remove, t.key, e.target.checked) })} />
                                Remove
                              </label>
                            )}
                          </div>
                        </li>
                      ))}
                    </ul>
                  </section>
                );
              })}
            </CardContent>
          </Card>

          {admin && (
            <Card>
              <CardHeader><CardTitle className="text-base">How it arrives in {names.target.name}</CardTitle></CardHeader>
              <CardContent className="space-y-4">
                <fieldset className="space-y-2">
                  <legend className="sr-only">How content arrives</legend>
                  <label className="flex min-h-11 items-start gap-3 text-sm">
                    <input type="radio" name="arrive" className="mt-1 h-4 w-4" checked={selection.arrive === 'draft'} onChange={() => change({ arrive: 'draft' })} />
                    <span><strong>As drafts to review.</strong> What is live in {names.target.name} stays live until someone publishes.</span>
                  </label>
                  <label className="flex min-h-11 items-start gap-3 text-sm">
                    <input type="radio" name="arrive" className="mt-1 h-4 w-4" checked={selection.arrive === 'keep'} onChange={() => change({ arrive: 'keep' })} />
                    <span><strong>As it is in {names.source.name}.</strong> What is published there is published here at once, with its drafts and schedules.</span>
                  </label>
                </fieldset>
                <label className="flex min-h-11 items-start gap-3 rounded-md border border-destructive/30 p-3 text-sm">
                  <input type="checkbox" className="mt-1 h-4 w-4" checked={allReplaced} onChange={(e) => change({ replace: new Set(e.target.checked ? replaceable : []) })} />
                  <span><strong>Replace all.</strong> Make {names.target.name} a mirror of {names.source.name} for every kind: everything is brought, and pages, posts, items, media, redirects and banners that are only in {names.target.name} are removed. Or tick <strong>Replace</strong> beside one kind. Forms, types and collections are never removed.</span>
                </label>
                <div className="flex flex-wrap gap-3">
                  <Button variant="outline" className="min-h-11" disabled={busy !== null || nothingChosen} onClick={() => send('preview')}>{busy === 'preview' ? 'Working it out…' : 'Preview'}</Button>
                  <Button className="min-h-11" disabled={busy !== null || nothingChosen || !preview} onClick={() => setConfirming(true)}>Run…</Button>
                </div>
                {nothingChosen && <p className="text-sm text-muted-foreground">Tick something to bring or remove, or replace a kind.</p>}
                {!nothingChosen && !preview && <p className="text-sm text-muted-foreground">Preview first: it changes nothing and shows exactly what a run would do.</p>}
              </CardContent>
            </Card>
          )}

          {preview && (
            <Card>
              <CardHeader><CardTitle className="text-base">Preview</CardTitle><CardDescription>Nothing has changed yet.</CardDescription></CardHeader>
              <CardContent>
                <SyncReportView
                  report={preview} target={names.target.name} titles={titles} pastSchedules={selection.pastSchedules}
                  onPastSchedule={(key, bring) => setSelection((s) => ({ ...s, pastSchedules: toggle(s.pastSchedules, key, bring) }))}
                />
              </CardContent>
            </Card>
          )}

          <Dialog open={confirming} onOpenChange={(open) => { setConfirming(open); if (!open) setTyped(''); }}>
            <DialogContent>
              <DialogHeader>
                <DialogTitle>Sync {names.source.name} to {names.target.name}?</DialogTitle>
                <DialogDescription>
                  {preview ? `${preview.created.length} added, ${preview.updated.length} updated, ${preview.removed.length} removed${mirroring ? ` (${[...selection.replace].join(', ')} replaced)` : ''}.` : ''}{' '}
                  A backup of {names.target.name} is made first.
                </DialogDescription>
              </DialogHeader>
              {typeName && (
                <div className="space-y-2">
                  <Label htmlFor="sync-typed">Type <strong>{names.target.name}</strong> to go on</Label>
                  <Input id="sync-typed" value={typed} onChange={(e) => setTyped(e.target.value)} autoComplete="off" className="min-h-11" />
                </div>
              )}
              <DialogFooter>
                <Button variant="outline" className="min-h-11" onClick={() => setConfirming(false)}>Cancel</Button>
                <Button className="min-h-11" variant={mirroring || selection.remove.size > 0 ? 'destructive' : 'default'} disabled={busy !== null || (typeName && typed !== names.target.name)} onClick={() => send('run')}>
                  {busy === 'run' ? 'Syncing…' : 'Sync now'}
                </Button>
              </DialogFooter>
            </DialogContent>
          </Dialog>
        </>
      )}
    </div>
  );
}
