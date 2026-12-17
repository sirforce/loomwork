'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import {
  ClipboardList,
  Copy,
  Download,
  FileInput,
  MoreHorizontal,
  Plus,
  Search,
  Trash2,
  Inbox,
  BarChart3,
  AlertCircle,
  LayoutTemplate,
  FilePlus2,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Card } from '@/components/ui/card';
import { Skeleton } from '@/components/ui/skeleton';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from '@/components/ui/dropdown-menu';
import { DeleteConfirmDialog } from '@/components/shared/delete-confirm-dialog';
import { toast } from '@/components/ui/toaster';
import { downloadFile, formsApi, parseImportFile, toExportFile } from '@/lib/forms/api';
import type { FormSummary, FormTemplate } from '@/lib/forms/types';
import { EmptyState, FieldRow, NativeSelect, StatusBadge, relativeTime } from './ui';
import { cn } from '@/lib/utils';
import { canDeleteForms, useViewerAccess } from '@/lib/viewer-access';

/** Form keys, as the API accepts them (spec 052): 1-40 lowercase letters, digits or dashes. */
const KEY = /^[a-z0-9-]{1,40}$/;

export function formKeyFrom(name: string, taken: string[]): string {
  const base = name.toLowerCase().normalize('NFKD').replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 34) || 'form';
  if (!taken.includes(base)) return base;
  for (let i = 2; ; i++) if (!taken.includes(`${base}-${i}`)) return `${base}-${i}`;
}

