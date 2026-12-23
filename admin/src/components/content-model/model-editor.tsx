'use client';

import { useEffect, useMemo, useRef, useState, type KeyboardEvent } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { EditingBanner } from '@/components/content/editing-banner';
import { DeleteConfirmDialog } from '@/components/shared/delete-confirm-dialog';
import type { EditingPresence } from '@/hooks/use-editing-presence';
import { bodyOf, kindOf, ModelError, modelApi, type Model, type ModelThing } from '@/lib/content-model/client';
import { draftChanges, problemsIn, renamesOf, seoKeysNow, slugFrom, toDraft, toFields, type Draft } from '@/lib/content-model/draft';
import { counted } from '@/lib/content-model/words';
import { useUnsavedGuard } from '@/lib/theme/use-unsaved-guard';
import { cn } from '@/lib/utils';
import { AlertTriangle } from 'lucide-react';
import { DirectChange, FocusBack, Notice, Problem, Setting, outsideDevelopment, useFocusBack } from './controls';
import { FieldList } from './field-list';
import { FormPreview } from './form-preview';
import { HistoryPanel } from './history-panel';
import { RetiredPanel } from './retired-panel';
import { ReviewDialog } from './review-dialog';
import { ThingSettings, type Basics } from './thing-settings';

interface Props {
  thing: ModelThing;
  model: Model;
  /** May change the content model at all (Admins and Owners) */
  canEdit: boolean;
  /** Who else has it open, and whose turn it is to edit (spec 079 §6) */
  presence: EditingPresence;
  environment: { name: string; type: string } | null;
  reload: () => Promise<void>;
  /** The tab that is shown. Kept by the page: the editor starts over after every save, and should stay where it was */
  tab: Tab;
  onTab: (tab: Tab) => void;
  /** What was just done ("Your changes are saved."), said by the editor that comes after it */
  said: string | null;
  say: (said: string | null) => void;
}
const TABS = [['fields', 'Fields'], ['preview', 'Form preview'], ['settings', 'Settings'], ['removed', 'Removed fields'], ['history', 'History']] as const;
export type Tab = (typeof TABS)[number][0];
type Asking = { what: 'save' } | { what: 'delete' } | { what: 'rename'; key: string } | { what: 'separate'; type: ModelThing } | { what: 'newest' };

