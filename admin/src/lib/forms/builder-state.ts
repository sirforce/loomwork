/**
 * The form builder's state: a pure reducer over the form definition, with an
 * undo/redo history and the current selection. Every edit the designer makes
 * (palette, canvas drag and drop, keyboard shortcuts, inspector) is an action here,
 * so the behaviour is unit tested without rendering anything.
 *
 * Pages: with `layout: "steps"` and explicit `steps`, each step is a page and the
 * builder keeps every respondent-facing field on exactly one page. Hidden and
 * admin-only fields are never on a page (they are listed in a tray). `fields` is
 * kept in page order, so the single-page layout and the definition read the same.
 */
import type { Condition, Ending, Field, FieldType, FieldWidth, FormDefinition, Step } from '@loomwork-cms/forms';
import { keyFromLabel, newField } from './fields';

export type Selection =
  | { kind: 'field'; key: string }
  | { kind: 'step'; id: string }
  | { kind: 'ending'; id: string }
  | { kind: 'form' }
  | null;

export interface BuilderState {
  definition: FormDefinition;
  selection: Selection;
  past: FormDefinition[];
  future: FormDefinition[];
  /** Consecutive edits with the same coalesce key share one undo entry (typing). */
  lastCoalesce: string | null;
  /** Bumps on every definition change; autosave compares it with savedRevision. */
  revision: number;
  savedRevision: number;
}

export type BuilderAction =
  | { type: 'load'; definition: FormDefinition }
  /** Replace the whole draft as one undoable edit (restore a version, import JSON). */
  | { type: 'replace'; definition: FormDefinition }
  | { type: 'select'; selection: Selection }
  | { type: 'addField'; fieldType: FieldType; page?: string; index?: number }
  | { type: 'insertField'; field: Field; page?: string; index?: number }
  | { type: 'updateField'; key: string; patch: Partial<Field>; coalesce?: boolean }
  | { type: 'renameField'; from: string; to: string }
  | { type: 'removeField'; key: string }
  | { type: 'duplicateField'; key: string }
  | { type: 'moveField'; key: string; page?: string; index: number }
  | { type: 'moveFieldBy'; key: string; delta: number }
  | { type: 'setWidth'; key: string; width: FieldWidth }
  | { type: 'setLayout'; layout: 'single' | 'steps' }
  | { type: 'enablePages' }
  | { type: 'disablePages' }
  | { type: 'addStep'; title?: string; after?: string }
  | { type: 'updateStep'; id: string; patch: Partial<Omit<Step, 'id' | 'fields'>>; coalesce?: boolean }
  | { type: 'renameStep'; from: string; to: string }
  | { type: 'removeStep'; id: string }
  | { type: 'moveStep'; id: string; index: number }
  | { type: 'addEnding' }
  | { type: 'updateEnding'; id: string; patch: Partial<Omit<Ending, 'id'>>; coalesce?: boolean }
  | { type: 'removeEnding'; id: string }
  | { type: 'moveEnding'; id: string; index: number }
  | { type: 'undo' }
  | { type: 'redo' }
  | { type: 'markSaved'; revision: number };

const HISTORY_LIMIT = 100;

export const EMPTY_DEFINITION: FormDefinition = { version: 1, layout: 'steps', fields: [], endings: [] };

export function initialState(definition: FormDefinition = EMPTY_DEFINITION): BuilderState {
  return {
    definition: normalize(definition),
    selection: null,
    past: [],
    future: [],
    lastCoalesce: null,
    revision: 0,
    savedRevision: 0,
  };
}

/** Fields that never appear on a page. */
export const offPage = (f: Field) => f.type === 'hidden' || f.admin_only === true;

export const hasPages = (def: FormDefinition) => def.layout !== 'single' && (def.steps?.length ?? 0) > 0;

