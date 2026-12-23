import { describe, expect, it } from 'vitest';
import { describeChange, inTheWay, lineage, renamesBack, without } from '../../../src/modules/content-model/history-diff.js';
import type { Schema } from '../../../src/modules/content-model/groups.js';

const text = (key: string, more: object = {}) => ({ key, type: 'short_text', ...more });
const list = (key: string, ...fields: object[]) => ({ key, type: 'repeater', fields });
const schema = (...fields: object[]) => ({ fields }) as unknown as Schema;
const step = (definition: Schema, renames: Record<string, string> = {}) => ({ definition, renames });

describe('describeChange', () => {
  it('names what was added, removed, renamed, changed and moved, at any depth', () => {
    const before = { name: 'Tour', definition: { ...schema(text('a'), text('b'), list('days', text('spot'), text('note'))), seo: { url_pattern: '/a' } } };
    const after = { name: 'Trip', definition: { ...schema(list('legs', text('stop', { required: true })), text('a', { name: 'A' }), text('c')), seo: { url_pattern: '/b' } } };
    expect(describeChange(before, after, { days: 'legs', 'days.spot': 'stop' })).toEqual({
      added: ['c'], removed: ['b', 'days.note'], renamed: [{ from: 'days', to: 'legs' }, { from: 'days.spot', to: 'legs.stop' }],
      changed: [{ path: 'a', settings: ['label'] }, { path: 'legs.stop', settings: ['required'] }], reordered: [''], settings: ['name', 'seo'],
    });
  });

  it('tells a key that another field took over from the field that had it', () => {
    expect(describeChange({ name: null, definition: schema(text('a'), text('b')) }, { name: null, definition: schema(text('b')) }, { a: 'b' })).toMatchObject({ renamed: [{ from: 'a', to: 'b' }], removed: ['b'], added: [] });
  });
});

describe('lineage', () => {
  it('follows chains, swaps and renamed lists', () => {
    const places = lineage([
      step(schema(text('a'), text('b'), list('days', text('spot')))),
      step(schema(text('b'), text('a'), list('days', text('stop'))), { a: 'b', b: 'a', 'days.spot': 'stop' }),
      step(schema(text('c'), text('a'), list('legs', text('stop'))), { b: 'c', days: 'legs' }),
    ]);
    expect(Object.fromEntries(places)).toEqual({ a: 'c', b: 'a', days: 'legs', 'days.spot': 'legs.stop' });
    expect(renamesBack(places)).toEqual({ c: 'a', a: 'b', legs: 'days', 'legs.stop': 'spot' });
  });

  it('loses a field that was removed or changed into something else, also when its key is in use again', () => {
    expect(Object.fromEntries(lineage([step(schema(text('a'), text('n'))), step(schema(text('n', { type: 'number' }))), step(schema(text('a'), text('n', { type: 'number' })))]))).toEqual({});
  });
});

it('finds the fields that have to make way, and takes them out', () => {
  const now = schema(text('b'), text('a'), list('days', text('x'), text('y')));
  const paths = inTheWay(now, { b: 'a', 'days.x': 'y' });
  expect(paths).toEqual(['a', 'days.y']);
  expect(without(now, paths)).toEqual(schema(text('b'), list('days', text('x'))));
  expect(inTheWay(now, { a: 'b', b: 'a' })).toEqual([]);
});
