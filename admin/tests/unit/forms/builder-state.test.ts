import { describe, expect, it } from 'vitest';
import { validateDefinition, type FormDefinition } from '@loomwork-cms/forms';
import {
  builderReducer,
  canRedo,
  canUndo,
  initialState,
  isDirty,
  pagesOf,
  problemsByTarget,
  type BuilderAction,
  type BuilderState,
} from '@/lib/forms/builder-state';
import { keyFromLabel, newField, operatorsFor, searchPalette, widthForCols } from '@/lib/forms/fields';

const run = (state: BuilderState, ...actions: BuilderAction[]) => actions.reduce(builderReducer, state);
const keys = (s: BuilderState) => s.definition.fields.map((f) => f.key);

const paged: FormDefinition = {
  version: 1,
  layout: 'steps',
  fields: [
    { key: 'name', type: 'short_text', label: 'Name' },
    { key: 'email', type: 'email', label: 'Email' },
    { key: 'topic', type: 'single_choice', label: 'Topic', options: [{ value: 'a', label: 'A' }, { value: 'b', label: 'B' }] },
    { key: 'guests', type: 'number', label: 'Guests', show_if: { all: [{ field: 'topic', op: 'eq', value: 'a' }] } },
    { key: 'utm', type: 'hidden', source: 'query' },
  ],
  steps: [
    { id: 'who', title: 'Who', fields: ['name', 'email'] },
    { id: 'what', title: 'What', fields: ['topic', 'guests'], next: [{ when: { all: [{ field: 'topic', op: 'eq', value: 'b' }] }, goto: 'end-b' }] },
  ],
  endings: [{ id: 'end-b', title: 'B' }, { id: 'end', title: 'Thanks' }],
};

describe('field catalog', () => {
  it('makes unique keys from labels', () => {
    expect(keyFromLabel('Your email', [])).toBe('your_email');
    expect(keyFromLabel('Your email', ['your_email'])).toBe('your_email_2');
    expect(keyFromLabel('123 go', [])).toBe('field_123_go');
  });

  it('gives choice fields starter options and valid keys', () => {
    const f = newField('dropdown', []);
    expect(f.options).toHaveLength(3);
    expect(validateDefinition({ fields: [f] }).ok).toBe(true);
  });

  it('searches the palette by label and keyword', () => {
    expect(searchPalette('star').map((t) => t.type)).toContain('rating');
    expect(searchPalette('utm').map((t) => t.type)).toEqual(['hidden']);
  });

  it('snaps resize widths to the nearest column span', () => {
    expect(widthForCols(6)).toBe('half');
    expect(widthForCols(5)).toBe('third');
    expect(widthForCols(12)).toBe('full');
  });

  it('offers operators that fit the field type', () => {
    expect(operatorsFor('number')).toContain('gt');
    expect(operatorsFor('short_text')).not.toContain('gt');
    expect(operatorsFor('multi_choice')).toContain('contains');
    expect(operatorsFor('file')).toEqual(['empty', 'not_empty']);
  });
});