export function FormsList() {
  const router = useRouter();
  const [forms, setForms] = useState<FormSummary[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [q, setQ] = useState('');
  const [status, setStatus] = useState('');
  const [createOpen, setCreateOpen] = useState(false);
  const [toDelete, setToDelete] = useState<FormSummary | null>(null);
  // The forms proxy refuses deletion below Admin
  const canDelete = canDeleteForms(useViewerAccess());
  const fileRef = useRef<HTMLInputElement>(null);

  const load = useCallback(async () => {
    try {
      setError(null);
      setForms(await formsApi.list());
    } catch (e) {
      setError((e as Error).message);
      setForms([]);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const visible = useMemo(() => {
    const s = q.trim().toLowerCase();
    return (forms ?? []).filter(
      (f) => (!status || f.status === status) && (!s || `${f.name} ${f.key} ${f.description ?? ''}`.toLowerCase().includes(s))
    );
  }, [forms, q, status]);

  async function duplicate(f: FormSummary) {
    try {
      const copy = await formsApi.duplicate(f.id);
      toast.success(`Duplicated "${f.name}"`);
      router.push(`/content/forms/${copy.id}`);
    } catch (e) {
      toast.error('Could not duplicate the form', { description: (e as Error).message });
    }
  }

  async function exportForm(f: FormSummary) {
    try {
      const full = await formsApi.get(f.id);
      downloadFile(`${full.key}.form.json`, JSON.stringify(toExportFile(full), null, 2));
    } catch (e) {
      toast.error('Could not export the form', { description: (e as Error).message });
    }
  }

  async function importFile(file: File) {
    try {
      const input = parseImportFile(await file.text());
      const taken = new Set((forms ?? []).map((f) => f.key));
      const wanted = KEY.test(input.key) ? input.key : formKeyFrom(input.name, []);
      const key = formKeyFrom(wanted, [...taken]);
      const created = await formsApi.create({ ...input, key });
      toast.success(`Imported "${created.name}"`);
      router.push(`/content/forms/${created.id}`);
    } catch (e) {
      toast.error('Import failed', { description: (e as Error).message });
    }
  }

  async function remove(f: FormSummary) {
    const before = forms;
    setForms((list) => (list ?? []).filter((x) => x.id !== f.id));
    try {
      await formsApi.remove(f.id);
      toast.success(`Deleted "${f.name}"`);
    } catch (e) {
      setForms(before);
      toast.error('Could not delete the form', { description: (e as Error).message });
    }
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="font-display text-2xl font-bold tracking-tight">Forms</h1>
          <p className="text-muted-foreground">Design forms, route every response, and work them to a result.</p>
        </div>
        <div className="flex gap-2">
          <input
            ref={fileRef}
            type="file"
            accept="application/json,.json"
            className="hidden"
            aria-label="Import a form from a JSON file"
            onChange={(e) => {
              const f = e.target.files?.[0];
              if (f) void importFile(f);
              e.target.value = '';
            }}
          />
          <Button variant="outline" className="h-11" onClick={() => fileRef.current?.click()}>
            <FileInput className="mr-2 h-4 w-4" />
            Import
          </Button>
          <Button className="h-11" onClick={() => setCreateOpen(true)}>
            <Plus className="mr-2 h-4 w-4" />
            New form
          </Button>
        </div>
      </div>

      <div className="flex flex-col gap-3 sm:flex-row">
        <div className="relative flex-1">
          <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" aria-hidden />
          <Input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search forms" aria-label="Search forms" className="h-11 pl-9" type="search" />
        </div>
        <NativeSelect value={status} onChange={(e) => setStatus(e.target.value)} aria-label="Filter by status" className="h-11 sm:w-44">
          <option value="">All statuses</option>
          <option value="draft">Draft</option>
          <option value="published">Published</option>
          <option value="closed">Closed</option>
        </NativeSelect>
      </div>

      {error && (
        <div role="alert" className="flex items-start gap-3 rounded-lg border border-destructive/40 bg-destructive/5 p-4 text-sm">
          <AlertCircle className="mt-0.5 h-4 w-4 text-destructive" />
          <div>
            <p className="font-medium">Could not load forms</p>
            <p className="text-muted-foreground">{error}</p>
          </div>
          <Button variant="outline" size="sm" className="ml-auto" onClick={() => void load()}>
            Retry
          </Button>
        </div>
      )}

      {forms === null ? (
        <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3" aria-busy="true" aria-label="Loading forms">
          {[0, 1, 2].map((i) => (
            <Card key={i} className="space-y-3 p-5">
              <Skeleton className="h-5 w-2/3" />
              <Skeleton className="h-4 w-1/3" />
              <Skeleton className="h-10 w-full" />
            </Card>
          ))}
        </div>
      ) : visible.length === 0 && !error ? (
        <EmptyState
          icon={ClipboardList}
          title={forms.length ? 'No forms match' : 'No forms yet'}
          description={forms.length ? 'Try another search or status.' : 'Start from a template such as contact, quote request or NPS survey, or design one from scratch.'}
          action={
            !forms.length && (
              <Button onClick={() => setCreateOpen(true)} className="h-11">
                <Plus className="mr-2 h-4 w-4" />
                Create your first form
              </Button>
            )
          }
        />
      ) : (
        <ul className="grid gap-4 md:grid-cols-2 xl:grid-cols-3" aria-label="Forms">
          {visible.map((f) => (
            <li key={f.id}>
              <Card className="group flex h-full flex-col p-5 transition-shadow hover:shadow-md">
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <Link href={`/content/forms/${f.id}`} className="block truncate font-display text-base font-semibold hover:underline focus-visible:underline">
                      {f.name}
                    </Link>
                    <p className="truncate font-mono text-xs text-muted-foreground">{f.key}</p>
                  </div>
                  <div className="flex items-center gap-1">
                    <StatusBadge status={f.status} />
                    <DropdownMenu>
                      <DropdownMenuTrigger asChild>
                        <Button variant="ghost" size="icon" className="h-11 w-11" aria-label={`Actions for ${f.name}`}>
                          <MoreHorizontal className="h-4 w-4" />
                        </Button>
                      </DropdownMenuTrigger>
                      <DropdownMenuContent align="end">
                        <DropdownMenuItem onSelect={() => router.push(`/content/forms/${f.id}/entries`)}>
                          <Inbox className="mr-2 h-4 w-4" /> Entries
                        </DropdownMenuItem>
                        <DropdownMenuItem onSelect={() => router.push(`/content/forms/${f.id}/reports`)}>
                          <BarChart3 className="mr-2 h-4 w-4" /> Reports
                        </DropdownMenuItem>
                        <DropdownMenuSeparator />
                        <DropdownMenuItem onSelect={() => void duplicate(f)}>
                          <Copy className="mr-2 h-4 w-4" /> Duplicate
                        </DropdownMenuItem>
                        <DropdownMenuItem onSelect={() => void exportForm(f)}>
                          <Download className="mr-2 h-4 w-4" /> Export JSON
                        </DropdownMenuItem>
                        {canDelete && (
                          <>
                            <DropdownMenuSeparator />
                            <DropdownMenuItem className="text-destructive focus:text-destructive" onSelect={() => setToDelete(f)}>
                              <Trash2 className="mr-2 h-4 w-4" /> Delete
                            </DropdownMenuItem>
                          </>
                        )}
                      </DropdownMenuContent>
                    </DropdownMenu>
                  </div>
                </div>
                {f.description && <p className="mt-2 line-clamp-2 text-sm text-muted-foreground">{f.description}</p>}
                <dl className="mt-auto grid grid-cols-2 gap-3 pt-4 text-sm">
                  <div>
                    <dt className="text-xs text-muted-foreground">Responses</dt>
                    <dd className="font-semibold tabular-nums">{f.responseCount.toLocaleString()}</dd>
                  </div>
                  <div>
                    <dt className="text-xs text-muted-foreground">Last response</dt>
                    <dd className="font-medium">{relativeTime(f.lastResponseAt)}</dd>
                  </div>
                </dl>
              </Card>
            </li>
          ))}
        </ul>
      )}

      <CreateFormDialog
        open={createOpen}
        onOpenChange={setCreateOpen}
        takenKeys={(forms ?? []).map((f) => f.key)}
        onCreated={(id) => router.push(`/content/forms/${id}`)}
      />

      <DeleteConfirmDialog
        open={!!toDelete}
        onOpenChange={(o) => !o && setToDelete(null)}
        onConfirm={() => toDelete && void remove(toDelete)}
        title={`Delete "${toDelete?.name ?? ''}"?`}
        description="The form, its versions and all of its entries are deleted. Sites using this form key stop accepting responses. This cannot be undone."
        confirmText={toDelete?.key}
      />
    </div>
  );
}

export function CreateFormDialog({
  open,
  onOpenChange,
  takenKeys,
  onCreated,
}: {
  open: boolean;
  onOpenChange: (o: boolean) => void;
  takenKeys: string[];
  onCreated: (id: string) => void;
}) {
  const [templates, setTemplates] = useState<FormTemplate[] | null>(null);
  const [choice, setChoice] = useState<string>('blank');
  const [name, setName] = useState('');
  const [key, setKey] = useState('');
  const [keyTouched, setKeyTouched] = useState(false);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!open) return;
    setChoice('blank');
    setName('');
    setKey('');
    setKeyTouched(false);
    formsApi
      .templates()
      .then(setTemplates)
      .catch(() => setTemplates([]));
  }, [open]);

  const effectiveKey = keyTouched ? key : name ? formKeyFrom(name, takenKeys) : '';
  const keyError = !effectiveKey ? undefined : !KEY.test(effectiveKey) ? 'Use 1-40 lowercase letters, digits or dashes' : takenKeys.includes(effectiveKey) ? 'Another form uses this key' : undefined;

  async function create() {
    if (!name.trim() || !effectiveKey || keyError) return;
    setBusy(true);
    try {
      const form =
        choice === 'blank'
          ? await formsApi.create({
              key: effectiveKey,
              name: name.trim(),
              definition: { version: 1, layout: 'steps', fields: [], endings: [{ id: 'thanks', title: 'Thank you!', message: 'Your response has been received.' }] },
            })
          : await formsApi.fromTemplate(choice, { key: effectiveKey, name: name.trim() });
      toast.success(`Created "${form.name}"`);
      onOpenChange(false);
      onCreated(form.id);
    } catch (e) {
      toast.error('Could not create the form', { description: (e as Error).message });
    } finally {
      setBusy(false);
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[90vh] max-w-3xl overflow-y-auto">
        <DialogHeader>
          <DialogTitle>New form</DialogTitle>
          <DialogDescription>Start blank or from a template. You can change everything afterwards.</DialogDescription>
        </DialogHeader>
        <form
          className="space-y-5"
          onSubmit={(e) => {
            e.preventDefault();
            void create();
          }}
        >
          <div className="grid gap-4 sm:grid-cols-2">
            <FieldRow id="new-form-name" label="Name">
              <Input
                value={name}
                onChange={(e) => {
                  setName(e.target.value);
                  if (!templates?.find((t) => t.id === choice) && choice !== 'blank') setChoice('blank');
                }}
                placeholder="Catering inquiry"
                maxLength={100}
                autoFocus
                className="h-11"
                required
              />
            </FieldRow>
            <FieldRow id="new-form-key" label="Key" help="Sites load the form by this key, e.g. /v2/forms/contact/" error={keyError}>
              <Input
                value={effectiveKey}
                onChange={(e) => {
                  setKeyTouched(true);
                  setKey(e.target.value.toLowerCase());
                }}
                className="h-11 font-mono"
                maxLength={40}
                required
              />
            </FieldRow>
          </div>
          <fieldset>
            <legend className="mb-2 text-sm font-medium">Start from</legend>
            <div role="radiogroup" aria-label="Template" className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
              <TemplateCard selected={choice === 'blank'} onSelect={() => setChoice('blank')} icon={FilePlus2} title="Blank form" description="An empty canvas" />
              {templates === null
                ? [0, 1, 2, 3, 4].map((i) => <Skeleton key={i} className="h-24" />)
                : templates.map((t) => (
                    <TemplateCard
                      key={t.id}
                      selected={choice === t.id}
                      onSelect={() => {
                        setChoice(t.id);
                        if (!name) setName(t.name);
                      }}
                      icon={LayoutTemplate}
                      title={t.name}
                      description={t.description}
                      meta={`${t.definition.fields.length} fields`}
                    />
                  ))}
            </div>
          </fieldset>
          <DialogFooter>
            <Button type="button" variant="outline" className="h-11" onClick={() => onOpenChange(false)}>
              Cancel
            </Button>
            <Button type="submit" className="h-11" disabled={busy || !name.trim() || !effectiveKey || !!keyError}>
              {busy ? 'Creating…' : 'Create form'}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

function TemplateCard({
  selected,
  onSelect,
  icon: Icon,
  title,
  description,
  meta,
}: {
  selected: boolean;
  onSelect: () => void;
  icon: React.ComponentType<{ className?: string }>;
  title: string;
  description: string;
  meta?: string;
}) {
  return (
    <button
      type="button"
      role="radio"
      aria-checked={selected}
      onClick={onSelect}
      className={cn(
        'flex min-h-[44px] flex-col items-start gap-1 rounded-lg border p-3 text-left transition-colors hover:bg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
        selected && 'border-primary bg-accent ring-1 ring-primary'
      )}
    >
      <span className="flex items-center gap-2 text-sm font-medium">
        <Icon className="h-4 w-4 text-primary" />
        {title}
      </span>
      <span className="line-clamp-2 text-xs text-muted-foreground">{description}</span>
      {meta && <span className="text-[11px] text-muted-foreground">{meta}</span>}
    </button>
  );
}
