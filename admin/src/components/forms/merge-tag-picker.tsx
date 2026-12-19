'use client';

/**
 * Merge-tag picker: a searchable list of {field}, {field:label}, {all_fields},
 * {score}, {form_name} and {hidden.key} tags. `TemplateInput` pairs it with an
 * input or textarea and inserts the tag at the caret.
 */
import { useRef, useState } from 'react';
import { Braces } from 'lucide-react';
import type { FormDefinition } from '@loomwork-cms/forms';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { mergeTagsFor, type MergeTag } from '@/lib/forms/pipeline';
import { Textarea } from './ui';

/** `tags`: what may be inserted here (spec 066: a pipeline step passes what is valid at that step). Default: the form's own tags. */
export function MergeTagPicker({ definition, onInsert, label = 'Insert merge tag', tags: offered }: { definition: FormDefinition; onInsert: (tag: string) => void; label?: string; tags?: MergeTag[] | undefined }) {
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState('');
  const tags = (offered ?? mergeTagsFor(definition)).filter((t) => !q || `${t.tag} ${t.label}`.toLowerCase().includes(q.toLowerCase()));
  const groups = [...new Set(tags.map((t) => t.group))];
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <Button type="button" variant="outline" size="sm" className="h-9" aria-label={label}>
          <Braces className="mr-1 h-4 w-4" /> Tags
        </Button>
      </PopoverTrigger>
      <PopoverContent className="w-72 p-2" align="end">
        <Input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search tags" aria-label="Search merge tags" className="mb-2 h-9" autoFocus />
        <div className="max-h-64 overflow-y-auto" role="listbox" aria-label="Merge tags">
          {groups.map((g) => (
            <div key={g} role="group" aria-label={g}>
              <p className="px-2 pb-1 pt-2 text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">{g}</p>
              {tags
                .filter((t) => t.group === g)
                .map((t) => (
                  <button
                    key={t.tag}
                    type="button"
                    role="option"
                    aria-selected={false}
                    className="flex min-h-[36px] w-full items-center justify-between gap-2 rounded px-2 text-left text-sm hover:bg-accent focus-visible:bg-accent focus-visible:outline-none"
                    onClick={() => {
                      onInsert(t.tag);
                      setOpen(false);
                      setQ('');
                    }}
                  >
                    <span className="truncate">{t.label}</span>
                    <code className="shrink-0 text-xs text-muted-foreground">{t.tag}</code>
                  </button>
                ))}
            </div>
          ))}
          {tags.length === 0 && <p className="p-2 text-sm text-muted-foreground">No tags match.</p>}
        </div>
      </PopoverContent>
    </Popover>
  );
}

/** A text input or textarea with a merge-tag picker that inserts at the caret. */
export function TemplateInput({
  id,
  label,
  value,
  onChange,
  definition,
  multiline,
  placeholder,
  help,
  error,
  tags,
}: {
  id: string;
  label: string;
  value: string;
  onChange: (v: string) => void;
  definition: FormDefinition;
  multiline?: boolean;
  placeholder?: string;
  help?: string;
  error?: string | undefined;
  tags?: MergeTag[] | undefined;
}) {
  const ref = useRef<HTMLInputElement & HTMLTextAreaElement>(null);
  const insert = (tag: string) => {
    const el = ref.current;
    const start = el?.selectionStart ?? value.length;
    const end = el?.selectionEnd ?? value.length;
    const next = value.slice(0, start) + tag + value.slice(end);
    onChange(next);
    requestAnimationFrame(() => {
      el?.focus();
      el?.setSelectionRange(start + tag.length, start + tag.length);
    });
  };
  const describedBy = [help && `${id}-help`, error && `${id}-error`].filter(Boolean).join(' ') || undefined;
  return (
    <div className="space-y-1.5">
      <div className="flex items-end justify-between gap-2">
        <label htmlFor={id} className="text-sm font-medium">
          {label}
        </label>
        <MergeTagPicker definition={definition} onInsert={insert} label={`Insert merge tag into ${label}`} tags={tags} />
      </div>
      {multiline ? (
        <Textarea ref={ref} id={id} value={value} onChange={(e) => onChange(e.target.value)} placeholder={placeholder} rows={6} aria-describedby={describedBy} aria-invalid={error ? true : undefined} className="font-mono text-xs" />
      ) : (
        <Input ref={ref} id={id} value={value} onChange={(e) => onChange(e.target.value)} placeholder={placeholder} aria-describedby={describedBy} aria-invalid={error ? true : undefined} />
      )}
      {help && (
        <p id={`${id}-help`} className="text-xs text-muted-foreground">
          {help}
        </p>
      )}
      {error && (
        <p id={`${id}-error`} className="text-xs font-medium text-destructive">
          {error}
        </p>
      )}
    </div>
  );
}
