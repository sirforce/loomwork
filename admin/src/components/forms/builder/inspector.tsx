'use client';

/**
 * The property inspector: General, Options, Validation, Logic and Advanced tabs
 * for a field, plus editors for a page (title and jump rules), an ending, and
 * the form itself when nothing is selected.
 */
import { useEffect, useMemo, useState } from 'react';
import { ArrowDown, ArrowUp, BookmarkPlus, ClipboardPaste, Plus, Trash2, AlertTriangle, GitBranch, Keyboard } from 'lucide-react';
import { ADDRESS_PARTS, endingButtonProblems, formulaRefs, parseFormula, type Ending, type Field, type FieldType, type FormDefinition, type Option } from '@loomwork-cms/forms';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Switch } from '@/components/ui/switch';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { toast } from '@/components/ui/toaster';
import { hasPages, pageOfField, pagesOf, type BuilderAction } from '@/lib/forms/builder-state';
import { CHOICE_TYPES, DISPLAY_ONLY, FIELD_TYPES, NUMERIC_TYPES, TEXT_TYPES, WIDTHS, keyFromLabel, typeInfo } from '@/lib/forms/fields';
import { ConditionBuilder } from '../condition-builder';
import { TemplateInput } from '../merge-tag-picker';
import { FieldRow, Kbd, NativeSelect, Textarea } from '../ui';
import { EndingContentEditor } from './ending-content-editor';
import { EndingPagePicker, endingPageDetail, useEndingPages } from './ending-page-picker';
import { EndingView, sampleAnswers } from './ending-view';
import { fieldIcon } from './field-icons';
import { savePreset } from './palette';
import { cn } from '@/lib/utils';

/** Field as edited in the builder (`prefill` comes from @loomwork-cms/forms). */
type BuilderField = Field;

interface FieldProps {
  field: BuilderField;
  definition: FormDefinition;
  dispatch: (a: BuilderAction) => void;
  problems?: string[] | undefined;
}

const num = (v: string): number | undefined => (v.trim() === '' || Number.isNaN(Number(v)) ? undefined : Number(v));
const NAME_PARTS = ['prefix', 'first', 'middle', 'last', 'suffix'];

export function FieldInspector({ field: f, definition, dispatch, problems }: FieldProps) {
  const update = (patch: Partial<BuilderField>, coalesce = false) => dispatch({ type: 'updateField', key: f.key, patch, coalesce });
  const Icon = fieldIcon(f.type);
  const isChoice = CHOICE_TYPES.has(f.type);
  const isDisplay = DISPLAY_ONLY.has(f.type);
  const hasValidation = !isDisplay && !['hidden', 'calculation', 'file', 'consent', 'yes_no', 'name', 'address'].includes(f.type);
  const [tab, setTab] = useState('general');
  useEffect(() => setTab('general'), [f.key]);

  return (
    <div className="flex h-full flex-col">
      <div className="flex items-center gap-2 border-b px-4 py-3">
        <span className="flex h-8 w-8 items-center justify-center rounded bg-accent text-accent-foreground">
          <Icon className="h-4 w-4" />
        </span>
        <div className="min-w-0 flex-1">
          <h2 className="truncate text-sm font-semibold">{f.label || typeInfo(f.type).label}</h2>
          <p className="text-xs text-muted-foreground">{typeInfo(f.type).label}</p>
        </div>
        <Button type="button" variant="ghost" size="icon" className="h-10 w-10" aria-label="Delete field" onClick={() => dispatch({ type: 'removeField', key: f.key })}>
          <Trash2 className="h-4 w-4" />
        </Button>
      </div>
      {problems?.length ? (
        <div role="alert" className="mx-4 mt-3 rounded-md border border-destructive/40 bg-destructive/5 p-2 text-xs text-destructive">
          {problems.map((p) => (
            <p key={p} className="flex gap-1">
              <AlertTriangle className="mt-0.5 h-3 w-3 shrink-0" /> {p}
            </p>
          ))}
        </div>
      ) : null}
      <Tabs value={tab} onValueChange={setTab} className="flex min-h-0 flex-1 flex-col">
        <TabsList className="mx-4 mt-3 grid h-auto grid-cols-5 p-1" aria-label="Field properties">
          <TabsTrigger value="general" className="h-9 px-1 text-xs">General</TabsTrigger>
          <TabsTrigger value="options" className="h-9 px-1 text-xs" disabled={!isChoice}>Options</TabsTrigger>
          <TabsTrigger value="validation" className="h-9 px-1 text-xs" disabled={!hasValidation}>Rules</TabsTrigger>
          <TabsTrigger value="logic" className="h-9 px-1 text-xs">
            Logic{f.show_if ? ' •' : ''}
          </TabsTrigger>
          <TabsTrigger value="advanced" className="h-9 px-1 text-xs">Advanced</TabsTrigger>
        </TabsList>
        <div className="min-h-0 flex-1 overflow-y-auto px-4 pb-6">
          <TabsContent value="general" className="space-y-4">
            <GeneralTab field={f} definition={definition} update={update} dispatch={dispatch} />
          </TabsContent>
          <TabsContent value="options">{isChoice && <OptionsTab field={f} update={update} />}</TabsContent>
          <TabsContent value="validation" className="space-y-4">
            {hasValidation && <ValidationTab field={f} update={update} />}
          </TabsContent>
          <TabsContent value="logic" className="space-y-3">
            <p className="text-sm text-muted-foreground">Show this field only when the conditions are met. Hidden fields are skipped and their answers dropped.</p>
            <ConditionBuilder
              value={f.show_if}
              onChange={(c) => update({ show_if: c })}
              definition={definition}
              exclude={f.key}
              idPrefix={`logic-${f.key}`}
              addLabel="Show this field only when…"
              lead="Show when"
            />
          </TabsContent>
          <TabsContent value="advanced" className="space-y-4">
            <AdvancedTab field={f} definition={definition} update={update} dispatch={dispatch} />
          </TabsContent>
        </div>
      </Tabs>
    </div>
  );
}