/** Keep the definition in the shape the builder edits (see the module comment). */
export function normalize(def: FormDefinition): FormDefinition {
  const fields = def.fields ?? [];
  if (!hasPages(def)) return { ...def, fields };
  const byKey = new Map(fields.map((f) => [f.key, f]));
  const placed = new Set<string>();
  const steps = def.steps!.map((s) => {
    const keys = (s.fields ?? []).filter((k) => {
      const f = byKey.get(k);
      if (!f || offPage(f) || placed.has(k)) return false;
      placed.add(k);
      return true;
    });
    return { ...s, fields: keys };
  });
  // Fields on no page go to the last page
  const loose = fields.filter((f) => !offPage(f) && !placed.has(f.key)).map((f) => f.key);
  if (loose.length) {
    const last = steps[steps.length - 1]!;
    steps[steps.length - 1] = { ...last, fields: [...last.fields, ...loose] };
  }
  const ordered = steps.flatMap((s) => s.fields.map((k) => byKey.get(k)!));
  return { ...def, fields: [...ordered, ...fields.filter(offPage)], steps };
}

// ---------------------------------------------------------------------------
// Condition helpers
// ---------------------------------------------------------------------------

function mapCondition(c: Condition, fn: (leaf: { field: string }) => Condition | null): Condition | null {
  if ('all' in c || 'any' in c) {
    const isAll = 'all' in c;
    const items = (isAll ? (c as { all: Condition[] }).all : (c as { any: Condition[] }).any)
      .map((x) => mapCondition(x, fn))
      .filter((x): x is Condition => x !== null);
    if (items.length === 0) return null;
    return isAll ? { all: items } : { any: items };
  }
  return fn(c);
}

/** Every field key a condition refers to. */
export function conditionFields(c: Condition | undefined): string[] {
  if (!c) return [];
  if ('all' in c) return c.all.flatMap(conditionFields);
  if ('any' in c) return c.any.flatMap(conditionFields);
  return [c.field];
}

function rewriteConditions(def: FormDefinition, fn: (leaf: { field: string }) => Condition | null): FormDefinition {
  const map = (c: Condition | undefined) => (c ? mapCondition(c, fn) ?? undefined : undefined);
  return {
    ...def,
    fields: def.fields.map((f) => {
      if (!f.show_if) return f;
      const show_if = map(f.show_if);
      const { show_if: _drop, ...rest } = f;
      void _drop;
      return show_if ? { ...rest, show_if } : rest;
    }),
    ...(def.steps && {
      steps: def.steps.map((s) =>
        s.next
          ? { ...s, next: s.next.map((r) => ({ ...r, when: map(r.when) })).filter((r): r is { when: Condition; goto: string } => !!r.when) }
          : s
      ),
    }),
    ...(def.endings && {
      endings: def.endings.map((e) => {
        if (!e.when) return e;
        const when = map(e.when);
        const { when: _w, ...rest } = e;
        void _w;
        return when ? { ...rest, when } : rest;
      }),
    }),
  };
}

const escapeRe = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

function renameInDefinition(def: FormDefinition, from: string, to: string): FormDefinition {
  const renamed = rewriteConditions(def, (leaf) => (leaf.field === from ? { ...(leaf as object), field: to } as Condition : (leaf as Condition)));
  const re = new RegExp(`\\{${escapeRe(from)}\\}`, 'g');
  return {
    ...renamed,
    fields: renamed.fields.map((f) => {
      let out = f.key === from ? { ...f, key: to } : f;
      if (out.formula && re.test(out.formula)) out = { ...out, formula: out.formula.replace(re, `{${to}}`) };
      re.lastIndex = 0;
      return out;
    }),
    ...(renamed.steps && { steps: renamed.steps.map((s) => ({ ...s, fields: s.fields.map((k) => (k === from ? to : k)) })) }),
  };
}

// ---------------------------------------------------------------------------
// Page helpers
// ---------------------------------------------------------------------------

/** The pages the canvas shows: explicit steps, or one page with every on-page field. */
export function pagesOf(def: FormDefinition): Array<{ id: string; title?: string; fields: string[]; virtual?: boolean }> {
  if (hasPages(def)) return def.steps!.map((s) => ({ id: s.id, ...(s.title !== undefined && { title: s.title }), fields: s.fields }));
  return [{ id: '__all__', fields: def.fields.filter((f) => !offPage(f)).map((f) => f.key), virtual: true }];
}