/** Before the changes are thrown away for the newest version: what they are */
function LoseDialog({ lost, onClose, onDiscard }: { lost: string[]; onClose: () => void; onDiscard: () => void }) {
  useFocusBack();
  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="max-h-[90dvh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>Discard your changes?</DialogTitle>
          <DialogDescription>These are not in the newest version. Note what you want to make again: they can’t be brought back.</DialogDescription>
        </DialogHeader>
        <ul className="list-disc space-y-1 pl-5 text-sm">{lost.map((l) => <li key={l}>{l}</li>)}</ul>
        <DialogFooter>
          <Button type="button" variant="outline" className="h-11" onClick={onClose}>Keep editing</Button>
          <Button type="button" variant="destructive" className="h-11" onClick={onDiscard}>Discard and load the newest version</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

/** The name a page type's own component gets */
function SeparateDialog({ component, type, taken, environment, onClose, onDone }: { component: ModelThing; type: ModelThing; taken: string[]; environment: Props['environment']; onClose: () => void; onDone: (words: string) => Promise<void> }) {
  const [key, setKey] = useState(() => slugFrom(`${type.key} ${component.key}`));
  const used = taken.includes(key);
  return (
    <ReviewDialog
      title={`A component of its own for ${type.name}`} action="Make it separate" environment={environment} onClose={onClose} ready={/^[a-z][a-z0-9_-]*$/.test(key) && !used}
      says={[`The blocks “${component.key}” on ${counted(type.count, ['page', 'pages'])} of ${type.name} get the new key.`, `Other page types keep “${component.key}”.`, 'Your site has to know the new block name before it can show these blocks.']}
      apply={async () => { await modelApi.separate(type, component.key, key); await onDone(`${type.name} has its own component “${key}” now.`); }}
    >
      <Setting id="separate-key" label="Its key" hint={used ? <span className="text-destructive">There is a component with this key already.</span> : undefined}>
        <Input id="separate-key" value={key} autoCapitalize="none" spellCheck={false} onChange={(e) => setKey(e.target.value)} className="h-11 font-mono text-sm" />
      </Setting>
    </ReviewDialog>
  );
}

/** Editing one page type, collection or component. Mounted anew after every save, with what was saved. */
export function ModelEditor({ thing, model, canEdit: allowed, presence, environment, reload, tab, onTab, said, say }: Props) {
  const router = useRouter();
  const kind = kindOf(thing.kind)!;
  const component = thing.kind === 'components';
  const [start] = useState(() => { const draft = toDraft(thing.fields); return { draft, basics: { name: thing.name, description: thing.description, seo: thing.seo } satisfies Basics as Basics }; });
  const [draft, setDraft] = useState<Draft>(start.draft);
  const [basics, setBasics] = useState<Basics>(start.basics);
  const setTab = onTab;
  /** Counts up with every Discard, so that inputs that keep their own text start over too */
  const [resets, setResets] = useState(0);
  const [sure, setSure] = useState(false);
  const heading = useRef<HTMLHeadingElement>(null);
  const [open, setOpen] = useState<ReadonlySet<string>>(new Set());
  const [usage, setUsage] = useState<Record<string, number> | null>(null);
  const [asking, setAsking] = useState<Asking | null>(null);
  const [error, setError] = useState<unknown>(null);
  const [refused, setRefused] = useState(false);
  // Someone else is editing, or the thing is gone: shown, and not changed here. What is not saved stays in the
  // draft, for when the turn comes back.
  const waiting = presence.lockedBy !== null;
  const canEdit = allowed && !waiting && !presence.gone;
  // A save was refused as stale, or the stream told of a newer version
  const stale = refused || presence.savedByOther !== null;

  const library = model.components;
  const known = useMemo(() => {
    const names = (things: ModelThing[]) => Object.fromEntries(things.map((t) => [t.key, t.name]));
    return {
      pageTypes: model['page-types'].map((t) => t.key), collections: model.collections.map((t) => t.key),
      components: library.map((c) => c.key), self: component ? thing.key : undefined,
      names: { pageTypes: names(model['page-types']), collections: names(model.collections), components: names(library) },
    };
  }, [model, library, component, thing.key]);
  const fields = useMemo(() => toFields(draft), [draft]);
  const problems = useMemo(() => problemsIn(draft, known, start.draft), [draft, known, start]);
  const dirty = useMemo(() => JSON.stringify([fields, basics]) !== JSON.stringify([toFields(start.draft), start.basics]), [fields, basics, start]);
  const ready = problems.size === 0 && (component || basics.name.trim() !== '');
  useUnsavedGuard(dirty, 'You have changes that are not saved. Leave without saving them?');
  useEffect(() => {
    let alive = true;
    // Counts are a help, not a condition: without them the editor works the same
    modelApi.usage(thing).then((u) => alive && setUsage(u.fields), () => undefined);
    return () => { alive = false; };
  }, [thing]);

  const body = () => bodyOf(thing, { ...basics, seo: basics.seo && seoKeysNow(basics.seo, draft), fields, renames: renamesOf(draft) }, library);
  /** What the draft holds that is not saved, in words */
  const lost = () => [...draftChanges(start.draft, draft), ...(JSON.stringify(basics) !== JSON.stringify(start.basics) ? ['Changed the name or the settings'] : [])];
  // The dialog stays, busy, until the saved definition is on the screen: what is typed in between would be thrown away
  const done = async (words: string) => { say(words); await reload(); setAsking(null); };
  const discard = () => {
    if (!window.confirm('Discard all changes that are not saved?')) return;
    setDraft(start.draft);
    setBasics(start.basics);
    setError(null);
    setResets((n) => n + 1);
    document.getElementById(`tab-${tab}`)?.focus();
  };
  const edit = (work: (d: Draft) => Draft) => { if (said) say(null); setDraft((d) => work(d)); };
  const nameOf = (slug: string) => { const name = model['page-types'].find((t) => t.key === slug)?.name; return name && name !== slug ? `${name} (${slug})` : slug; };
  // The editor that comes after a save says so, and takes the keyboard: the one before it is gone with its focus
  useEffect(() => {
    if (said) heading.current?.focus();
    // (Once, when this editor is made)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const link = (key: string) => <Link className="inline-flex min-h-[44px] items-center underline" href={`/settings/content-model/components/${encodeURIComponent(key)}`}>{library.find((c) => c.key === key)?.name || key}</Link>;
  const own = library.filter((c) => c.differsIn.includes(thing.key)).map((c) => c.key);
  /** Arrow keys go from tab to tab */
  const byArrow = (e: KeyboardEvent<HTMLDivElement>) => {
    const at = TABS.findIndex(([id]) => id === tab);
    const to = { ArrowRight: (at + 1) % TABS.length, ArrowLeft: (at - 1 + TABS.length) % TABS.length, Home: 0, End: TABS.length - 1 }[e.key];
    if (to === undefined) return;
    e.preventDefault();
    const next = TABS[to]![0];
    setTab(next);
    document.getElementById(`tab-${next}`)?.focus();
  };
  const uses = thing.kind === 'page-types' ? library.filter((c) => c.usedBy.includes(thing.key)) : [];
  const typeAt = (slug: string) => model['page-types'].find((t) => t.key === slug);
  /** Where the content of this type is made */
  const content = thing.kind === 'page-types' ? `/content/pages?type=${encodeURIComponent(thing.key)}` : `/content/collections/${encodeURIComponent(thing.key)}`;

  return (
    <div className="space-y-6">
      <div>
        <h1 ref={heading} tabIndex={-1} className="text-2xl font-bold focus:outline-none">{thing.name || thing.key}</h1>
        <p className="text-sm text-muted-foreground">
          <span className="font-mono">{thing.key}</span> · {kind.one} · {component ? `used by ${counted(thing.count, kind.uses)}` : <Link href={content} className="inline-flex min-h-[44px] items-center underline">{counted(thing.count, kind.uses)}</Link>} · version {thing.version}{allowed ? '' : ' · only Admins can change it'}
        </p>
        {!component && thing.count === 0 && thing.fields.length > 0 && (
          <p className="text-sm">It has no {kind.uses[1]} yet. <Link href={content} className="inline-flex min-h-[44px] items-center font-medium underline">{thing.kind === 'page-types' ? 'Make the first page' : 'Add the first item'}</Link></p>
        )}
        {said && <p role="status" className="mt-2 rounded-md border border-emerald-600/40 bg-emerald-600/10 px-3 py-2 text-sm">{said}</p>}
      </div>
      <div role="tablist" aria-label={`Parts of this ${kind.one}`} className="flex gap-1 overflow-x-auto border-b" onKeyDown={byArrow}>
        {TABS.map(([id, label]) => (
          <button key={id} id={`tab-${id}`} type="button" role="tab" aria-selected={tab === id} tabIndex={tab === id ? 0 : -1} aria-controls="model-panel" onClick={() => setTab(id)} className={cn('min-h-[44px] whitespace-nowrap border-b-2 border-transparent px-4 text-sm font-medium text-muted-foreground', tab === id && 'border-primary text-foreground')}>{label}</button>
        ))}
      </div>
      {presence.gone && <p role="alert" className="rounded-md border border-destructive/50 bg-destructive/10 p-3 text-sm">This {kind.one} is no longer here: it was deleted, or given another key, while you had it open. <Link href={`/settings/content-model?show=${thing.kind}`} className="inline-flex min-h-[44px] items-center font-medium underline">All {kind.many.toLowerCase()}</Link></p>}
      <EditingBanner presence={presence} what={kind.one} canTakeOver={allowed} onReload={() => { if (dirty) setAsking({ what: 'newest' }); else { say('This is the newest version.'); void reload(); } }} />
      <Problem error={error} />
      <div id="model-panel" role="tabpanel" tabIndex={0} aria-labelledby={`tab-${tab}`} className="focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
        {tab === 'fields' && (
          <div className="space-y-6">
            {component && thing.usedBy.length > 1 && <Notice>A change here changes the block, and its content, in {counted(thing.usedBy.length, ['page type', 'page types'])}: {thing.usedBy.map(nameOf).join(', ')}.</Notice>}
            <FieldList
              list={draft} known={known} pages={thing.kind !== 'collections'} canEdit={canEdit} problems={problems} usage={usage} open={open}
              onToggle={(uid) => setOpen((had) => { const next = new Set(had); if (!next.delete(uid)) next.add(uid); return next; })} edit={edit}
            />
            {uses.length > 0 && (
              <section aria-label="Components" className="space-y-2">
                <h2 className="font-semibold">Components it uses</h2>
                <ul className="text-sm">{uses.map((c) => <li key={c.key}>{link(c.key)}{own.includes(c.key) && <span className="text-muted-foreground">: this page type has a definition of its own, which the library doesn&apos;t change</span>}</li>)}</ul>
              </section>
            )}
            {component && (thing.usedBy.length > 1 || thing.differsIn.length > 0) && (
              <section aria-label="Page types" className="space-y-2">
                <h2 className="font-semibold">Page types</h2>
                <ul className="space-y-2">
                  {[...new Set([...thing.usedBy, ...thing.differsIn])].map((slug) => (
                    <li key={slug} className="flex flex-wrap items-center justify-between gap-2 rounded-md border p-3 text-sm">
                      <span>{typeAt(slug)?.name ?? slug}{thing.differsIn.includes(slug) && <span className="text-muted-foreground">: has a definition of its own under this key, which doesn&apos;t change with this one</span>}</span>
                      {canEdit && typeAt(slug) && <Button type="button" variant="outline" className="h-11" disabled={dirty} aria-label={`Make it separate for ${typeAt(slug)!.name}`} onClick={() => setAsking({ what: 'separate', type: typeAt(slug)! })}>Make it separate…</Button>}
                    </li>
                  ))}
                </ul>
              </section>
            )}
          </div>
        )}
        {tab === 'preview' && <FormPreview thing={thing} fields={fields} library={library} />}
        {tab === 'settings' && <ThingSettings key={resets} thing={thing} value={basics} draft={draft} canEdit={canEdit} dirty={dirty} onChange={(value) => { if (said) say(null); setBasics(value); }} usedBy={thing.usedBy.map(nameOf)} onRename={(key) => setAsking({ what: 'rename', key })} onDelete={() => setAsking({ what: 'delete' })} />}
        {tab === 'removed' && <RetiredPanel thing={thing} canEdit={canEdit} dirty={dirty} environment={environment} onRestored={async (words) => { say(words); await reload(); }} />}
        {tab === 'history' && <HistoryPanel thing={thing} canEdit={canEdit} dirty={dirty} environment={environment} onRestored={async (words) => { say(words); await reload(); }} />}
      </div>

      {allowed && dirty && (
        <div className="sticky bottom-0 z-30 border-t bg-background py-3" role="region" aria-label="Unsaved changes">
          <div className="flex flex-wrap items-center justify-end gap-3">
            {stale ? (
              <p className="mr-auto flex items-start gap-2 text-sm text-amber-900 dark:text-amber-200" role="status">
                <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden />
                Someone saved a newer version. Your changes are still here, but can’t be saved over it.
              </p>
            ) : !canEdit ? (
              <p className="mr-auto text-sm text-muted-foreground" role="status">{presence.gone ? 'You have changes that are not saved, and nothing to save them to.' : 'You have changes that are not saved. Take over editing to save them.'}</p>
            ) : (
              // On a phone the buttons say it; the sentence stays for screen readers
              <p className={cn('mr-auto text-sm text-muted-foreground', ready && 'max-sm:sr-only')} role="status">{ready ? 'You have changes that are not saved.' : problems.size ? `${counted(problems.size, ['field needs', 'fields need'])} attention before you can save.` : 'It needs a name.'}</p>
            )}
            {stale
              ? <Button type="button" variant="outline" className="h-11" onClick={() => setAsking({ what: 'newest' })}>Discard my changes and load the newest version…</Button>
              : <Button type="button" variant="outline" className="h-11" onClick={discard}>Discard</Button>}
            <Button type="button" className="h-11" disabled={!ready || stale || !canEdit} onClick={() => setAsking({ what: 'save' })}>Review and save</Button>
          </div>
        </div>
      )}

      {asking?.what === 'save' && (
        <ReviewDialog
          title="Save these changes?" action="Save" environment={environment} onClose={() => setAsking(null)} preview={() => modelApi.preview(thing, body())} fields={fields}
          notes={JSON.stringify(basics) !== JSON.stringify(start.basics) ? [component ? 'Its name or description changes too.' : 'Its name or settings change too.'] : []}
          apply={async () => {
            try {
              await modelApi.save(thing, basics.name.trim(), body());
            } catch (e) {
              if (e instanceof ModelError && e.code === 'STALE_MODEL') setRefused(true);
              throw e;
            }
            await done('Your changes are saved.');
          }}
        />
      )}
      {asking?.what === 'rename' && (
        <ReviewDialog
          title={`Rename “${thing.key}” to “${asking.key}”`} action="Rename" environment={environment} onClose={() => setAsking(null)}
          says={[`Every block “${thing.key}” in your content becomes “${asking.key}”${thing.usedBy.length ? `, in ${thing.usedBy.map(nameOf).join(', ')}` : ''}.`, 'Your site has to know the new name before it can show these blocks.']}
          apply={async () => { await modelApi.renameComponent(thing.key, asking.key); router.replace(`/settings/content-model/components/${encodeURIComponent(asking.key)}`); await reload(); }}
        />
      )}
      {asking?.what === 'separate' && <SeparateDialog component={thing} type={asking.type} taken={library.map((c) => c.key)} environment={environment} onClose={() => setAsking(null)} onDone={done} />}
      {asking?.what === 'newest' && <LoseDialog lost={lost()} onClose={() => setAsking(null)} onDiscard={() => { say('This is the newest version. Your changes were discarded.'); void reload(); }} />}
      {asking?.what === 'delete' && (
        <DeleteConfirmDialog
          open onOpenChange={(isOpen) => { if (!isOpen) { setAsking(null); setSure(false); } }} title={`Delete ${thing.name || thing.key}`} confirmText={thing.key} description={`This deletes the ${kind.one} and its history. ${component ? 'Blocks of it that are left in content stay there, but nothing shows them.' : ''}`}
          ready={!outsideDevelopment(environment) || sure}
          onConfirm={() => { setError(null); modelApi.remove(thing, thing.key).then(() => router.push(`/settings/content-model?show=${thing.kind}`), setError); }}
        >
          <FocusBack />
          <DirectChange environment={environment} sure={sure} onChange={setSure} />
        </DeleteConfirmDialog>
      )}
    </div>
  );
}
