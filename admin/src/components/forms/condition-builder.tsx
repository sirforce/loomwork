'use client';

/**
 * Visual condition editor: "Match all / any of …", rows of field + operator +
 * value, and nested groups (up to the engine's depth limit). Operators and the
 * value control follow the chosen field's type. Used for field logic, page
 * jumps, endings and pipeline steps.
 */
import { Fragment } from 'react';
import { Plus, Trash2, FolderPlus } from 'lucide-react';
import { LIMITS, type Condition, type ConditionLeaf, type Field, type FormDefinition, type Operator } from '@loomwork-cms/forms';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { OPERATOR_LABELS, operatorsFor, operatorTakesList, operatorTakesValue, CHOICE_TYPES, DISPLAY_ONLY, NUMERIC_TYPES } from '@/lib/forms/fields';
import { NativeSelect } from './ui';
import { cn } from '@/lib/utils';

type Group = { all: Condition[] } | { any: Condition[] };

export const META_FIELDS = ['utm_source', 'utm_medium', 'utm_campaign', 'referrer', 'page_url'];

interface Props {
  value: Condition | undefined;
  onChange: (next: Condition | undefined) => void;
  definition: FormDefinition;
  /** The field being edited (it cannot depend on itself). */
  exclude?: string;
  /** Offer $meta.* values (pipeline conditions). */
  allowMeta?: boolean;
  idPrefix: string;
  /** Text for the "add" button when there is no condition. */
  addLabel?: string;
  /** Text before the all/any choice. */
  lead?: string;
}

const isGroup = (c: Condition): c is Group => 'all' in c || 'any' in c;
const itemsOf = (g: Group) => ('all' in g ? g.all : g.any);
const withItems = (g: Group, items: Condition[]): Group => ('all' in g ? { all: items } : { any: items });

function sources(def: FormDefinition, exclude?: string, allowMeta?: boolean) {
  const fields = def.fields.filter((f) => f.key !== exclude && !DISPLAY_ONLY.has(f.type));
  return [
    ...fields.map((f) => ({ value: f.key, label: f.label || f.key, field: f as Field | undefined, group: 'Fields' })),
    { value: '$score', label: 'Score', field: undefined, group: 'Form' },
    ...(allowMeta ? META_FIELDS.map((m) => ({ value: `$meta.${m}`, label: m.replace(/_/g, ' '), field: undefined, group: 'Submission' })) : []),
  ];
}

function typeOf(key: string, def: FormDefinition) {
  if (key === '$score') return 'score' as const;
  if (key.startsWith('$')) return 'text' as const;
  return def.fields.find((f) => f.key === key)?.type;
}

export function ConditionBuilder({ value, onChange, definition, exclude, allowMeta, idPrefix, addLabel = 'Add a condition', lead = 'Match' }: Props) {
  const opts = sources(definition, exclude, allowMeta);
  const firstLeaf = (): ConditionLeaf => {
    const f = opts[0];
    const op = operatorsFor(f ? typeOf(f.value, definition) : undefined)[0]!;
    return { field: f?.value ?? '$score', op, ...(operatorTakesValue(op) && { value: defaultValue(f?.field, op) }) };
  };

  if (!value) {
    return (
      <Button type="button" variant="outline" className="h-11 w-full justify-start" onClick={() => onChange({ all: [firstLeaf()] })} disabled={!opts.length}>
        <Plus className="mr-2 h-4 w-4" />
        {addLabel}
      </Button>
    );
  }

  const root: Group = isGroup(value) ? value : { all: [value] };
  return (
    <GroupEditor
      group={root}
      depth={1}
      path={idPrefix}
      lead={lead}
      definition={definition}
      opts={opts}
      newLeaf={firstLeaf}
      onChange={(g) => onChange(g && itemsOf(g).length ? g : undefined)}
      onRemove={() => onChange(undefined)}
    />
  );
}

function defaultValue(field: Field | undefined, op: Operator): unknown {
  if (!operatorTakesValue(op)) return undefined;
  if (field && CHOICE_TYPES.has(field.type)) return operatorTakesList(op) ? [] : field.options?.[0]?.value ?? '';
  if (field?.type === 'yes_no' || field?.type === 'consent') return true;
  if (field && NUMERIC_TYPES.has(field.type)) return 0;
  return '';
}