describe('builder reducer: fields', () => {
  it('adds a field from the palette, selects it, and can undo and redo', () => {
    let s = run(initialState(), { type: 'addField', fieldType: 'email' });
    expect(keys(s)).toEqual(['email']);
    expect(s.selection).toEqual({ kind: 'field', key: 'email' });
    expect(isDirty(s)).toBe(true);
    s = run(s, { type: 'addField', fieldType: 'email' });
    expect(keys(s)).toEqual(['email', 'email_2']);
    s = run(s, { type: 'undo' });
    expect(keys(s)).toEqual(['email']);
    expect(canRedo(s)).toBe(true);
    s = run(s, { type: 'redo' });
    expect(keys(s)).toEqual(['email', 'email_2']);
  });

  it('adds a field at a position on a given page', () => {
    const s = run(initialState(paged), { type: 'addField', fieldType: 'phone', page: 'who', index: 1 });
    expect(s.definition.steps![0]!.fields).toEqual(['name', 'phone', 'email']);
    expect(keys(s).slice(0, 3)).toEqual(['name', 'phone', 'email']);
  });

  it('reorders within a page and moves between pages', () => {
    let s = run(initialState(paged), { type: 'moveField', key: 'email', page: 'who', index: 0 });
    expect(s.definition.steps![0]!.fields).toEqual(['email', 'name']);
    s = run(s, { type: 'moveField', key: 'name', page: 'what', index: 1 });
    expect(s.definition.steps![0]!.fields).toEqual(['email']);
    expect(s.definition.steps![1]!.fields).toEqual(['topic', 'name', 'guests']);
    // fields follow page order; hidden fields stay last
    expect(keys(s)).toEqual(['email', 'topic', 'name', 'guests', 'utm']);
  });

  it('moves with the keyboard across page boundaries', () => {
    let s = run(initialState(paged), { type: 'moveFieldBy', key: 'email', delta: 1 });
    expect(s.definition.steps![1]!.fields[0]).toBe('email');
    s = run(s, { type: 'moveFieldBy', key: 'email', delta: -1 });
    expect(s.definition.steps![0]!.fields).toEqual(['name', 'email']);
    // first field cannot move further up
    const start = initialState(paged);
    expect(run(start, { type: 'moveFieldBy', key: 'name', delta: -1 })).toBe(start);
  });

  it('reorders a single-page form', () => {
    const def: FormDefinition = { layout: 'single', fields: [newField('short_text', []), newField('email', [])] };
    const s = run(initialState(def), { type: 'moveField', key: 'email', index: 0 });
    expect(keys(s)).toEqual(['email', 'short_text']);
  });

  it('edits properties; typing in one property is a single undo step', () => {
    let s = initialState(paged);
    for (const label of ['F', 'Fu', 'Ful', 'Full name']) s = run(s, { type: 'updateField', key: 'name', patch: { label }, coalesce: true });
    expect(s.definition.fields[0]!.label).toBe('Full name');
    expect(s.past).toHaveLength(1);
    s = run(s, { type: 'undo' });
    expect(s.definition.fields[0]!.label).toBe('Name');
  });

  it('removes a property set to undefined', () => {
    const s = run(initialState(paged), { type: 'updateField', key: 'guests', patch: { show_if: undefined } });
    expect('show_if' in s.definition.fields[3]!).toBe(false);
  });

  it('renames a key everywhere it is referenced', () => {
    const def: FormDefinition = {
      ...paged,
      fields: [...paged.fields, { key: 'total', type: 'calculation', formula: '{guests} * 45' }],
    };
    const s = run(initialState(def), { type: 'select', selection: { kind: 'field', key: 'topic' } }, { type: 'renameField', from: 'topic', to: 'subject' });
    expect(keys(s)).toContain('subject');
    expect(s.definition.fields.find((f) => f.key === 'guests')!.show_if).toEqual({ all: [{ field: 'subject', op: 'eq', value: 'a' }] });
    expect(s.definition.steps![1]!.fields).toContain('subject');
    expect(s.definition.steps![1]!.next![0]!.when).toEqual({ all: [{ field: 'subject', op: 'eq', value: 'b' }] });
    expect(s.selection).toEqual({ kind: 'field', key: 'subject' });
    const r = run(initialState(def), { type: 'renameField', from: 'guests', to: 'people' });
    expect(r.definition.fields.find((f) => f.key === 'total')!.formula).toBe('{people} * 45');
  });

  it('refuses invalid or duplicate keys', () => {
    const s = initialState(paged);
    expect(run(s, { type: 'renameField', from: 'name', to: 'email' })).toBe(s);
    expect(run(s, { type: 'renameField', from: 'name', to: 'Bad Key' })).toBe(s);
  });

  it('deletes a field and the conditions that used it', () => {
    const s = run(initialState(paged), { type: 'removeField', key: 'topic' });
    expect(keys(s)).not.toContain('topic');
    expect(s.definition.fields.find((f) => f.key === 'guests')!.show_if).toBeUndefined();
    expect(s.definition.steps![1]!.next).toEqual([]);
    expect(validateDefinition(s.definition).ok).toBe(true);
  });

  it('duplicates a field right after the original with a new key', () => {
    const s = run(initialState(paged), { type: 'duplicateField', key: 'name' });
    expect(s.definition.steps![0]!.fields).toEqual(['name', 'name_2', 'email']);
    expect(s.selection).toEqual({ kind: 'field', key: 'name_2' });
  });

  it('sets widths on the grid (full clears the property)', () => {
    let s = run(initialState(paged), { type: 'setWidth', key: 'name', width: 'half' });
    expect(s.definition.fields[0]!.width).toBe('half');
    s = run(s, { type: 'setWidth', key: 'name', width: 'full' });
    expect(s.definition.fields[0]!.width).toBeUndefined();
  });

  it('takes admin-only fields off their page', () => {
    const s = run(initialState(paged), { type: 'updateField', key: 'email', patch: { admin_only: true } });
    expect(s.definition.steps![0]!.fields).toEqual(['name']);
    expect(keys(s).slice(-2)).toEqual(['email', 'utm']);
  });
});