function GeneralTab({ field: f, definition, update, dispatch }: { field: BuilderField; definition: FormDefinition; update: (p: Partial<BuilderField>, c?: boolean) => void; dispatch: (a: BuilderAction) => void }) {
  const id = (s: string) => `insp-${f.key}-${s}`;
  const isDisplay = DISPLAY_ONLY.has(f.type);
  const page = pageOfField(definition, f.key);
  const pages = pagesOf(definition);
  return (
    <>
      <FieldRow id={id('label')} label={isDisplay ? 'Title' : 'Question'}>
        <Input value={f.label ?? ''} onChange={(e) => update({ label: e.target.value }, true)} maxLength={255} />
      </FieldRow>
      {(f.type === 'statement' || f.type === 'section' || f.type === 'heading') && (
        <FieldRow id={id('text')} label="Text">
          <Textarea value={f.text ?? ''} onChange={(e) => update({ text: e.target.value || undefined }, true)} rows={4} />
        </FieldRow>
      )}
      {!isDisplay && f.type !== 'hidden' && (
        <FieldRow id={id('help')} label="Help text" help="Shown under the question.">
          <Input value={f.help ?? ''} onChange={(e) => update({ help: e.target.value || undefined }, true)} maxLength={500} />
        </FieldRow>
      )}
      {(TEXT_TYPES.has(f.type) || f.type === 'number' || f.type === 'dropdown') && (
        <FieldRow id={id('placeholder')} label="Placeholder">
          <Input value={f.placeholder ?? ''} onChange={(e) => update({ placeholder: e.target.value || undefined }, true)} maxLength={200} />
        </FieldRow>
      )}
      {!isDisplay && !['hidden', 'calculation'].includes(f.type) && (
        <label className="flex min-h-[44px] items-center justify-between gap-3 rounded-md border px-3">
          <span className="text-sm font-medium">Required</span>
          <Switch checked={f.required === true} onCheckedChange={(v) => update({ required: v || undefined })} aria-label="Required" />
        </label>
      )}
      {f.type !== 'hidden' && !f.admin_only && (
        <fieldset>
          <legend className="mb-1.5 text-sm font-medium">Width</legend>
          <div className="grid grid-cols-6 gap-1" role="radiogroup" aria-label="Width">
            {WIDTHS.map((w) => (
              <button
                key={w.id}
                type="button"
                role="radio"
                aria-checked={(f.width ?? 'full') === w.id}
                onClick={() => dispatch({ type: 'setWidth', key: f.key, width: w.id })}
                className={cn('h-10 rounded-md border text-xs font-medium hover:bg-accent', (f.width ?? 'full') === w.id && 'border-primary bg-accent text-accent-foreground')}
              >
                {w.label}
              </button>
            ))}
          </div>
        </fieldset>
      )}
      {hasPages(definition) && page && !f.admin_only && f.type !== 'hidden' && (
        <FieldRow id={id('page')} label="Page" help="Moves the field to the end of another page.">
          <NativeSelect value={page} onChange={(e) => dispatch({ type: 'moveField', key: f.key, page: e.target.value, index: Number.MAX_SAFE_INTEGER })}>
            {pages.map((p, i) => (
              <option key={p.id} value={p.id}>
                {i + 1}. {p.title || p.id}
              </option>
            ))}
          </NativeSelect>
        </FieldRow>
      )}
      <TypeSpecific field={f} definition={definition} update={update} />
    </>
  );
}

