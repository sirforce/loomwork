'use client';

import { useEffect, useMemo, useState } from 'react';
import { Copy } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { useOptionalTenant } from '@/lib/tenant-context';
import { postSync } from '@/lib/environment-sync-client';
import { SyncReportView } from '@/components/sync/report';
import { changedSummary, isAdmin, stateLabel, type ComparedThing, type Comparison, type SyncReport } from '@/lib/environment-sync-view';

export type CopyWhat =
  | { kind: 'page'; pageType: string | null; slug: string }
  | { kind: 'post'; slug: string }
  | { kind: 'item'; collection: string; id: number };

/** How the comparison names this thing in the environment it is in */
export function detailOf(what: CopyWhat): string {
  if (what.kind === 'page') return `${what.pageType && what.pageType !== '*' ? what.pageType : 'no type'} · ${what.slug}`;
  if (what.kind === 'post') return what.slug;
  return `${what.collection} · #${what.id}`;
}
export const findThing = (comparison: Comparison, what: CopyWhat): ComparedThing | undefined =>
  comparison.things.find((t) => t.kind === what.kind && t.state !== 'only_target' && t.detail === detailOf(what));

const field = 'h-11 w-full rounded-md border border-input bg-background px-3 text-sm';

/**
 * "Copy to…" in an editor (spec 078): this one page, post or item, with what it refers to, into another
 * environment of the tenant. An Editor's copy always arrives as a draft; an Admin may choose.
 * Save first: what is copied is what is saved, not what is typed.
 */
