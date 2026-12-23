'use client';

import { Plus, Trash2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { Input } from '@/components/ui/input';
import { FIELD_KINDS, named, type DraftField, type FieldKind, type FieldOption, type FieldSettings, type Known } from '@/lib/content-model/draft';
import { NativeSelect, Setting } from './controls';

interface Props {
  field: DraftField;
  known: Known;
  /** Collections have no components */
  pages: boolean;
  /** What stops this field from being saved */
  wrong?: string[];
  onLabel: (label: string) => void;
  onKey: (key: string) => void;
  onSettings: (settings: Partial<FieldSettings>) => void;
}

const numberFrom = (text: string): number | undefined => (text.trim() === '' || Number.isNaN(Number(text)) ? undefined : Number(text));

function Tick({ id, label, checked, onChange }: { id: string; label: string; checked: boolean; onChange: (on: boolean) => void }) {
  return (
    <label htmlFor={id} className="flex min-h-[44px] items-center gap-2 text-sm">
      <Checkbox id={id} checked={checked} onCheckedChange={(on) => onChange(on === true)} />
      {label}
    </label>
  );
}

/** The way out of a field that needs a component when there is none: make one in another tab, and it is offered here */
function NoComponents() {
  return <>There are no components yet. <a href="/settings/content-model?show=components" target="_blank" rel="noreferrer" className="font-medium underline">Make one under Components</a> (it opens in a new tab), then come back: it is offered here.</>;
}

function Choices({ id, options, onChange }: { id: string; options: FieldOption[]; onChange: (options: FieldOption[]) => void }) {
  const rows = options.map((o) => (typeof o === 'string' ? { label: o, value: o } : o));
  const set = (i: number, next: FieldOption) => onChange(options.map((o, n) => (n === i ? next : o)));
  const add = () => {
    onChange([...options, { label: '', value: '', follows: true }]);
    // The new choice is typed next
    setTimeout(() => document.getElementById(`${id}-label-${options.length}`)?.focus(), 0);
  };
  return (
    <fieldset className="space-y-2">
      <legend className="text-sm font-medium">Choices</legend>
      <p className="text-xs text-muted-foreground">The value is what sites read. Removing a choice doesn&apos;t change items that have it, but they can&apos;t be published again until another is chosen.</p>
      {rows.length > 0 && (
        // Above the two columns: once a choice is typed, its placeholders no longer say which is which
        <div className="flex gap-2 text-xs font-medium text-muted-foreground" aria-hidden>
          <span className="flex-1">Label (what editors see)</span>
          <span className="flex-1">Value (what sites read)</span>
          <span className="w-11 shrink-0" />
        </div>
      )}
      {rows.map((o, i) => (
        <div key={i} className="flex items-center gap-2">
          <Input id={`${id}-label-${i}`} aria-label={`Choice ${i + 1}: label`} placeholder="Label" value={o.label} onChange={(e) => set(i, 'follows' in o && o.follows ? { label: e.target.value, value: e.target.value, follows: true } : { label: e.target.value, value: o.value })} className="h-11" />
          <Input aria-label={`Choice ${i + 1}: value`} placeholder="Value" value={o.value} onChange={(e) => set(i, { label: o.label, value: e.target.value })} className="h-11 font-mono text-sm" />
          <Button type="button" variant="ghost" className="h-11 w-11 shrink-0 p-0" aria-label={`Remove choice ${o.label || i + 1}`} onClick={() => onChange(options.filter((_, n) => n !== i))}>
            <Trash2 className="h-4 w-4" aria-hidden />
          </Button>
        </div>
      ))}
      <Button type="button" variant="outline" size="sm" className="h-11" id={`${id}-add`} onClick={add}>
        <Plus className="mr-2 h-4 w-4" aria-hidden /> Add a choice
      </Button>
    </fieldset>
  );
}

/** What can be set for one field: what all fields have, then what its type has. */
export function FieldSettingsForm({ field, known, pages, wrong = [], onLabel, onKey, onSettings }: Props) {
  const { def, uid } = field;
  const id = (name: string) => `${uid}-${name}`;
  const saved = field.was?.slice(field.was.lastIndexOf('.') + 1);
  const text = def.type === 'short_text' || def.type === 'long_text';
  const keyWrong = wrong.some((w) => /\bkey\b/i.test(w));
  const money = def.format === 'money';
  // Older schemas name "pages" or a collection in `reference`
  const target = def.reference_type === 'collection' ? `c:${def.collection_key ?? ''}` : def.reference_type === 'page' ? `p:${def.page_type && def.page_type !== '*' ? def.page_type : ''}` : def.reference ? `old:${def.reference}` : '';
  const pointTo = (value: string) => {
    const [kind, ...rest] = value.split(':');
    const name = rest.join(':');
    onSettings({ reference: undefined, reference_type: kind === 'c' ? 'collection' : kind === 'p' ? 'page' : undefined, collection_key: kind === 'c' ? name : undefined, page_type: kind === 'p' && name ? name : undefined });
  };

  return (
    <div className="space-y-4">
      <div className="grid gap-4 md:grid-cols-2">
        <Setting id={id('label')} label="Label" hint="What editors see above the field.">
          <Input id={id('label')} value={def.name ?? ''} maxLength={200} onChange={(e) => onLabel(e.target.value)} className="h-11" />
        </Setting>
        <Setting
          id={id('key')} label="Key" describedBy={keyWrong ? `${uid}-wrong` : undefined}
          hint={saved !== undefined && field.key !== saved ? <span className="text-amber-700 dark:text-amber-300">Was “{saved}”. Its content moves along, and sites have to read the new key.</span> : 'The name sites read it by.'}
        >
          <Input id={id('key')} value={field.key} aria-invalid={keyWrong || undefined} maxLength={100} autoCapitalize="none" autoComplete="off" spellCheck={false} onChange={(e) => onKey(e.target.value)} className="h-11 font-mono text-sm" />
        </Setting>
        <Setting id={id('type')} label="Type" hint={field.was !== null ? 'Another type keeps the content only when it can hold it. You see what happens before you save.' : undefined}>
          <NativeSelect id={id('type')} value={def.type} onChange={(e) => onSettings({ type: e.target.value as FieldKind })}>
            {FIELD_KINDS.filter((k) => pages || !k.pagesOnly).map((k) => <option key={k.type} value={k.type}>{k.label}</option>)}
          </NativeSelect>
        </Setting>
        {def.type !== 'boolean' && !['component', 'component_picker', 'repeater', 'media', 'wysiwyg'].includes(def.type) && (
          <Setting id={id('placeholder')} label="Placeholder" hint="Shown while the field is empty.">
            <Input id={id('placeholder')} value={def.placeholder ?? ''} maxLength={200} onChange={(e) => onSettings({ placeholder: e.target.value })} className="h-11" />
          </Setting>
        )}
      </div>
      <Setting id={id('help')} label="Help text">
        <textarea id={id('help')} rows={2} maxLength={1000} value={def.description ?? ''} onChange={(e) => onSettings({ description: e.target.value })} className="w-full rounded-md border border-input bg-background px-3 py-2 text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-60" />
      </Setting>
      <Tick id={id('required')} label="Needed before an item can be published" checked={def.required === true} onChange={(required) => onSettings({ required })} />

      {text && (
        <Setting id={id('max-length')} label="Longest text, in characters" className="max-w-xs">
          <Input id={id('max-length')} type="number" inputMode="numeric" min={1} value={def.maxLength ?? ''} onChange={(e) => onSettings({ maxLength: numberFrom(e.target.value) })} className="h-11" />
        </Setting>
      )}
      {def.type === 'number' && (
        <>
          <div className="grid gap-4 sm:grid-cols-2">
            <Setting id={id('min')} label={money ? 'Smallest, in cents' : 'Smallest'}><Input id={id('min')} type="number" inputMode="numeric" value={def.min ?? ''} onChange={(e) => onSettings({ min: numberFrom(e.target.value) })} className="h-11" /></Setting>
            <Setting id={id('max')} label={money ? 'Largest, in cents' : 'Largest'}><Input id={id('max')} type="number" inputMode="numeric" value={def.max ?? ''} onChange={(e) => onSettings({ max: numberFrom(e.target.value) })} className="h-11" /></Setting>
          </div>
          <Tick id={id('money')} label="An amount of money (stored in cents)" checked={def.format === 'money'} onChange={(on) => onSettings({ format: on ? 'money' : undefined, ...(!on && { currency: undefined }) })} />
          {def.format === 'money' && (
            <Setting id={id('currency')} label="Currency" hint="Three letters, such as USD or EUR." className="max-w-xs">
              <Input id={id('currency')} maxLength={3} value={def.currency ?? ''} onChange={(e) => onSettings({ currency: e.target.value.toUpperCase() })} className="h-11 uppercase" />
            </Setting>
          )}
        </>
      )}
      {def.type === 'dropdown' && <Choices id={id('options')} options={def.options ?? []} onChange={(options) => onSettings({ options })} />}
      {def.type === 'reference' && (
        <Setting id={id('target')} label="Points to" className="max-w-md">
          <NativeSelect id={id('target')} value={target} onChange={(e) => pointTo(e.target.value)}>
            <option value="">Choose…</option>
            {target.startsWith('old:') && <option value={target}>{def.reference === 'pages' ? 'Pages' : `Collection ${def.reference}`}</option>}
            <option value="p:">Pages of any type</option>
            <optgroup label="Pages of one type">{known.pageTypes.map((t) => <option key={t} value={`p:${t}`}>{named(known, 'pageTypes', t)}</option>)}</optgroup>
            <optgroup label="Items of a collection">{known.collections.map((c) => <option key={c} value={`c:${c}`}>{named(known, 'collections', c)}</option>)}</optgroup>
          </NativeSelect>
        </Setting>
      )}
      {(def.type === 'reference' || def.type === 'media') && <Tick id={id('multiple')} label="Holds several" checked={def.multiple === true} onChange={(multiple) => onSettings({ multiple })} />}
      {def.type === 'component' && (
        <Setting id={id('component')} label="Component" hint={known.components.length ? undefined : <NoComponents />} className="max-w-md">
          <NativeSelect id={id('component')} value={def.component ?? ''} onChange={(e) => onSettings({ component: e.target.value || undefined })}>
            <option value="">{field.fields?.length ? 'Fields of its own' : known.components.includes(field.key) ? `${field.key} (by its key)` : 'Choose…'}</option>
            {known.components.map((c) => <option key={c} value={c}>{named(known, 'components', c)}</option>)}
          </NativeSelect>
        </Setting>
      )}
      {def.type === 'component_picker' && (
        <fieldset>
          <legend className="text-sm font-medium">Components it offers</legend>
          {known.components.length === 0 && <p className="mt-1 text-xs text-muted-foreground"><NoComponents /></p>}
          <div className="grid gap-x-4 sm:grid-cols-2 lg:grid-cols-3">
            {[...known.components, ...(def.components ?? []).filter((c) => !known.components.includes(c))].map((c) => (
              <Tick key={c} id={id(`offer-${c}`)} label={named(known, 'components', c)} checked={def.components?.includes(c) ?? false} onChange={(on) => onSettings({ components: on ? [...(def.components ?? []), c] : (def.components ?? []).filter((x) => x !== c) })} />
            ))}
          </div>
        </fieldset>
      )}
    </div>
  );
}