function TypeSpecific({ field: f, definition, update }: { field: BuilderField; definition: FormDefinition; update: (p: Partial<BuilderField>, c?: boolean) => void }) {
  const id = (s: string) => `insp-${f.key}-${s}`;
  switch (f.type) {
    case 'rating':
      return (
        <FieldRow id={id('max')} label="Number of stars">
          <NativeSelect value={String(f.max ?? 5)} onChange={(e) => update({ max: Number(e.target.value) })}>
            {[3, 4, 5, 6, 7, 8, 9, 10].map((n) => (
              <option key={n}>{n}</option>
            ))}
          </NativeSelect>
        </FieldRow>
      );
    case 'scale':
    case 'nps':
      return (
        <div className="space-y-3">
          {f.type === 'scale' && (
            <div className="grid grid-cols-2 gap-2">
              <FieldRow id={id('min')} label="From">
                <Input type="number" inputMode="numeric" value={f.min ?? 1} onChange={(e) => update({ min: num(e.target.value) })} />
              </FieldRow>
              <FieldRow id={id('max')} label="To">
                <Input type="number" inputMode="numeric" value={f.max ?? 10} onChange={(e) => update({ max: num(e.target.value) })} />
              </FieldRow>
            </div>
          )}
          <div className="grid grid-cols-2 gap-2">
            <FieldRow id={id('lmin')} label="Low label">
              <Input value={f.labels?.min ?? ''} onChange={(e) => update({ labels: { ...f.labels, min: e.target.value || undefined } }, true)} />
            </FieldRow>
            <FieldRow id={id('lmax')} label="High label">
              <Input value={f.labels?.max ?? ''} onChange={(e) => update({ labels: { ...f.labels, max: e.target.value || undefined } }, true)} />
            </FieldRow>
          </div>
        </div>
      );
    case 'calculation':
      return <FormulaEditor field={f} definition={definition} update={update} />;
    case 'file':
      return (
        <fieldset className="space-y-1.5">
          <legend className="text-sm font-medium">Accepted files</legend>
          {[
            ['image/*', 'Images'],
            ['application/pdf', 'PDF'],
          ].map(([mime, label]) => (
            <label key={mime} className="flex min-h-[36px] items-center gap-2 text-sm">
              <input
                type="checkbox"
                className="h-4 w-4 accent-primary"
                checked={(f.accept ?? []).includes(mime!)}
                onChange={(e) => update({ accept: e.target.checked ? [...(f.accept ?? []), mime!] : (f.accept ?? []).filter((x) => x !== mime) })}
              />
              {label}
            </label>
          ))}
          <p className="text-xs text-muted-foreground">Up to 10 MB per file.</p>
        </fieldset>
      );
    case 'name':
    case 'address': {
      const all = f.type === 'name' ? NAME_PARTS : ADDRESS_PARTS;
      const chosen = f.parts ?? (f.type === 'name' ? ['first', 'last'] : ADDRESS_PARTS);
      return (
        <fieldset className="space-y-1">
          <legend className="mb-1 text-sm font-medium">Parts to ask for</legend>
          {all.map((p) => (
            <label key={p} className="flex min-h-[36px] items-center gap-2 text-sm">
              <input
                type="checkbox"
                className="h-4 w-4 accent-primary"
                checked={chosen.includes(p)}
                disabled={f.type === 'name' && (p === 'first' || p === 'last')}
                onChange={(e) => update({ parts: all.filter((x) => (x === p ? e.target.checked : chosen.includes(x))) })}
              />
              {p.replace(/_/g, ' ').replace(/^\w/, (c) => c.toUpperCase())}
            </label>
          ))}
        </fieldset>
      );
    }
    case 'hidden':
      return (
        <div className="space-y-3">
          <label className="flex min-h-[44px] items-center justify-between gap-3 rounded-md border px-3">
            <span className="text-sm">
              Fill from the URL <code className="text-xs">?{f.key}=</code>
            </span>
            <Switch checked={f.source === 'query'} onCheckedChange={(v) => update({ source: v ? 'query' : undefined })} aria-label="Fill from the query string" />
          </label>
          <FieldRow id={id('hdefault')} label="Default value">
            <Input value={String(f.default ?? '')} onChange={(e) => update({ default: e.target.value || undefined }, true)} />
          </FieldRow>
        </div>
      );
    default:
      return null;
  }
}

function FormulaEditor({ field: f, definition, update }: { field: BuilderField; definition: FormDefinition; update: (p: Partial<BuilderField>, c?: boolean) => void }) {
  const numeric = definition.fields.filter((x) => x.key !== f.key && (NUMERIC_TYPES.has(x.type) || CHOICE_TYPES.has(x.type)));
  let error: string | undefined;
  try {
    parseFormula(f.formula ?? '');
    const unknown = formulaRefs(f.formula ?? '').filter((r) => !definition.fields.some((x) => x.key === r));
    if (unknown.length) error = `Unknown field: ${unknown.join(', ')}`;
  } catch (e) {
    error = (e as Error).message;
  }
  return (
    <div className="space-y-3">
      <FieldRow id={`insp-${f.key}-formula`} label="Formula" help="Arithmetic over other fields, e.g. round({guests} * 45 + {extras}, 0)" error={error}>
        <Input className="font-mono" value={f.formula ?? ''} onChange={(e) => update({ formula: e.target.value }, true)} />
      </FieldRow>
      {numeric.length > 0 && (
        <div className="flex flex-wrap gap-1" aria-label="Insert a field">
          {numeric.map((x) => (
            <button key={x.key} type="button" className="rounded-full border px-2 py-1 font-mono text-xs hover:bg-accent" onClick={() => update({ formula: `${f.formula ?? ''} {${x.key}}`.trim() })}>
              {`{${x.key}}`}
            </button>
          ))}
        </div>
      )}
      <FieldRow id={`insp-${f.key}-decimals`} label="Decimal places">
        <Input type="number" inputMode="numeric" min={0} max={6} value={f.decimals ?? 2} onChange={(e) => update({ decimals: num(e.target.value) })} />
      </FieldRow>
    </div>
  );
}

export function parseBulkOptions(text: string, existing: Option[] = []): Option[] {
  const taken = new Set<string>();
  const out: Option[] = [];
  for (const line of text.split('\n')) {
    const raw = line.trim();
    if (!raw) continue;
    const [label, value, score] = raw.split('|').map((s) => s.trim());
    let v = value || keyFromLabel(label!, []).replace(/^field_?/, '') || `option_${out.length + 1}`;
    for (let i = 2; taken.has(v); i++) v = `${value || keyFromLabel(label!, [])}_${i}`;
    taken.add(v);
    const prev = existing.find((o) => o.value === v);
    const s = score !== undefined && score !== '' && !Number.isNaN(Number(score)) ? Number(score) : prev?.score;
    out.push({ value: v, label: label!, ...(s !== undefined && { score: s }) });
  }
  return out;
}