export function CopyToEnvironment({ what, title, disabled }: { what: CopyWhat; title: string; disabled?: boolean }) {
  const tenant = useOptionalTenant();
  const currentEnvironment = tenant?.currentEnvironment ?? null;
  const others = useMemo(() => (tenant?.environments ?? []).filter((e) => e.id !== tenant?.currentEnvironment?.id), [tenant?.environments, tenant?.currentEnvironment]);
  const [open, setOpen] = useState(false);
  const [targetChoice, setTargetChoice] = useState<string | null>(null);
  const target = targetChoice ?? others[0]?.id ?? '';
  // What was found in the target, kept with what it was asked for: an answer for another target is not shown
  const [look, setLook] = useState<{ key: string; comparison?: Comparison; preview?: SyncReport; problem?: string } | null>(null);
  const [done, setDone] = useState<SyncReport | null>(null);
  const [arrive, setArrive] = useState<'draft' | 'keep'>('draft');
  const [typed, setTyped] = useState('');
  const [copying, setCopying] = useState(false);
  const [failed, setFailed] = useState<string | null>(null);

  const source = currentEnvironment?.id;
  const detail = detailOf(what);
  // The preview is of what will run: asked again when an Admin changes how it arrives
  const place = open && source && target ? `${source}>${target}>${what.kind}>${detail}>` : '';
  const lookKey = place ? `${place}${arrive}` : '';
  const current = look && look.key === lookKey ? look : null;
  // While the preview is worked out again for another way of arriving, the comparison of this place stays
  const comparison = current?.comparison ?? (place && look?.key.startsWith(place) ? (look.comparison ?? null) : null);
  const preview = done ? null : (current?.preview ?? null);
  const problem = failed ?? current?.problem ?? null;
  const busy = copying || (lookKey !== '' && !current);
  const thing = comparison ? findThing(comparison, what) : undefined;
  const titles = useMemo(() => new Map((comparison?.things ?? []).map((t) => [t.key, t.title])), [comparison]);
  const names = comparison?.environments;
  const admin = isAdmin(comparison?.roles.source) && isAdmin(comparison?.roles.target);
  const typeName = names?.target.type === 'PRODUCTION';

  // Look at the target as soon as it is chosen: is this there, and what would come along?
  useEffect(() => {
    if (!lookKey || !source) return;
    let alive = true;
    void (async () => {
      const compared = await postSync<Comparison>({ action: 'compare', source, target });
      if (!alive) return;
      if (!compared.ok) {
        setLook({ key: lookKey, problem: compared.problem.error });
        return;
      }
      const found = compared.data.things.find((t) => t.kind === what.kind && t.state !== 'only_target' && t.detail === detail);
      if (!found || found.state === 'same' || found.state === 'pending') {
        setLook({ key: lookKey, comparison: compared.data });
        return;
      }
      const resolutions = found.state === 'conflict' || found.state === 'target_changed' ? { [found.key]: 'source' } : undefined;
      const dry = await postSync<SyncReport>({ action: 'preview', source, target, items: [found.key], arrive, ...(resolutions && { resolutions }) });
      if (!alive) return;
      setLook({ key: lookKey, comparison: compared.data, ...(dry.ok ? { preview: dry.data } : { problem: dry.problem.error }) });
    })();
    return () => {
      alive = false;
    };
  }, [lookKey, source, target, what.kind, detail, arrive]);

  const start = (next: { open?: boolean; target?: string }) => {
    if (next.open !== undefined) setOpen(next.open);
    if (next.target !== undefined) setTargetChoice(next.target);
    setLook(null);
    setDone(null);
    setTyped('');
    setFailed(null);
  };

  const copy = async () => {
    if (!thing || !source) return;
    setCopying(true);
    setFailed(null);
    const overwrite = thing.state === 'conflict' || thing.state === 'target_changed';
    const answer = await postSync<SyncReport>({ action: 'run', source, target, items: [thing.key], arrive: admin ? arrive : 'draft', typed_name: typed, ...(overwrite && { resolutions: { [thing.key]: 'source' } }) });
    setCopying(false);
    if (!answer.ok) setFailed(answer.problem.error);
    else setDone(answer.data);
  };

  if (others.length === 0) return null;
  const overwrites = thing && (thing.state === 'conflict' || thing.state === 'target_changed');

  return (
    <>
      <Button type="button" variant="outline" className="min-h-11" disabled={disabled} onClick={() => start({ open: true })}>
        <Copy className="mr-2 h-4 w-4" aria-hidden />
        Copy to…
      </Button>
      <Dialog open={open} onOpenChange={(next) => start({ open: next })}>
        <DialogContent className="max-h-[90dvh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>Copy “{title}” to another environment</DialogTitle>
            <DialogDescription>What is saved here is copied, with the files it shows and anything it refers to that the other environment does not have. Unsaved typing is not.</DialogDescription>
          </DialogHeader>
          <div className="space-y-4 text-sm">
            <div className="space-y-2">
              <Label htmlFor="copy-target">To</Label>
              <select id="copy-target" className={field} value={target} onChange={(e) => start({ target: e.target.value })}>
                {others.map((e) => <option key={e.id} value={e.id}>{e.name}</option>)}
              </select>
            </div>
            {busy && !comparison && <p className="text-muted-foreground">Looking at {others.find((e) => e.id === target)?.name}…</p>}
            {problem && <p role="alert" className="rounded-md border border-destructive/40 bg-destructive/10 p-3">{problem}</p>}
            {comparison && names && !thing && !problem && <p>This has not been saved yet, so there is nothing to copy. Save it and try again.</p>}
            {thing && names && !done && (
              <>
                <p>
                  <strong>{stateLabel(thing.state, names.source.name, names.target.name)}.</strong>{' '}
                  {thing.changed.length > 0 && `Differs in ${changedSummary(thing.changed)}.`}
                  {(thing.state === 'same' || thing.state === 'pending') && ' There is nothing to copy.'}
                </p>
                {overwrites && <p className="rounded-md border border-amber-500/40 bg-amber-500/10 p-3">It was changed in {names.target.name} since the last copy. Copying puts this environment&apos;s text over those changes{admin && arrive === 'keep' ? '.' : ', as a draft: what is live there stays until someone publishes.'}</p>}
                {admin ? (
                  <fieldset className="space-y-1">
                    <legend className="sr-only">How it arrives</legend>
                    <label className="flex min-h-11 items-center gap-2"><input type="radio" name="copy-arrive" className="h-4 w-4" checked={arrive === 'draft'} onChange={() => setArrive('draft')} /> As a draft to review</label>
                    <label className="flex min-h-11 items-center gap-2"><input type="radio" name="copy-arrive" className="h-4 w-4" checked={arrive === 'keep'} onChange={() => setArrive('keep')} /> As it is here, published if it is published here</label>
                  </fieldset>
                ) : (
                  <p className="text-muted-foreground">It arrives as a draft. An Admin or Editor there publishes it.</p>
                )}
                {preview && <SyncReportView report={preview} target={names.target.name} titles={titles} />}
                {typeName && thing.state !== 'same' && thing.state !== 'pending' && (
                  <div className="space-y-2">
                    <Label htmlFor="copy-typed">Type <strong>{names.target.name}</strong> to go on</Label>
                    <Input id="copy-typed" className="min-h-11" autoComplete="off" value={typed} onChange={(e) => setTyped(e.target.value)} />
                  </div>
                )}
              </>
            )}
            {done && names && <SyncReportView report={done} target={names.target.name} titles={titles} />}
          </div>
          <DialogFooter>
            <Button variant="outline" className="min-h-11" onClick={() => start({ open: false })}>{done ? 'Done' : 'Cancel'}</Button>
            {!done && (
              <Button className="min-h-11" disabled={busy || !thing || thing.state === 'same' || thing.state === 'pending' || (typeName && typed !== names?.target.name)} onClick={copy}>
                {copying ? 'Copying…' : 'Copy'}
              </Button>
            )}
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}
