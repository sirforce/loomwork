/** Field-level differences between two form definitions (version history). */
import type { FormDefinition } from '@loomwork-cms/forms';

export interface PropChange {
  prop: string;
  before: string;
  after: string;
}

export interface ItemDiff {
  kind: 'field' | 'step' | 'ending' | 'form';
  id: string;
  label: string;
  change: 'added' | 'removed' | 'changed' | 'moved';
  props: PropChange[];
}

const show = (v: unknown): string => {
  if (v === undefined) return '—';
  if (typeof v === 'string') return v;
  return JSON.stringify(v);
};

function propChanges(a: Record<string, unknown>, b: Record<string, unknown>, skip: string[] = []): PropChange[] {
  const out: PropChange[] = [];
  for (const prop of [...new Set([...Object.keys(a), ...Object.keys(b)])].sort()) {
    if (skip.includes(prop)) continue;
    if (JSON.stringify(a[prop]) !== JSON.stringify(b[prop])) out.push({ prop, before: show(a[prop]), after: show(b[prop]) });
  }
  return out;
}

function diffList<T extends { [k: string]: unknown }>(
  kind: ItemDiff['kind'],
  before: T[],
  after: T[],
  id: (x: T) => string,
  label: (x: T) => string
): ItemDiff[] {
  const out: ItemDiff[] = [];
  const a = new Map(before.map((x) => [id(x), x]));
  const b = new Map(after.map((x) => [id(x), x]));
  const orderA = before.map(id).filter((k) => b.has(k));
  const orderB = after.map(id).filter((k) => a.has(k));
  for (const x of after) {
    const k = id(x);
    const old = a.get(k);
    if (!old) out.push({ kind, id: k, label: label(x), change: 'added', props: [] });
    else {
      const props = propChanges(old, x);
      if (props.length) out.push({ kind, id: k, label: label(x), change: 'changed', props });
      else if (orderA.indexOf(k) !== orderB.indexOf(k)) out.push({ kind, id: k, label: label(x), change: 'moved', props: [] });
    }
  }
  for (const x of before) if (!b.has(id(x))) out.push({ kind, id: id(x), label: label(x), change: 'removed', props: [] });
  return out;
}

export function diffDefinitions(before: FormDefinition, after: FormDefinition): ItemDiff[] {
  const out: ItemDiff[] = [];
  if ((before.layout ?? 'steps') !== (after.layout ?? 'steps')) {
    out.push({ kind: 'form', id: 'layout', label: 'Layout', change: 'changed', props: [{ prop: 'layout', before: before.layout ?? 'steps', after: after.layout ?? 'steps' }] });
  }
  type Rec = { [k: string]: unknown };
  out.push(
    ...diffList('field', before.fields as unknown as Rec[], after.fields as unknown as Rec[], (f) => String(f.key), (f) => String(f.label ?? f.key)),
    ...diffList('step', (before.steps ?? []) as unknown as Rec[], (after.steps ?? []) as unknown as Rec[], (s) => String(s.id), (s) => String(s.title ?? s.id)),
    ...diffList('ending', (before.endings ?? []) as unknown as Rec[], (after.endings ?? []) as unknown as Rec[], (e) => String(e.id), (e) => String(e.title ?? e.id))
  );
  return out;
}