export function pageOfField(def: FormDefinition, key: string): string | undefined {
  return pagesOf(def).find((p) => p.fields.includes(key))?.id;
}

function uniqueId(base: string, taken: Set<string>): string {
  if (!taken.has(base)) return base;
  for (let i = 2; ; i++) if (!taken.has(`${base}-${i}`)) return `${base}-${i}`;
}

const idsOf = (def: FormDefinition) => new Set([...(def.steps ?? []).map((s) => s.id), ...(def.endings ?? []).map((e) => e.id)]);

/** Put `key` on `page` at `index` (or on the end), removing it from wherever it was. */
function place(def: FormDefinition, key: string, page: string | undefined, index: number | undefined): FormDefinition {
  const field = def.fields.find((f) => f.key === key);
  if (!field) return def;
  if (!hasPages(def) || offPage(field)) {
    const rest = def.fields.filter((f) => f.key !== key);
    const onPage = rest.filter((f) => !offPage(f));
    if (offPage(field)) return { ...def, fields: [...rest, field] };
    const i = Math.max(0, Math.min(index ?? onPage.length, onPage.length));
    const before = onPage[i];
    const at = before ? rest.indexOf(before) : rest.findIndex(offPage) === -1 ? rest.length : rest.findIndex(offPage);
    return { ...def, fields: [...rest.slice(0, at), field, ...rest.slice(at)] };
  }
  const target = page && def.steps!.some((s) => s.id === page) ? page : def.steps![def.steps!.length - 1]!.id;
  const steps = def.steps!.map((s) => ({ ...s, fields: s.fields.filter((k) => k !== key) }));
  const t = steps.find((s) => s.id === target)!;
  const i = Math.max(0, Math.min(index ?? t.fields.length, t.fields.length));
  t.fields = [...t.fields.slice(0, i), key, ...t.fields.slice(i)];
  return normalize({ ...def, steps });
}

// ---------------------------------------------------------------------------
// Reducer
// ---------------------------------------------------------------------------

function edit(state: BuilderState, next: FormDefinition, selection: Selection = state.selection, coalesce: string | null = null): BuilderState {
  if (next === state.definition) return state;
  const merge = coalesce !== null && coalesce === state.lastCoalesce;
  return {
    ...state,
    definition: next,
    selection,
    past: merge ? state.past : [...state.past, state.definition].slice(-HISTORY_LIMIT),
    future: [],
    lastCoalesce: coalesce,
    revision: state.revision + 1,
  };
}