function GroupEditor({
  group,
  depth,
  path,
  lead,
  definition,
  opts,
  newLeaf,
  onChange,
  onRemove,
}: {
  group: Group;
  depth: number;
  path: string;
  lead: string;
  definition: FormDefinition;
  opts: ReturnType<typeof sources>;
  newLeaf: () => ConditionLeaf;
  onChange: (g: Group | null) => void;
  onRemove: () => void;
}) {
  const items = itemsOf(group);
  const mode = 'all' in group ? 'all' : 'any';
  const set = (i: number, c: Condition | null) => {
    const next = items.slice();
    if (c === null) next.splice(i, 1);
    else next[i] = c;
    onChange(next.length ? withItems(group, next) : null);
  };
  return (
    <div role="group" aria-label={depth === 1 ? 'Conditions' : `Condition group, level ${depth}`} className={cn('space-y-2', depth > 1 && 'rounded-md border border-dashed bg-muted/30 p-3')}>
      <div className="flex flex-wrap items-center gap-2 text-sm">
        <span className="text-muted-foreground">{depth === 1 ? lead : 'Where'}</span>
        <NativeSelect
          aria-label="Match all or any"
          className="h-9 w-auto py-1"
          value={mode}
          onChange={(e) => onChange(e.target.value === 'all' ? { all: items } : { any: items })}
        >
          <option value="all">all</option>
          <option value="any">any</option>
        </NativeSelect>
        <span className="text-muted-foreground">of these are true</span>
        <Button type="button" variant="ghost" size="icon" className="ml-auto h-9 w-9" aria-label={depth === 1 ? 'Remove all conditions' : 'Remove this group'} onClick={onRemove}>
          <Trash2 className="h-4 w-4" />
        </Button>
      </div>
      <ul className="space-y-2">
        {items.map((c, i) => (
          <Fragment key={i}>
            {i > 0 && (
              <li aria-hidden className="pl-1 text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">
                {mode === 'all' ? 'and' : 'or'}
              </li>
            )}
            <li>
              {isGroup(c) ? (
                <GroupEditor
                  group={c}
                  depth={depth + 1}
                  path={`${path}-${i}`}
                  lead={lead}
                  definition={definition}
                  opts={opts}
                  newLeaf={newLeaf}
                  onChange={(g) => set(i, g)}
                  onRemove={() => set(i, null)}
                />
              ) : (
                <LeafEditor leaf={c} id={`${path}-${i}`} definition={definition} opts={opts} onChange={(l) => set(i, l)} onRemove={() => set(i, null)} />
              )}
            </li>
          </Fragment>
        ))}
      </ul>
      <div className="flex flex-wrap gap-2">
        <Button type="button" variant="outline" size="sm" className="h-11 sm:h-9" onClick={() => onChange(withItems(group, [...items, newLeaf()]))}>
          <Plus className="mr-1 h-4 w-4" /> Condition
        </Button>
        {depth < LIMITS.depth && (
          <Button type="button" variant="outline" size="sm" className="h-11 sm:h-9" onClick={() => onChange(withItems(group, [...items, { [mode === 'all' ? 'any' : 'all']: [newLeaf()] } as Group]))}>
            <FolderPlus className="mr-1 h-4 w-4" /> Group
          </Button>
        )}
      </div>
    </div>
  );
}

function LeafEditor({
  leaf,
  id,
  definition,
  opts,
  onChange,
  onRemove,
}: {
  leaf: ConditionLeaf;
  id: string;
  definition: FormDefinition;
  opts: ReturnType<typeof sources>;
  onChange: (l: ConditionLeaf) => void;
  onRemove: () => void;
}) {
  const field = definition.fields.find((f) => f.key === leaf.field);
  const type = typeOf(leaf.field, definition);
  const ops = operatorsFor(type);
  const known = opts.some((o) => o.value === leaf.field);
  const groups = [...new Set(opts.map((o) => o.group))];

  return (
    // Laid out by the room it has, not by the window: in a side panel the field gets a row of its own, so its name
    // can be read; operator and value follow, side by side where they fit
    <div data-condition="" className="space-y-2 rounded-md border bg-background/50 p-2">
      <div className="flex items-start gap-2">
        <NativeSelect
          aria-label="Field"
          className="min-w-0 flex-1"
          id={`${id}-field`}
          value={leaf.field}
          onChange={(e) => {
            const nextField = definition.fields.find((f) => f.key === e.target.value);
            const nextOps = operatorsFor(typeOf(e.target.value, definition));
            const op = nextOps.includes(leaf.op) ? leaf.op : nextOps[0]!;
            const next: ConditionLeaf = { field: e.target.value, op };
            if (operatorTakesValue(op)) next.value = defaultValue(nextField, op);
            onChange(next);
          }}
        >
          {!known && <option value={leaf.field}>{leaf.field} (missing)</option>}
          {groups.map((g) => (
            <optgroup key={g} label={g}>
              {opts
                .filter((o) => o.group === g)
                .map((o) => (
                  <option key={o.value} value={o.value}>
                    {o.label}
                  </option>
                ))}
            </optgroup>
          ))}
        </NativeSelect>
        <Button type="button" variant="ghost" size="icon" className="h-11 w-11 shrink-0" aria-label="Remove condition" onClick={onRemove}>
          <Trash2 className="h-4 w-4" />
        </Button>
      </div>
      <div className="flex flex-wrap items-start gap-2">
        <NativeSelect
          aria-label="Operator"
          className="min-w-[7.5rem] flex-[1_1_7.5rem]"
          id={`${id}-op`}
          value={leaf.op}
          onChange={(e) => {
            const op = e.target.value as Operator;
            const next: ConditionLeaf = { field: leaf.field, op };
            if (operatorTakesValue(op)) {
              const keep = operatorTakesList(op) === Array.isArray(leaf.value) && leaf.value !== undefined;
              next.value = keep ? leaf.value : defaultValue(field, op);
            }
            onChange(next);
          }}
        >
          {(ops.includes(leaf.op) ? ops : [leaf.op, ...ops]).map((op) => (
            <option key={op} value={op}>
              {OPERATOR_LABELS[op]}
            </option>
          ))}
        </NativeSelect>
        {operatorTakesValue(leaf.op) && (
          <div className="min-w-[9rem] flex-[2_1_9rem]">
            <ValueInput id={`${id}-value`} leaf={leaf} field={field} type={type} onChange={(value) => onChange({ ...leaf, value })} />
          </div>
        )}
      </div>
    </div>
  );
}

