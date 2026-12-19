'use client';

/**
 * The parts of a webhook step that spec 066 adds: request headers, a JSON body with variables, and values to
 * capture from the response for later steps.
 */
import { useState } from 'react';
import { Plus, Trash2 } from 'lucide-react';
import { validateJsonTemplate, type FormDefinition } from '@loomwork-cms/forms';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import type { MergeTag } from '@/lib/forms/pipeline';
import { REDACTED, isSecretHeader } from '@/lib/forms/variables';
import { MergeTagPicker } from '../merge-tag-picker';
import { Textarea } from '../ui';

type Pairs = Array<[string, string]>;
const toPairs = (v: unknown): Pairs => (v && typeof v === 'object' && !Array.isArray(v) ? Object.entries(v as Record<string, unknown>).map(([k, x]) => [k, String(x ?? '')]) : []);
const fromPairs = (pairs: Pairs): Record<string, string> | undefined => {
  const kept = pairs.filter(([k]) => k.trim() !== '');
  return kept.length ? Object.fromEntries(kept.map(([k, v]) => [k.trim(), v])) : undefined;
};

/** Rows of name and value. Rows with an empty name are kept on screen and left out of what is saved. */
function PairsEditor({
  idPrefix, legend, help, value, onChange, nameLabel, valueLabel, namePlaceholder, valuePlaceholder, addLabel, max, secret, picker,
}: {
  idPrefix: string;
  legend: string;
  help: string;
  value: unknown;
  onChange: (next: Record<string, string> | undefined) => void;
  nameLabel: string;
  valueLabel: string;
  namePlaceholder: string;
  valuePlaceholder: string;
  addLabel: string;
  max: number;
  secret?: (name: string) => boolean;
  picker?: { definition: FormDefinition; tags: MergeTag[] };
}) {
  // Rows live here while they are edited (a row with no name yet is not saved). The step editor gives this a
  // key per step, so opening another step starts from that step's saved value.
  const [rows, setRows] = useState<Pairs>(() => toPairs(value));
  const update = (next: Pairs) => {
    setRows(next);
    onChange(fromPairs(next));
  };
  return (
    <fieldset className="space-y-2" id={idPrefix}>
      <legend className="text-sm font-medium">{legend}</legend>
      <p className="text-xs text-muted-foreground">{help}</p>
      {rows.map(([name, v], i) => {
        const hidden = v === REDACTED;
        const isSecret = secret?.(name) ?? false;
        return (
          <div key={i} className="grid grid-cols-[1fr_auto] items-center gap-1.5 rounded-md border p-2">
            <Input
              aria-label={`${nameLabel} ${i + 1}`}
              className="col-span-2 h-10 font-mono text-xs"
              value={name}
              placeholder={namePlaceholder}
              onChange={(e) => update(rows.map((r, j) => (j === i ? [e.target.value, r[1]] : r)))}
            />
            <div className="col-span-2 flex items-center gap-1.5">
            <Input
              aria-label={`${valueLabel} ${i + 1}`}
              className="h-10 flex-1 font-mono text-xs"
              type={isSecret && !hidden ? 'password' : 'text'}
              autoComplete="off"
              value={hidden ? '' : v}
              placeholder={hidden ? 'Set. Hidden from you; saving keeps it.' : valuePlaceholder}
              onChange={(e) => update(rows.map((r, j) => (j === i ? [r[0], e.target.value] : r)))}
            />
            {picker && !isSecret && (
              <MergeTagPicker definition={picker.definition} tags={picker.tags} label={`Insert a variable into ${valueLabel} ${i + 1}`} onInsert={(tag) => update(rows.map((r, j) => (j === i ? [r[0], `${hidden ? '' : r[1]}${tag}`] : r)))} />
            )}
            <Button type="button" variant="ghost" size="icon" className="h-10 w-10 shrink-0" aria-label={`Remove ${nameLabel.toLowerCase()} ${i + 1}`} onClick={() => update(rows.filter((_, j) => j !== i))}>
              <Trash2 className="h-4 w-4" />
            </Button>
            </div>
          </div>
        );
      })}
      {rows.length < max && (
        <Button type="button" variant="outline" className="h-10" onClick={() => setRows([...rows, ['', '']])}>
          <Plus className="mr-1 h-4 w-4" /> {addLabel}
        </Button>
      )}
    </fieldset>
  );
}

export function HeadersEditor({ idPrefix, value, onChange, definition, tags }: { idPrefix: string; value: unknown; onChange: (next: Record<string, string> | undefined) => void; definition: FormDefinition; tags: MergeTag[] }) {
  return (
    <PairsEditor
      idPrefix={idPrefix}
      legend="Headers"
      help="Sent with the request, for example Authorization. Values can hold variables; a value with a line break is refused."
      value={value}
      onChange={onChange}
      nameLabel="Header name"
      valueLabel="Header value"
      namePlaceholder="Authorization"
      valuePlaceholder="Bearer …"
      addLabel="Add header"
      max={20}
      secret={isSecretHeader}
      picker={{ definition, tags }}
    />
  );
}

export function CaptureEditor({ idPrefix, value, onChange }: { idPrefix: string; value: unknown; onChange: (next: Record<string, string> | undefined) => void }) {
  return (
    <PairsEditor
      idPrefix={idPrefix}
      legend="Capture from the response"
      help="Take values out of the JSON the receiver answers with, for later steps to use. A path is names separated by dots, with [0] for a list item: data.items[0].id"
      value={value}
      onChange={onChange}
      nameLabel="Capture name"
      valueLabel="Capture path"
      namePlaceholder="lead_id"
      valuePlaceholder="data.id"
      addLabel="Add capture"
      max={10}
    />
  );
}

/** The request body as JSON text. Kept as typed while it is being edited; saved when it is valid JSON. */
export function JsonBodyEditor({ id, value, onChange, definition, tags }: { id: string; value: unknown; onChange: (next: Record<string, unknown> | undefined) => void; definition: FormDefinition; tags: MergeTag[] }) {
  const pretty = (v: unknown) => (v && typeof v === 'object' ? JSON.stringify(v, null, 2) : '');
  // The text as typed, valid or not (keyed per step by the step editor)
  const [text, setText] = useState(() => pretty(value));
  const problems = text.trim() ? validateJsonTemplate(text) : [];
  const edit = (next: string) => {
    setText(next);
    if (!next.trim()) return onChange(undefined);
    if (validateJsonTemplate(next).length === 0) onChange(JSON.parse(next) as Record<string, unknown>);
  };
  return (
    <div className="space-y-1.5">
      <div className="flex items-end justify-between gap-2">
        <label htmlFor={id} className="text-sm font-medium">
          Body (JSON)
        </label>
        <MergeTagPicker definition={definition} tags={tags} label="Insert a variable into the body" onInsert={(tag) => edit(`${text}"${tag}"`)} />
      </div>
      <Textarea
        id={id}
        className="font-mono text-xs"
        rows={8}
        spellCheck={false}
        value={text}
        onChange={(e) => edit(e.target.value)}
        placeholder={'{\n  "name": "{name}",\n  "guests": "{guests}"\n}'}
        aria-invalid={problems.length ? true : undefined}
        aria-describedby={`${id}-help`}
      />
      <p id={`${id}-help`} className={problems.length ? 'text-xs font-medium text-destructive' : 'text-xs text-muted-foreground'}>
        {problems[0] ?? 'Leave empty to send the standard event. Put variables in quotes; a value that is only a variable keeps its type (a number stays a number).'}
      </p>
    </div>
  );
}