export function builderReducer(state: BuilderState, action: BuilderAction): BuilderState {
  const def = state.definition;
  switch (action.type) {
    case 'load':
      return { ...initialState(action.definition), revision: state.revision + 1, savedRevision: state.revision + 1 };

    case 'replace':
      return edit(state, normalize(action.definition), null);

    case 'select':
      return { ...state, selection: action.selection, lastCoalesce: null };

    case 'markSaved':
      return { ...state, savedRevision: Math.max(state.savedRevision, action.revision) };

    case 'addField': {
      const field = newField(action.fieldType, def.fields.map((f) => f.key));
      return builderReducer(state, { type: 'insertField', field, ...(action.page && { page: action.page }), ...(action.index !== undefined && { index: action.index }) });
    }

    case 'insertField': {
      const taken = new Set(def.fields.map((f) => f.key));
      const field = taken.has(action.field.key) ? { ...action.field, key: keyFromLabel(action.field.key, taken) } : action.field;
      let next: FormDefinition = { ...def, fields: [...def.fields, field] };
      next = place(next, field.key, action.page ?? (state.selection?.kind === 'step' ? state.selection.id : undefined), action.index);
      return edit(state, next, { kind: 'field', key: field.key });
    }

    case 'updateField': {
      const i = def.fields.findIndex((f) => f.key === action.key);
      if (i < 0) return state;
      const merged: Field = { ...def.fields[i]!, ...action.patch, key: action.key };
      // Remove properties explicitly set to undefined
      for (const k of Object.keys(action.patch) as Array<keyof Field>) if (action.patch[k] === undefined) delete merged[k];
      const fields = def.fields.slice();
      fields[i] = merged;
      let next: FormDefinition = { ...def, fields };
      const wasOff = offPage(def.fields[i]!);
      if (wasOff !== offPage(merged)) {
        if (hasPages(next) && offPage(merged)) next = { ...next, steps: next.steps!.map((s) => ({ ...s, fields: s.fields.filter((k) => k !== action.key) })) };
        next = normalize(next);
      }
      return edit(state, next, state.selection, action.coalesce ? `field:${action.key}:${Object.keys(action.patch).join(',')}` : null);
    }

    case 'renameField': {
      const { from, to } = action;
      if (from === to || !def.fields.some((f) => f.key === from) || def.fields.some((f) => f.key === to)) return state;
      if (!/^[a-z][a-z0-9_]{0,39}$/.test(to)) return state;
      const sel: Selection = state.selection?.kind === 'field' && state.selection.key === from ? { kind: 'field', key: to } : state.selection;
      return edit(state, renameInDefinition(def, from, to), sel);
    }

    case 'removeField': {
      const i = def.fields.findIndex((f) => f.key === action.key);
      if (i < 0) return state;
      let next: FormDefinition = {
        ...def,
        fields: def.fields.filter((f) => f.key !== action.key),
        ...(def.steps && { steps: def.steps.map((s) => ({ ...s, fields: s.fields.filter((k) => k !== action.key) })) }),
      };
      // Drop conditions that referred to the field
      next = rewriteConditions(next, (leaf) => (leaf.field === action.key ? null : (leaf as Condition)));
      const neighbour = next.fields[Math.min(i, next.fields.length - 1)];
      return edit(state, next, neighbour ? { kind: 'field', key: neighbour.key } : null);
    }

    case 'duplicateField': {
      const f = def.fields.find((x) => x.key === action.key);
      if (!f) return state;
      const copy: Field = { ...structuredClone(f), key: keyFromLabel(f.key, def.fields.map((x) => x.key)) };
      const page = pageOfField(def, f.key);
      const pages = pagesOf(def);
      const index = (pages.find((p) => p.id === page)?.fields.indexOf(f.key) ?? -1) + 1;
      return builderReducer(state, { type: 'insertField', field: copy, ...(page && page !== '__all__' && { page }), index });
    }

    case 'moveField': {
      const page = action.page === '__all__' ? undefined : action.page;
      const next = place(def, action.key, page, action.index);
      return edit(state, next, { kind: 'field', key: action.key });
    }

    case 'moveFieldBy': {
      const field = def.fields.find((f) => f.key === action.key);
      if (!field || offPage(field)) return state;
      const pages = pagesOf(def);
      const p = pages.findIndex((x) => x.fields.includes(action.key));
      const page = pages[p]!;
      const i = page.fields.indexOf(action.key);
      const j = i + action.delta;
      if (j >= 0 && j < page.fields.length) {
        return builderReducer(state, { type: 'moveField', key: action.key, page: page.id, index: j });
      }
      // Across a page boundary: to the end of the previous page or the start of the next
      const q = p + (action.delta < 0 ? -1 : 1);
      if (q < 0 || q >= pages.length) return state;
      return builderReducer(state, { type: 'moveField', key: action.key, page: pages[q]!.id, index: action.delta < 0 ? pages[q]!.fields.length : 0 });
    }

    case 'setWidth':
      return builderReducer(state, { type: 'updateField', key: action.key, patch: { width: action.width === 'full' ? undefined : action.width } });

    case 'setLayout': {
      if ((def.layout ?? 'steps') === action.layout) return state;
      return edit(state, normalize({ ...def, layout: action.layout }));
    }

    case 'enablePages': {
      if (hasPages(def)) return state;
      const fields = def.fields.filter((f) => !offPage(f)).map((f) => f.key);
      const next = normalize({ ...def, layout: 'steps', steps: [{ id: uniqueId('page-1', idsOf(def)), title: 'Page 1', fields }] });
      return edit(state, next);
    }

    case 'disablePages': {
      if (!def.steps?.length) return state;
      const { steps: _s, ...rest } = def;
      void _s;
      return edit(state, rest, state.selection?.kind === 'step' ? null : state.selection);
    }

    case 'addStep': {
      let base = def;
      if (!hasPages(def)) {
        base = normalize({ ...def, layout: 'steps', steps: [{ id: uniqueId('page-1', idsOf(def)), title: 'Page 1', fields: def.fields.filter((f) => !offPage(f)).map((f) => f.key) }] });
      }
      const steps = base.steps!;
      const n = steps.length + 1;
      const id = uniqueId(`page-${n}`, idsOf(base));
      const step: Step = { id, title: action.title ?? `Page ${n}`, fields: [] };
      const at = action.after ? steps.findIndex((s) => s.id === action.after) + 1 : steps.length;
      const next = { ...base, steps: [...steps.slice(0, at || steps.length), step, ...steps.slice(at || steps.length)] };
      return edit(state, next, { kind: 'step', id });
    }

    case 'updateStep': {
      if (!def.steps?.some((s) => s.id === action.id)) return state;
      const steps = def.steps.map((s) => {
        if (s.id !== action.id) return s;
        const merged = { ...s, ...action.patch } as Step;
        for (const k of Object.keys(action.patch) as Array<keyof Step>) if ((action.patch as Record<string, unknown>)[k] === undefined) delete merged[k];
        return merged;
      });
      return edit(state, { ...def, steps }, state.selection, action.coalesce ? `step:${action.id}:${Object.keys(action.patch).join(',')}` : null);
    }

    case 'renameStep': {
      const { from, to } = action;
      if (!def.steps?.some((s) => s.id === from) || idsOf(def).has(to) || !/^[a-z0-9][a-z0-9_-]{0,39}$/i.test(to)) return state;
      const steps = def.steps.map((s) => ({
        ...(s.id === from ? { ...s, id: to } : s),
        ...(s.next && { next: s.next.map((r) => (r.goto === from ? { ...r, goto: to } : r)) }),
      }));
      return edit(state, { ...def, steps }, state.selection?.kind === 'step' && state.selection.id === from ? { kind: 'step', id: to } : state.selection);
    }

    case 'removeStep': {
      const steps = def.steps ?? [];
      const i = steps.findIndex((s) => s.id === action.id);
      if (i < 0) return state;
      if (steps.length === 1) return builderReducer(state, { type: 'disablePages' });
      const removed = steps[i]!;
      const rest = steps.filter((s) => s.id !== action.id).map((s) => (s.next ? { ...s, next: s.next.filter((r) => r.goto !== action.id) } : s));
      // Its fields join the previous page (or the next one, for the first page)
      const host = rest[Math.max(0, i - 1)]!;
      const hostIndex = rest.indexOf(host);
      rest[hostIndex] = { ...host, fields: i === 0 ? [...removed.fields, ...host.fields] : [...host.fields, ...removed.fields] };
      return edit(state, normalize({ ...def, steps: rest }), { kind: 'step', id: host.id });
    }

    case 'moveStep': {
      const steps = (def.steps ?? []).slice();
      const i = steps.findIndex((s) => s.id === action.id);
      if (i < 0) return state;
      const j = Math.max(0, Math.min(action.index, steps.length - 1));
      if (i === j) return state;
      const [s] = steps.splice(i, 1);
      steps.splice(j, 0, s!);
      return edit(state, normalize({ ...def, steps }));
    }

    case 'addEnding': {
      const endings = def.endings ?? [];
      const id = uniqueId(`ending-${endings.length + 1}`, idsOf(def));
      const ending: Ending = { id, title: 'Thank you!', message: 'Your response has been received.' };
      return edit(state, { ...def, endings: [...endings, ending] }, { kind: 'ending', id });
    }

    case 'updateEnding': {
      if (!def.endings?.some((e) => e.id === action.id)) return state;
      const endings = def.endings.map((e) => {
        if (e.id !== action.id) return e;
        const merged = { ...e, ...action.patch } as Ending;
        for (const k of Object.keys(action.patch) as Array<keyof Ending>) if ((action.patch as Record<string, unknown>)[k] === undefined) delete merged[k];
        return merged;
      });
      return edit(state, { ...def, endings }, state.selection, action.coalesce ? `ending:${action.id}:${Object.keys(action.patch).join(',')}` : null);
    }

    case 'removeEnding': {
      if (!def.endings?.some((e) => e.id === action.id)) return state;
      const endings = def.endings.filter((e) => e.id !== action.id);
      const steps = def.steps?.map((s) => (s.next ? { ...s, next: s.next.filter((r) => r.goto !== action.id) } : s));
      return edit(state, { ...def, endings, ...(steps && { steps }) }, null);
    }

    case 'moveEnding': {
      const endings = (def.endings ?? []).slice();
      const i = endings.findIndex((e) => e.id === action.id);
      if (i < 0) return state;
      const j = Math.max(0, Math.min(action.index, endings.length - 1));
      if (i === j) return state;
      const [e] = endings.splice(i, 1);
      endings.splice(j, 0, e!);
      return edit(state, { ...def, endings });
    }

    case 'undo': {
      const prev = state.past[state.past.length - 1];
      if (!prev) return state;
      return {
        ...state,
        definition: prev,
        past: state.past.slice(0, -1),
        future: [state.definition, ...state.future],
        lastCoalesce: null,
        revision: state.revision + 1,
        selection: keepSelection(state.selection, prev),
      };
    }

    case 'redo': {
      const next = state.future[0];
      if (!next) return state;
      return {
        ...state,
        definition: next,
        past: [...state.past, state.definition],
        future: state.future.slice(1),
        lastCoalesce: null,
        revision: state.revision + 1,
        selection: keepSelection(state.selection, next),
      };
    }
  }
}