function ValueInput({ id, leaf, field, type, onChange }: { id: string; leaf: ConditionLeaf; field: Field | undefined; type: ReturnType<typeof typeOf>; onChange: (v: unknown) => void }) {
  if (field && CHOICE_TYPES.has(field.type)) {
    if (operatorTakesList(leaf.op)) {
      const chosen = Array.isArray(leaf.value) ? leaf.value.map(String) : [];
      return (
        <fieldset aria-label="Values" className="max-h-40 space-y-1 overflow-y-auto rounded-md border p-2">
          {(field.options ?? []).map((o) => (
            <label key={o.value} className="flex min-h-[32px] items-center gap-2 text-sm">
              <input
                type="checkbox"
                className="h-4 w-4 accent-primary"
                checked={chosen.includes(o.value)}
                onChange={(e) => onChange(e.target.checked ? [...chosen, o.value] : chosen.filter((v) => v !== o.value))}
              />
              {o.label}
            </label>
          ))}
        </fieldset>
      );
    }
    return (
      <NativeSelect aria-label="Value" id={id} value={String(leaf.value ?? '')} onChange={(e) => onChange(e.target.value)}>
        {(field.options ?? []).map((o) => (
          <option key={o.value} value={o.value}>
            {o.label}
          </option>
        ))}
      </NativeSelect>
    );
  }
  if (type === 'yes_no' || type === 'consent') {
    return (
      <NativeSelect aria-label="Value" id={id} value={String(leaf.value ?? true)} onChange={(e) => onChange(e.target.value === 'true')}>
        <option value="true">{type === 'consent' ? 'Checked' : 'Yes'}</option>
        <option value="false">{type === 'consent' ? 'Not checked' : 'No'}</option>
      </NativeSelect>
    );
  }
  if (type === 'score' || (type && type !== 'text' && NUMERIC_TYPES.has(type))) {
    return (
      <Input
        aria-label="Value"
        id={id}
        type="number"
        inputMode="decimal"
        value={leaf.value === undefined || leaf.value === null ? '' : String(leaf.value)}
        onChange={(e) => onChange(e.target.value === '' ? '' : Number(e.target.value))}
      />
    );
  }
  return (
    <Input
      aria-label="Value"
      id={id}
      type={type === 'date' ? 'date' : type === 'time' ? 'time' : type === 'email' ? 'email' : 'text'}
      value={String(leaf.value ?? '')}
      onChange={(e) => onChange(e.target.value)}
    />
  );
}

/** One-line summary of a condition, for cards and badges. */
export function describeCondition(c: Condition | undefined, def: FormDefinition): string {
  if (!c) return '';
  if ('all' in c || 'any' in c) {
    const items = 'all' in c ? c.all : c.any;
    const parts = items.map((x) => describeCondition(x, def));
    return parts.length > 1 ? parts.map((p) => (p.includes(' and ') || p.includes(' or ') ? `(${p})` : p)).join('all' in c ? ' and ' : ' or ') : parts[0] ?? '';
  }
  const f = def.fields.find((x) => x.key === c.field);
  const name = f?.label || (c.field === '$score' ? 'Score' : c.field);
  const val = (v: unknown) => {
    const one = (x: unknown) => f?.options?.find((o) => o.value === x)?.label ?? (typeof x === 'boolean' ? (x ? 'yes' : 'no') : String(x));
    return Array.isArray(v) ? v.map(one).join(', ') : one(v);
  };
  return operatorTakesValue(c.op) ? `${name} ${OPERATOR_LABELS[c.op]} ${val(c.value)}` : `${name} ${OPERATOR_LABELS[c.op]}`;
}
