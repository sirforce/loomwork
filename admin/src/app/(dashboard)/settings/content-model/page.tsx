'use client';

import { useState } from 'react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { Plus } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { DirectChange, Problem, Setting, outsideDevelopment, useFocusBack, type Environment } from '@/components/content-model/controls';
import { useModel } from '@/hooks/use-model';
import { KINDS, kindOf, modelApi, type ModelKind } from '@/lib/content-model/client';
import { slugFrom } from '@/lib/content-model/draft';
import { counted } from '@/lib/content-model/words';
import { cn } from '@/lib/utils';

function NewDialog({ kind, taken, environment, onClose }: { kind: ModelKind; taken: string[]; environment: Environment; onClose: () => void }) {
  const router = useRouter();
  const { one } = kindOf(kind)!;
  const [name, setName] = useState('');
  const [typed, setTyped] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const [sure, setSure] = useState(false);
  useFocusBack();
  const key = typed ?? slugFrom(name, kind === 'components');
  const valid = kind === 'components' ? /^[a-z][a-z0-9_-]*$/.test(key) : /^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(key);
  const allowed = !outsideDevelopment(environment) || sure;
  const rule = kind === 'components' ? 'small letters, digits and hyphens, starting with a letter' : 'small letters, digits and hyphens';
  const used = taken.includes(key);
  const word = kind === 'page-types' ? 'Slug' : 'Key';
  async function create() {
    setBusy(true);
    setError(null);
    try {
      await modelApi.create(kind, name.trim(), key);
      router.push(`/settings/content-model/${kind}/${encodeURIComponent(key)}`);
    } catch (e) {
      setError(e);
      setBusy(false);
    }
  }
  return (
    <Dialog open onOpenChange={(open) => !open && !busy && onClose()}>
      <DialogContent>
        <form className="space-y-4" onSubmit={(e) => { e.preventDefault(); if (valid && !used && name.trim() && !busy && allowed) void create(); }}>
          <DialogHeader>
            <DialogTitle>New {one}</DialogTitle>
            <DialogDescription>You add its fields next.</DialogDescription>
          </DialogHeader>
          <Setting id="new-name" label="Name"><Input id="new-name" autoFocus value={name} maxLength={200} onChange={(e) => setName(e.target.value)} className="h-11" /></Setting>
          <Setting
            id="new-key" label={word}
            hint={used ? <span className="text-destructive">There is one with this {word.toLowerCase()} already.</span> : key && !valid ? <span className="text-destructive">Use {rule}.</span> : name.trim() && !key ? <span className="text-destructive">Type a {word.toLowerCase()}: {rule}.</span> : kind === 'components' ? 'It names the block in content.' : 'Part of the addresses sites read content from. It can’t be changed later.'}
          >
            <Input id="new-key" value={key} maxLength={100} autoCapitalize="none" autoComplete="off" spellCheck={false} onChange={(e) => setTyped(e.target.value)} className="h-11 font-mono text-sm" />
          </Setting>
          <DirectChange environment={environment} sure={sure} onChange={setSure} />
          <Problem error={error} />
          <DialogFooter>
            <Button type="button" variant="outline" className="h-11" disabled={busy} onClick={onClose}>Cancel</Button>
            <Button type="submit" className="h-11" disabled={busy || !name.trim() || !valid || used || !allowed}>Create</Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

/** Settings → Content model (spec 079, 4.3): the page types, collections and components of this environment. */
export default function ContentModelPage() {
  const { model, error, canEdit, known, reload, environment } = useModel();
  const router = useRouter();
  const asked = useSearchParams()?.get('show') ?? '';
  const [kind, setKind] = useState<ModelKind>(kindOf(asked)?.kind ?? 'page-types');
  /** The list that is shown is in the address, so that a reload, a link and Back come to it */
  const show = (next: ModelKind) => { setKind(next); router.replace(`/settings/content-model?show=${next}`, { scroll: false }); };
  const [creating, setCreating] = useState(false);
  const shown = kindOf(kind)!;
  const things = model?.[kind] ?? [];
  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold">Content model</h1>
        <p className="text-muted-foreground">The kinds of content in this environment, and the fields each has.{known && !canEdit ? ' Admins can change them; you can look.' : ''}</p>
        {outsideDevelopment(environment) && canEdit && <p className="mt-1 text-sm text-muted-foreground">This is {environment.name}. Usually you make changes in Development and bring them here with Copy and sync.</p>}
      </div>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div role="group" aria-label="Show" className="flex flex-wrap gap-1 rounded-lg bg-muted p-1">
          {KINDS.map((k) => (
            <button key={k.kind} type="button" aria-pressed={kind === k.kind} onClick={() => show(k.kind)} className={cn('min-h-[44px] rounded-md px-4 text-sm font-medium text-muted-foreground', kind === k.kind && 'bg-background text-foreground shadow-sm')}>
              {k.many}{model && <span className="ml-2 text-xs text-muted-foreground">{model[k.kind].length}</span>}
            </button>
          ))}
        </div>
        {canEdit && model && <Button className="h-11" onClick={() => setCreating(true)}><Plus className="mr-2 h-4 w-4" aria-hidden /> New {shown.one}</Button>}
      </div>
      <p className="text-sm text-muted-foreground">{shown.about}</p>
      <Problem error={error} onRetry={() => void reload()} />
      {!model && !error && <p className="text-muted-foreground">Loading…</p>}
      {model && things.length === 0 && (
        <div className="space-y-3 rounded-lg border border-dashed p-8 text-center text-muted-foreground">
          <p className="font-medium text-foreground">No {shown.many.toLowerCase()} yet.</p>
          <p className="mx-auto max-w-prose text-sm">{shown.first}</p>
          {canEdit && <Button className="h-11" onClick={() => setCreating(true)}><Plus className="mr-2 h-4 w-4" aria-hidden /> New {shown.one}</Button>}
        </div>
      )}
      <ul className="divide-y rounded-lg border empty:hidden" aria-label={shown.many}>
        {things.map((t) => (
          <li key={t.id}>
            <Link href={`/settings/content-model/${kind}/${encodeURIComponent(t.key)}`} className="flex min-h-[56px] flex-wrap items-center justify-between gap-x-4 gap-y-1 px-4 py-3 hover:bg-muted/50">
              <span className="min-w-0"><span className="font-medium">{t.name || t.key}</span> <span className="font-mono text-sm text-muted-foreground">{t.key}</span></span>
              <span className="flex flex-wrap items-center gap-2 text-sm text-muted-foreground">
                {t.differsIn.length > 0 && <Badge variant="outline">Different in {t.differsIn.join(', ')}</Badge>}
                {counted(t.fields.length, ['field', 'fields'])} · {kind === 'components' ? 'used by ' : ''}{counted(t.count, shown.uses)}
              </span>
            </Link>
          </li>
        ))}
      </ul>
      {creating && <NewDialog kind={kind} taken={things.map((t) => t.key)} environment={environment} onClose={() => setCreating(false)} />}
    </div>
  );
}