function keepSelection(sel: Selection, def: FormDefinition): Selection {
  if (!sel) return null;
  if (sel.kind === 'field') return def.fields.some((f) => f.key === sel.key) ? sel : null;
  if (sel.kind === 'step') return def.steps?.some((s) => s.id === sel.id) ? sel : null;
  if (sel.kind === 'ending') return def.endings?.some((e) => e.id === sel.id) ? sel : null;
  return sel;
}

export const canUndo = (s: BuilderState) => s.past.length > 0;
export const canRedo = (s: BuilderState) => s.future.length > 0;
export const isDirty = (s: BuilderState) => s.revision !== s.savedRevision;

/** Map validateDefinition's messages to the field, step or ending they are about. */
export function problemsByTarget(def: FormDefinition, errors: string[]): { fields: Record<string, string[]>; steps: Record<string, string[]>; endings: Record<string, string[]>; form: string[] } {
  const out = { fields: {} as Record<string, string[]>, steps: {} as Record<string, string[]>, endings: {} as Record<string, string[]>, form: [] as string[] };
  const keys = new Set(def.fields.map((f) => f.key));
  for (const e of errors) {
    const step = /^step ([^:]+):/.exec(e);
    const ending = /^ending ([^:]+):/.exec(e);
    const field = /^([a-z][a-z0-9_]*):/.exec(e);
    const dup = /^duplicate key "([^"]+)"/.exec(e) ?? /^field "([^"]+)" is on more/.exec(e);
    if (step) (out.steps[step[1]!] ??= []).push(e.slice(step[0].length).trim());
    else if (ending) (out.endings[ending[1]!] ??= []).push(e.slice(ending[0].length).trim());
    else if (field && keys.has(field[1]!)) (out.fields[field[1]!] ??= []).push(e.slice(field[0].length).trim());
    else if (dup && keys.has(dup[1]!)) (out.fields[dup[1]!] ??= []).push(e);
    else out.form.push(e);
  }
  return out;
}