function OptionsTab({ field: f, update }: { field: BuilderField; update: (p: Partial<BuilderField>, c?: boolean) => void }) {
  const options = f.options ?? [];
  const [bulk, setBulk] = useState<string | null>(null);
  const set = (i: number, patch: Partial<Option>) => update({ options: options.map((o, j) => (i === j ? { ...o, ...patch } : o)) }, true);
  const move = (i: number, d: number) => {
    const next = options.slice();
    const [o] = next.splice(i, 1);
    next.splice(i + d, 0, o!);
    update({ options: next });
  };
  const dupes = new Set(options.map((o) => o.value).filter((v, i, a) => a.indexOf(v) !== i));

  if (bulk !== null) {
    return (
      <div className="space-y-3 pt-1">
        <FieldRow id={`bulk-${f.key}`} label="One option per line" help="Label, or Label | value | score">
          <Textarea value={bulk} onChange={(e) => setBulk(e.target.value)} rows={10} className="font-mono text-xs" />
        </FieldRow>
        <div className="flex gap-2">
          <Button
            type="button"
            className="h-10"
            onClick={() => {
              update({ options: parseBulkOptions(bulk, options) });
              setBulk(null);
            }}
          >
            Apply
          </Button>
          <Button type="button" variant="outline" className="h-10" onClick={() => setBulk(null)}>
            Cancel
          </Button>
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-2 pt-1">
      <div className="grid grid-cols-[1fr_5.5rem_3.5rem_auto] gap-1 px-1 text-[11px] font-medium uppercase tracking-wide text-muted-foreground">
        <span>Label</span>
        <span>Value</span>
        <span>Score</span>
        <span className="sr-only">Actions</span>
      </div>
      <ol className="space-y-1.5" aria-label="Options">
        {options.map((o, i) => (
          <li key={i} className="grid grid-cols-[1fr_5.5rem_3.5rem_auto] items-center gap-1">
            <Input aria-label={`Option ${i + 1} label`} value={o.label} onChange={(e) => set(i, { label: e.target.value })} className="h-9" />
            <Input aria-label={`Option ${i + 1} value`} value={o.value} onChange={(e) => set(i, { value: e.target.value })} className={cn('h-9 font-mono text-xs', dupes.has(o.value) && 'border-destructive')} aria-invalid={dupes.has(o.value) || undefined} />
            <Input aria-label={`Option ${i + 1} score`} type="number" inputMode="numeric" value={o.score ?? ''} onChange={(e) => set(i, { score: num(e.target.value) })} className="h-9 px-2" />
            <div className="flex">
              <button type="button" className="flex h-9 w-7 items-center justify-center rounded text-muted-foreground hover:bg-accent disabled:opacity-30" aria-label={`Move option ${i + 1} up`} disabled={i === 0} onClick={() => move(i, -1)}>
                <ArrowUp className="h-3.5 w-3.5" />
              </button>
              <button type="button" className="flex h-9 w-7 items-center justify-center rounded text-muted-foreground hover:bg-accent disabled:opacity-30" aria-label={`Move option ${i + 1} down`} disabled={i === options.length - 1} onClick={() => move(i, 1)}>
                <ArrowDown className="h-3.5 w-3.5" />
              </button>
              <button type="button" className="flex h-9 w-7 items-center justify-center rounded text-muted-foreground hover:bg-accent hover:text-destructive" aria-label={`Remove option ${i + 1}`} onClick={() => update({ options: options.filter((_, j) => j !== i) })}>
                <Trash2 className="h-3.5 w-3.5" />
              </button>
            </div>
          </li>
        ))}
      </ol>
      {dupes.size > 0 && <p className="text-xs text-destructive">Option values must be unique.</p>}
      <div className="flex flex-wrap gap-2 pt-1">
        <Button
          type="button"
          variant="outline"
          size="sm"
          className="h-10"
          onClick={() => {
            const n = options.length + 1;
            let v = `option_${n}`;
            for (let i = n + 1; options.some((o) => o.value === v); i++) v = `option_${i}`;
            update({ options: [...options, { value: v, label: `Option ${n}` }] });
          }}
        >
          <Plus className="mr-1 h-4 w-4" /> Option
        </Button>
        <Button type="button" variant="outline" size="sm" className="h-10" onClick={() => setBulk(options.map((o) => [o.label, o.value, o.score ?? ''].join(' | ').replace(/ \| $/, '')).join('\n'))}>
          <ClipboardPaste className="mr-1 h-4 w-4" /> Bulk edit
        </Button>
      </div>
      <p className="text-xs text-muted-foreground">Scores add up into {'{score}'}, which conditions, endings and the pipeline can use.</p>
    </div>
  );
}

function ValidationTab({ field: f, update }: { field: BuilderField; update: (p: Partial<BuilderField>, c?: boolean) => void }) {
  const v = f.validation ?? {};
  const setV = (patch: Partial<NonNullable<Field['validation']>>) => {
    const next = { ...v, ...patch };
    for (const k of Object.keys(next) as Array<keyof typeof next>) if (next[k] === undefined) delete next[k];
    update({ validation: Object.keys(next).length ? next : undefined }, true);
  };
  const id = (s: string) => `val-${f.key}-${s}`;
  let patternError: string | undefined;
  if (v.pattern) {
    try {
      new RegExp(v.pattern);
    } catch {
      patternError = 'Not a valid regular expression';
    }
  }
  return (
    <div className="space-y-4 pt-1">
      {TEXT_TYPES.has(f.type) && (
        <>
          <div className="grid grid-cols-2 gap-2">
            <FieldRow id={id('minl')} label="Min length">
              <Input type="number" inputMode="numeric" min={0} value={v.min_length ?? ''} onChange={(e) => setV({ min_length: num(e.target.value) })} />
            </FieldRow>
            <FieldRow id={id('maxl')} label="Max length">
              <Input type="number" inputMode="numeric" min={1} value={v.max_length ?? ''} onChange={(e) => setV({ max_length: num(e.target.value) })} />
            </FieldRow>
          </div>
          <FieldRow id={id('pattern')} label="Pattern" help="A regular expression the answer must match." error={patternError}>
            <Input className="font-mono" value={v.pattern ?? ''} onChange={(e) => setV({ pattern: e.target.value || undefined })} maxLength={200} />
          </FieldRow>
        </>
      )}
      {f.type === 'number' && (
        <>
          <div className="grid grid-cols-2 gap-2">
            <FieldRow id={id('min')} label="Minimum">
              <Input type="number" inputMode="decimal" value={v.min ?? ''} onChange={(e) => setV({ min: num(e.target.value) })} />
            </FieldRow>
            <FieldRow id={id('max')} label="Maximum">
              <Input type="number" inputMode="decimal" value={v.max ?? ''} onChange={(e) => setV({ max: num(e.target.value) })} />
            </FieldRow>
          </div>
          <label className="flex min-h-[44px] items-center justify-between gap-3 rounded-md border px-3">
            <span className="text-sm">Add the answer to the score</span>
            <Switch checked={f.score === 'value'} onCheckedChange={(on) => update({ score: on ? 'value' : undefined })} aria-label="Add the answer to the score" />
          </label>
        </>
      )}
      {f.type === 'multi_choice' && (
        <div className="grid grid-cols-2 gap-2">
          <FieldRow id={id('minc')} label="Choose at least">
            <Input type="number" inputMode="numeric" min={0} value={v.min_choices ?? ''} onChange={(e) => setV({ min_choices: num(e.target.value) })} />
          </FieldRow>
          <FieldRow id={id('maxc')} label="Choose at most">
            <Input type="number" inputMode="numeric" min={1} value={v.max_choices ?? ''} onChange={(e) => setV({ max_choices: num(e.target.value) })} />
          </FieldRow>
        </div>
      )}
      {(f.type === 'single_choice' || f.type === 'dropdown' || f.type === 'date' || f.type === 'time' || f.type === 'rating' || f.type === 'nps' || f.type === 'scale') && (
        <p className="text-sm text-muted-foreground">Answers are checked against the field’s own options or range. Make it required on the General tab.</p>
      )}
    </div>
  );
}

function AdvancedTab({ field: f, definition, update, dispatch }: { field: BuilderField; definition: FormDefinition; update: (p: Partial<BuilderField>, c?: boolean) => void; dispatch: (a: BuilderAction) => void }) {
  const [key, setKey] = useState(f.key);
  useEffect(() => setKey(f.key), [f.key]);
  const keyError =
    key === f.key ? undefined : !/^[a-z][a-z0-9_]{0,39}$/.test(key) ? 'Start with a letter; use a-z, 0-9 and _ (40 max)' : definition.fields.some((x) => x.key === key) ? 'Another field uses this key' : undefined;
  const commit = () => {
    if (key !== f.key && !keyError) dispatch({ type: 'renameField', from: f.key, to: key });
  };
  const canDefault = !DISPLAY_ONLY.has(f.type) && !['file', 'calculation', 'hidden', 'name', 'address'].includes(f.type);
  const changeType = (type: FieldType) => {
    const patch: Partial<BuilderField> = { type };
    if (CHOICE_TYPES.has(type) && !f.options?.length) patch.options = [{ value: 'option_1', label: 'Option 1' }, { value: 'option_2', label: 'Option 2' }];
    update(patch);
  };
  return (
    <div className="space-y-4 pt-1">
      <FieldRow id={`adv-${f.key}-key`} label="Key" help="Answers are stored under this key; merge tags and the API use it. Renaming updates logic and formulas." error={keyError}>
        <Input
          className="font-mono"
          value={key}
          onChange={(e) => setKey(e.target.value)}
          onBlur={commit}
          onKeyDown={(e) => {
            if (e.key === 'Enter') {
              e.preventDefault();
              commit();
            }
            if (e.key === 'Escape') setKey(f.key);
          }}
          maxLength={40}
          autoCapitalize="off"
          spellCheck={false}
        />
      </FieldRow>
      <FieldRow id={`adv-${f.key}-type`} label="Field type">
        <NativeSelect value={f.type} onChange={(e) => changeType(e.target.value as FieldType)}>
          {FIELD_TYPES.map((t) => (
            <option key={t.type} value={t.type}>
              {t.label}
            </option>
          ))}
        </NativeSelect>
      </FieldRow>
      {canDefault && (
        <FieldRow id={`adv-${f.key}-default`} label="Default value" help={CHOICE_TYPES.has(f.type) ? 'An option value.' : undefined}>
          <Input value={f.default === undefined ? '' : String(f.default)} onChange={(e) => update({ default: e.target.value === '' ? undefined : e.target.value }, true)} />
        </FieldRow>
      )}
      {canDefault && (
        <label className="flex min-h-[44px] items-center justify-between gap-3 rounded-md border px-3">
          <span className="text-sm">
            Prefill from the URL <code className="text-xs">?{f.key}=</code>
          </span>
          <Switch checked={f.prefill === true} onCheckedChange={(on) => update({ prefill: on || undefined })} aria-label="Prefill from the query string" />
        </label>
      )}
      {f.type !== 'hidden' && (
        <label className="flex min-h-[44px] items-center justify-between gap-3 rounded-md border px-3">
          <span className="text-sm">
            Admin only
            <span className="block text-xs text-muted-foreground">Internal notes in the inbox; never shown on sites.</span>
          </span>
          <Switch checked={f.admin_only === true} onCheckedChange={(on) => update({ admin_only: on || undefined })} aria-label="Admin only" />
        </label>
      )}
      <Button
        type="button"
        variant="outline"
        className="h-10 w-full"
        onClick={() => {
          const name = window.prompt('Preset name', f.label || f.key);
          if (name) {
            const { show_if: _s, ...field } = f;
            void _s;
            savePreset({ name, field });
            toast.success(`Saved preset "${name}"`);
          }
        }}
      >
        <BookmarkPlus className="mr-2 h-4 w-4" /> Save as preset
      </Button>
    </div>
  );
}

// ---------------------------------------------------------------------------

export function StepInspector({ id, definition, dispatch, problems }: { id: string; definition: FormDefinition; dispatch: (a: BuilderAction) => void; problems?: string[] | undefined }) {
  const step = definition.steps?.find((s) => s.id === id);
  const [newId, setNewId] = useState(id);
  useEffect(() => setNewId(id), [id]);
  if (!step) return null;
  const steps = definition.steps!;
  const index = steps.indexOf(step);
  const targets = [
    ...steps.slice(index + 1).map((s) => ({ id: s.id, label: `Page: ${s.title || s.id}` })),
    ...(definition.endings ?? []).map((e) => ({ id: e.id, label: `Ending: ${e.title || e.id}` })),
  ];
  const rules = step.next ?? [];
  const setRules = (next: typeof rules) => dispatch({ type: 'updateStep', id, patch: { next: next.length ? next : undefined } });
  return (
    <div className="space-y-4 p-4">
      <div className="flex items-center gap-2">
        <h2 className="flex-1 text-sm font-semibold">Page {index + 1}</h2>
        <Button type="button" variant="ghost" size="icon" className="h-10 w-10" aria-label="Delete page" onClick={() => dispatch({ type: 'removeStep', id })}>
          <Trash2 className="h-4 w-4" />
        </Button>
      </div>
      {problems?.length ? (
        <div role="alert" className="rounded-md border border-destructive/40 bg-destructive/5 p-2 text-xs text-destructive">
          {problems.map((p) => (
            <p key={p}>{p}</p>
          ))}
        </div>
      ) : null}
      <FieldRow id={`step-${id}-title`} label="Title">
        <Input value={step.title ?? ''} onChange={(e) => dispatch({ type: 'updateStep', id, patch: { title: e.target.value || undefined }, coalesce: true })} maxLength={100} />
      </FieldRow>
      <FieldRow id={`step-${id}-desc`} label="Description">
        <Textarea value={step.description ?? ''} rows={3} onChange={(e) => dispatch({ type: 'updateStep', id, patch: { description: e.target.value || undefined }, coalesce: true })} />
      </FieldRow>
      <FieldRow id={`step-${id}-id`} label="Page id" help="Used by jump rules and the API.">
        <Input
          className="font-mono"
          value={newId}
          onChange={(e) => setNewId(e.target.value)}
          onBlur={() => newId !== id && dispatch({ type: 'renameStep', from: id, to: newId })}
          onKeyDown={(e) => e.key === 'Enter' && newId !== id && dispatch({ type: 'renameStep', from: id, to: newId })}
        />
      </FieldRow>
      <section aria-labelledby={`jumps-${id}`} className="space-y-3">
        <h3 id={`jumps-${id}`} className="flex items-center gap-2 text-sm font-semibold">
          <GitBranch className="h-4 w-4 text-primary" /> Jump rules
        </h3>
        <p className="text-xs text-muted-foreground">Tried in order after this page; the first match jumps forward. Otherwise respondents continue to the next page.</p>
        {rules.map((r, i) => (
          <div key={i} className="space-y-2 rounded-md border p-3">
            <ConditionBuilder
              value={r.when}
              onChange={(c) => (c ? setRules(rules.map((x, j) => (j === i ? { ...x, when: c } : x))) : setRules(rules.filter((_, j) => j !== i)))}
              definition={definition}
              idPrefix={`jump-${id}-${i}`}
              lead="If"
            />
            <FieldRow id={`jump-${id}-${i}-goto`} label="Then go to">
              <NativeSelect value={r.goto} onChange={(e) => setRules(rules.map((x, j) => (j === i ? { ...x, goto: e.target.value } : x)))}>
                {!targets.some((t) => t.id === r.goto) && <option value={r.goto}>{r.goto} (missing)</option>}
                {targets.map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.label}
                  </option>
                ))}
              </NativeSelect>
            </FieldRow>
          </div>
        ))}
        <Button
          type="button"
          variant="outline"
          className="h-10 w-full"
          disabled={!targets.length || !definition.fields.length}
          onClick={() => {
            const f = definition.fields.find((x) => !DISPLAY_ONLY.has(x.type));
            if (!f) return;
            setRules([...rules, { when: { all: [{ field: f.key, op: 'not_empty' }] }, goto: targets[0]!.id }]);
          }}
        >
          <Plus className="mr-1 h-4 w-4" /> Add jump rule
        </Button>
      </section>
    </div>
  );
}