describe('builder reducer: pages and endings', () => {
  it('turns a one-question-per-screen form into pages and back', () => {
    const def: FormDefinition = { layout: 'steps', fields: [newField('short_text', []), newField('email', [])] };
    let s = run(initialState(def), { type: 'addStep' });
    expect(s.definition.steps!.map((x) => x.fields)).toEqual([['short_text', 'email'], []]);
    s = run(s, { type: 'disablePages' });
    expect(s.definition.steps).toBeUndefined();
  });

  it('adds, renames and reorders pages', () => {
    let s = run(initialState(paged), { type: 'addStep', title: 'Extras', after: 'who' });
    expect(s.definition.steps!.map((x) => x.title)).toEqual(['Who', 'Extras', 'What']);
    s = run(s, { type: 'moveStep', id: 'what', index: 0 });
    expect(s.definition.steps!.map((x) => x.id)[0]).toBe('what');
    expect(keys(s).slice(0, 2)).toEqual(['topic', 'guests']);
    s = run(s, { type: 'renameStep', from: 'who', to: 'about-you' });
    expect(s.definition.steps!.some((x) => x.id === 'about-you')).toBe(true);
  });

  it('keeps the fields of a removed page on the previous page', () => {
    const s = run(initialState(paged), { type: 'removeStep', id: 'what' });
    expect(s.definition.steps).toHaveLength(1);
    expect(s.definition.steps![0]!.fields).toEqual(['name', 'email', 'topic', 'guests']);
  });

  it('adds, edits, reorders and removes endings, dropping jumps to them', () => {
    let s = run(initialState(paged), { type: 'addEnding' });
    const id = (s.selection as { id: string }).id;
    s = run(s, { type: 'updateEnding', id, patch: { title: 'Bye' } }, { type: 'moveEnding', id, index: 0 });
    expect(s.definition.endings![0]).toMatchObject({ id, title: 'Bye' });
    s = run(s, { type: 'removeEnding', id: 'end-b' });
    expect(s.definition.steps![1]!.next).toEqual([]);
  });

  it('reports pages for the canvas', () => {
    expect(pagesOf(paged).map((p) => p.id)).toEqual(['who', 'what']);
    expect(pagesOf({ layout: 'single', fields: paged.fields })[0]!.fields).toEqual(['name', 'email', 'topic', 'guests']);
  });

  it('tracks undo availability and saved state', () => {
    let s = run(initialState(paged), { type: 'addEnding' });
    expect(canUndo(s)).toBe(true);
    s = run(s, { type: 'markSaved', revision: s.revision });
    expect(isDirty(s)).toBe(false);
  });
});

describe('problemsByTarget', () => {
  it('maps definition errors to fields, steps and endings', () => {
    const p = problemsByTarget(paged, [
      'topic: choices need options',
      'step what: goto "x" is not a step or ending',
      'ending end: redirect_url must be an http(s) URL',
      'duplicate key "name"',
      'at most 200 fields',
    ]);
    expect(p.fields.topic).toEqual(['choices need options']);
    expect(p.fields.name).toHaveLength(1);
    expect(p.steps.what).toHaveLength(1);
    expect(p.endings.end).toHaveLength(1);
    expect(p.form).toEqual(['at most 200 fields']);
  });
});
