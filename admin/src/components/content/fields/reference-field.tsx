'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import { Plus, Search, X } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Label } from '@/components/ui/label';
import { Input } from '@/components/ui/input';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { cmsApi } from '@/lib/cms-api';
import { fallbackLabel, fieldValue, itemTitle, pagePath, pickerWords, referenceTarget, storedList, type ReferenceFieldLike, type ReferenceOption, type StoredReference } from '@/lib/references';
import type { FieldProps } from './types';

const MAX_OPTIONS = 300;

/**
 * A field that points at other content: pages of a type, or items of a collection; one, or a list (`multiple`).
 * The value is kept as the content API stores it (a page's path, an item's id), so what is saved is what a site
 * reads.
 */
export function ReferenceField({ field, value, onChange, error, disabled }: FieldProps) {
  const target = useMemo(() => referenceTarget(field as unknown as ReferenceFieldLike), [field]);
  const multiple = field.multiple === true;
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [options, setOptions] = useState<ReferenceOption[] | null>(null);
  const [loading, setLoading] = useState(false);
  const [failed, setFailed] = useState(false);
  const selected = useMemo(() => (target ? storedList(value, target) : []), [value, target]);
  const targetKey = target ? (target.kind === 'page' ? `page:${target.pageType ?? ''}` : `collection:${target.collection}`) : '';

  /** Everything this field may point at (read as an editor, so drafts and members-only items can be picked) */
  const load = useCallback(async () => {
    if (!target) return;
    setLoading(true);
    setFailed(false);
    try {
      const found: ReferenceOption[] = [];
      for (let page = 1; page <= MAX_OPTIONS / 100; page++) {
        if (target.kind === 'page') {
          const response = await cmsApi.listPages(target.pageType ?? undefined, { page, page_size: 100, preview: 1 });
          for (const p of response.data) {
            const title = (typeof p.fields?.title === 'string' && p.fields.title) || (typeof p.fields?.name === 'string' && p.fields.name) || p.name || p.slug;
            found.push({ value: pagePath(p.page_type ?? target.pageType, p.slug), title: String(title), detail: `${p.page_type ?? 'page'} / ${p.slug}` });
          }
          if (!response.meta.next_page) break;
        } else {
          const response = await cmsApi.listCollectionItems(target.collection, { page, page_size: 100, preview: 1 });
          for (const item of response.data) found.push({ value: item.meta.id, title: itemTitle(item, item.meta.id), detail: `${target.collection} / ${item.meta.id}` });
          if (!response.meta.next_page) break;
        }
      }
      setOptions(found);
    } catch (err) {
      console.error('Failed to load what this field can point at:', err);
      setFailed(true);
    } finally {
      setLoading(false);
    }
    // (`targetKey` stands for `target`, which is made anew on every render)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [targetKey]);

  // The names of what is selected are needed as soon as there is a selection; the rest when the picker opens
  const needed = selected.length > 0 || open;
  useEffect(() => {
    if (needed && options === null && !loading && !failed) void load();
  }, [needed, options, loading, failed, load]);

  if (!target) {
    return (
      <div className="space-y-2">
        <Label>{field.name}</Label>
        <p className="text-sm text-muted-foreground">This field&apos;s schema does not say what it points at (a page type or a collection), so it cannot be edited here.</p>
      </div>
    );
  }

  const byValue = new Map((options ?? []).map((o) => [o.value, o]));
  const labelOf = (v: StoredReference) => byValue.get(v) ?? (options === null && !failed ? { title: 'Loading…', detail: typeof v === 'number' ? `${target.kind === 'collection' ? target.collection : 'item'} / ${v}` : v } : fallbackLabel(v));
  const save = (list: StoredReference[]) => onChange(fieldValue(list, multiple));
  const remove = (v: StoredReference) => save(selected.filter((s) => s !== v));
  const pick = (v: StoredReference) => {
    save(multiple ? [...selected, v] : [v]);
    setOpen(false);
    setQuery('');
  };
  const words = pickerWords(target, multiple);
  const q = query.trim().toLowerCase();
  const choices = (options ?? []).filter((o) => !selected.includes(o.value) && (!q || o.title.toLowerCase().includes(q) || o.detail.toLowerCase().includes(q)));

  return (
    <div className="space-y-2">
      <Label>
        {field.name}
        {field.required && <span className="text-red-700 dark:text-red-400 ml-1">*</span>}
      </Label>

      {selected.length > 0 && (
        <ul className="space-y-2" aria-label={`${field.name}: selected`}>
          {selected.map((v) => {
            const shown = labelOf(v);
            return (
              <li key={String(v)} className="flex items-center justify-between gap-2 rounded-lg border bg-muted/30 p-3">
                <div className="min-w-0">
                  <div className="truncate font-medium">{shown.title}</div>
                  <div className="truncate text-sm text-muted-foreground">{shown.detail}</div>
                </div>
                <Button type="button" variant="ghost" size="icon" className="h-11 w-11 shrink-0" aria-label={`Remove ${shown.title}`} onClick={() => remove(v)} disabled={disabled}>
                  <X className="h-4 w-4" />
                </Button>
              </li>
            );
          })}
        </ul>
      )}

      {(multiple || selected.length === 0) && (
        <Button type="button" variant="outline" className="min-h-11 w-full justify-start" onClick={() => setOpen(true)} disabled={disabled}>
          {multiple && selected.length > 0 ? <Plus className="mr-2 h-4 w-4" /> : <Search className="mr-2 h-4 w-4" />}
          {words}
        </Button>
      )}

      {field.description && <p className="text-sm text-muted-foreground">{field.description}</p>}
      {error && <p className="text-sm text-red-500">{error}</p>}

      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{words}</DialogTitle>
            <DialogDescription>{field.name}</DialogDescription>
          </DialogHeader>
          <div className="space-y-4">
            <Input aria-label="Search" placeholder="Search by name" value={query} onChange={(e) => setQuery(e.target.value)} className="h-11" />
            <div className="max-h-[300px] space-y-2 overflow-y-auto">
              {loading || (options === null && !failed) ? (
                <div className="py-4 text-center text-muted-foreground">Loading…</div>
              ) : failed ? (
                <div className="space-y-2 py-4 text-center text-muted-foreground">
                  <p>The list could not be loaded.</p>
                  <Button type="button" variant="outline" className="min-h-11" onClick={() => void load()}>
                    Try again
                  </Button>
                </div>
              ) : choices.length > 0 ? (
                choices.map((o) => (
                  <button key={String(o.value)} type="button" className="min-h-11 w-full rounded-lg border p-3 text-left transition-colors hover:bg-muted/50" onClick={() => pick(o.value)}>
                    <div className="font-medium">{o.title}</div>
                    <div className="text-sm text-muted-foreground">{o.detail}</div>
                  </button>
                ))
              ) : (
                <div className="py-4 text-center text-muted-foreground">
                  {(options ?? []).length === 0 ? 'There is nothing to pick yet.' : q ? 'Nothing matches that search.' : 'Everything is already selected.'}
                </div>
              )}
            </div>
            {(options ?? []).length >= MAX_OPTIONS && <p className="text-xs text-muted-foreground">Showing the first {MAX_OPTIONS}. Search narrows what is shown.</p>}
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
}