const NOT_SHOWN = 'Not shown: the respondent is sent to the address above.';
const ON_PAGE = 'Shown at the top of that page, once.';

type AfterSending = 'here' | 'page' | 'url';
const AFTER_SENDING: Array<{ id: AfterSending; title: string; text: string }> = [
  { id: 'here', title: 'Show this ending here', text: 'In place of the form.' },
  { id: 'page', title: 'Go to a page of this site', text: 'The ending is shown at the top of that page, once.' },
  { id: 'url', title: 'Go to another address', text: 'The respondent leaves and sees no ending.' },
];

export function EndingInspector({ id, definition, dispatch, problems }: { id: string; definition: FormDefinition; dispatch: (a: BuilderAction) => void; problems?: string[] | undefined }) {
  const ending = definition.endings?.find((e) => e.id === id);
  // Sample values for the preview (spec 080): an answer for every question
  const sample = useMemo(() => ({ answers: sampleAnswers(definition), hidden: {}, score: 0, formName: 'Your form' }), [definition]);
  // What was chosen under "After sending" before there is a page or an address to store (per ending)
  const [picked, setPicked] = useState<{ id: string; mode: AfterSending } | null>(null);
  // What is stored says which choice it is; with nothing stored, the choice made here
  const after: AfterSending = ending?.redirect_url !== undefined ? 'url' : ending?.page !== undefined ? 'page' : picked?.id === id ? picked.mode : 'here';
  const pages = useEndingPages(after === 'page');
  if (!ending) return null;
  const set = (patch: Partial<Omit<Ending, 'id'>>, coalesce = true) => dispatch({ type: 'updateEnding', id, patch, coalesce });
  // Switching clears what belonged to the other choice, as one step that undo brings back
  const choose = (mode: AfterSending) => {
    if (mode === after) return;
    setPicked({ id, mode });
    if (ending.page !== undefined || ending.redirect_url !== undefined) set({ page: undefined, redirect_url: undefined }, false);
  };
  const pageDetail = ending.page === undefined ? null : endingPageDetail(ending.page);
  const pageTitle = pages.options?.find((o) => o.value === ending.page)?.title;
  const urlError = ending.redirect_url && !/^https?:\/\/[^\s]+$/i.test(ending.redirect_url) ? 'Use an http(s) URL' : undefined;
  const redirects = Boolean(ending.redirect_url);
  const button = ending.button;
  // Both parts empty: no button. One part filled: a button with a problem, said below, until the other is filled.
  const setButton = (patch: Partial<NonNullable<Ending['button']>>) => {
    const next = { label: button?.label ?? '', url: button?.url ?? '', ...patch };
    set({ button: next.label || next.url ? next : undefined });
  };
  const buttonProblems = button ? endingButtonProblems(button) : [];
  const labelError = buttonProblems.some((p) => p.startsWith('button label must be 1')) ? 'A button needs a label of 1 to 60 characters' : buttonProblems.some((p) => p.startsWith('button label')) ? 'Use one line of plain text' : undefined;
  const buttonUrlError = buttonProblems.some((p) => p.includes('at most 2,000')) ? 'Use at most 2,000 characters' : buttonProblems.some((p) => p.includes('not in its scheme or host')) ? 'A merge tag can only be in the path or the query, not in the host' : buttonProblems.some((p) => p.startsWith('button url')) ? 'Use an http(s) URL or a path that starts with one /' : undefined;
  // Said next to the control it is about, so not again in the list above
  const other = (problems ?? []).filter((p) => !p.startsWith('body: ') && !p.startsWith('button ') && !p.startsWith('page must be'));
  return (
    <div className="space-y-4 p-4">
      <div className="flex items-center gap-2">
        <h2 className="flex-1 text-sm font-semibold">Ending</h2>
        <Button type="button" variant="ghost" size="icon" className="h-11 w-11" aria-label="Delete ending" onClick={() => dispatch({ type: 'removeEnding', id })}>
          <Trash2 className="h-4 w-4" />
        </Button>
      </div>
      {other.length ? (
        <div role="alert" className="rounded-md border border-destructive/40 bg-destructive/5 p-2 text-xs text-destructive">
          {other.map((p) => (
            <p key={p}>{p}</p>
          ))}
        </div>
      ) : null}
      <fieldset className="space-y-2">
        <legend className="mb-2 text-sm font-semibold">After sending</legend>
        <div className="grid gap-2" role="radiogroup" aria-label="After sending">
          {AFTER_SENDING.map((o) => (
            <button
              key={o.id}
              type="button"
              role="radio"
              aria-checked={after === o.id}
              onClick={() => choose(o.id)}
              className={cn('min-h-[44px] rounded-lg border px-3 py-2 text-left hover:bg-accent', after === o.id && 'border-primary bg-accent')}
            >
              <span className="block text-sm font-medium">{o.title}</span>
              <span className="block text-xs text-muted-foreground">{o.text}</span>
            </button>
          ))}
        </div>
        {after === 'page' && <EndingPagePicker id={`end-${id}-page`} value={ending.page} onChange={(page) => set({ page, redirect_url: undefined }, false)} pages={pages} />}
        {after === 'url' && (
          <FieldRow id={`end-${id}-url`} label="Redirect to" help="The respondent leaves for this address and sees no title, content or button. Merge tags are URL-encoded here." error={urlError}>
            <Input type="url" inputMode="url" value={ending.redirect_url ?? ''} onChange={(e) => set({ redirect_url: e.target.value || undefined, page: undefined })} placeholder="https://example.com/thanks" className="h-11" />
          </FieldRow>
        )}
      </fieldset>
      <TemplateInput id={`end-${id}-title`} label="Title" value={ending.title ?? ''} onChange={(v) => set({ title: v || undefined })} definition={definition} {...(after === 'page' && { help: ON_PAGE })} />
      <div className="space-y-1.5">
        {/* One editor per ending: its undo history and its link box belong to that ending */}
        <EndingContentEditor key={id} id={`end-${id}-body`} value={ending.body ?? ''} onChange={(html) => set({ body: html || undefined })} definition={definition} />
        <p className="text-xs text-muted-foreground">{redirects ? NOT_SHOWN : after === 'page' ? ON_PAGE : 'Shown under the title, in place of the plain-text message. Merge tags are filled in with what the respondent answered.'}</p>
      </div>
      <TemplateInput
        id={`end-${id}-msg`}
        label="Plain-text message"
        value={ending.message ?? ''}
        onChange={(v) => set({ message: v || undefined })}
        definition={definition}
        multiline
        help="Shown where rich content cannot be: emails, and sites that have not been updated."
      />
      <fieldset className="space-y-3">
        <legend className="text-sm font-semibold">Button</legend>
        <p className="text-xs text-muted-foreground">{redirects ? NOT_SHOWN : after === 'page' ? ON_PAGE : 'Optional. One button under the content.'}</p>
        <TemplateInput id={`end-${id}-button-label`} label="Button label" value={button?.label ?? ''} onChange={(v) => setButton({ label: v })} definition={definition} placeholder="See our work" error={labelError} />
        <FieldRow id={`end-${id}-button-url`} label="Button URL or path" help="A full http(s) URL, or a path on your site such as /work. Merge tags are URL-encoded, and only allowed after the host." error={buttonUrlError}>
          <Input type="text" inputMode="url" autoCapitalize="none" autoCorrect="off" spellCheck={false} maxLength={2000} value={button?.url ?? ''} onChange={(e) => setButton({ url: e.target.value })} placeholder="/work" className="h-11" />
        </FieldRow>
      </fieldset>
      <section aria-label="Preview of this ending" className="space-y-2">
        <h3 className="text-sm font-semibold">Preview</h3>
        <p className="text-xs text-muted-foreground">As a site shows it, with sample values for the merge tags.</p>
        {!redirects && (
          <p className="text-xs font-medium">
            {after !== 'page' || ending.page === undefined ? (
              'Shown in place of the form.'
            ) : (
              <>
                The respondent goes to the page <span className="font-semibold">{pageTitle ?? pageDetail ?? 'that was chosen'}</span> and sees this at the top of it, once.
              </>
            )}
          </p>
        )}
        <div className="rounded-lg border bg-card p-4 text-card-foreground">
          <EndingView ending={ending} definition={definition} data={sample} landing={false} />
        </div>
      </section>
      <div className="space-y-2">
        <h3 className="text-sm font-semibold">Show this ending when</h3>
        <ConditionBuilder value={ending.when} onChange={(c) => set({ when: c }, false)} definition={definition} idPrefix={`end-${id}-when`} addLabel="Only when… (otherwise it is a fallback)" lead="Show when" />
      </div>
    </div>
  );
}

export function FormInspector({ definition, dispatch, formProblems }: { definition: FormDefinition; dispatch: (a: BuilderAction) => void; formProblems: string[] }) {
  const inputs = definition.fields.filter((f) => !DISPLAY_ONLY.has(f.type)).length;
  return (
    <div className="space-y-5 p-4">
      <div>
        <h2 className="text-sm font-semibold">Form</h2>
        <p className="text-xs text-muted-foreground">
          {inputs} question{inputs === 1 ? '' : 's'} · {definition.steps?.length ?? 0} pages · {definition.endings?.length ?? 0} endings
        </p>
      </div>
      {formProblems.length > 0 && (
        <div role="alert" className="rounded-md border border-destructive/40 bg-destructive/5 p-2 text-xs text-destructive">
          {formProblems.map((p) => (
            <p key={p}>{p}</p>
          ))}
        </div>
      )}
      <fieldset>
        <legend className="mb-2 text-sm font-medium">Layout</legend>
        <div className="grid gap-2" role="radiogroup" aria-label="Layout">
          {[
            { id: 'steps' as const, title: 'Step by step', text: 'One page (or one question) at a time, with a progress bar.' },
            { id: 'single' as const, title: 'Single page', text: 'Every visible field on one page.' },
          ].map((o) => (
            <button
              key={o.id}
              type="button"
              role="radio"
              aria-checked={(definition.layout ?? 'steps') === o.id}
              onClick={() => dispatch({ type: 'setLayout', layout: o.id })}
              className={cn('rounded-lg border p-3 text-left hover:bg-accent', (definition.layout ?? 'steps') === o.id && 'border-primary bg-accent')}
            >
              <span className="block text-sm font-medium">{o.title}</span>
              <span className="block text-xs text-muted-foreground">{o.text}</span>
            </button>
          ))}
        </div>
      </fieldset>
      <section className="space-y-2 rounded-lg border bg-muted/40 p-3 text-xs">
        <h3 className="flex items-center gap-1.5 text-sm font-semibold">
          <Keyboard className="h-4 w-4" /> Shortcuts
        </h3>
        <ShortcutList />
      </section>
    </div>
  );
}

export const SHORTCUTS: Array<[string, string]> = [
  ['/', 'Search fields to add one'],
  ['Alt + ↑ / ↓', 'Move the focused field'],
  ['Ctrl/⌘ + D', 'Duplicate the focused field'],
  ['Delete', 'Delete the focused field'],
  ['Space on a handle', 'Pick up, arrows to move, Space to drop'],
  ['← / → on the edge', 'Change a field’s width'],
  ['Ctrl/⌘ + Z', 'Undo'],
  ['Ctrl/⌘ + Shift + Z', 'Redo'],
  ['Ctrl/⌘ + S', 'Save now'],
  ['Ctrl/⌘ + P', 'Toggle preview'],
];

export function ShortcutList() {
  return (
    <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-1.5">
      {SHORTCUTS.map(([k, v]) => (
        <div key={k} className="contents">
          <dt>
            <Kbd>{k}</Kbd>
          </dt>
          <dd className="text-muted-foreground">{v}</dd>
        </div>
      ))}
    </dl>
  );
}
