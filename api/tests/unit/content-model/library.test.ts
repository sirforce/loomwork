/** Spec 079, 4.2: the component library's rules, and how renames travel. */
import { describe, expect, it } from 'vitest';
import { carriedRenames, commonDefinitions, definitionOf, namesIn, renameBlocks, renameInSchema, usedBy, withComponents, type RenameRow } from '../../../src/modules/content-model/library.js';

const f = (key: string, more: object = {}) => ({ key, type: 'short_text', ...more });
const picker = (key: string, components: string[]) => ({ key, type: 'component_picker', components });
const row = (n: number, renames: Record<string, string>): RenameRow => ({ origin_key: `r${n}`, key: 'tour', renamed_from: null, renames });
const fields = (...keys: string[]) => ({ fields: keys.map((k) => f(k)) });

describe('components a type uses', () => {
  const library = new Map([['hero', definitionOf({ fields: [picker('buttons', ['button'])] })], ['button', definitionOf({ fields: [f('label')] })], ['quote', definitionOf({ fields: [] })]]);
  it('are filled in from the library, with those they name', () => {
    const schema = withComponents({ fields: [{ key: 'days', type: 'repeater', fields: [picker('sections', ['hero'])] }] }, library);
    expect(Object.keys(schema.components!).sort()).toEqual(['button', 'hero']);
    expect([...usedBy(schema)].sort()).toEqual(['button', 'hero']);
  });
  it('a definition the type carries is left alone, and a component that shows itself again ends', () => {
    const own = { fields: [picker('sections', ['hero'])], components: { hero: { fields: [picker('more', ['hero'])] } } };
    expect(withComponents(own, library)).toBe(own);
    expect([...usedBy(own)]).toEqual(['hero']);
  });
  it('a component field without a name shows the component of its key', () => {
    expect([...namesIn([{ key: 'hero', type: 'component' }, { key: 'x', type: 'component', fields: [] }])]).toEqual(['hero']);
  });
  it('renames a component everywhere a type names it', () => {
    const schema = renameInSchema({ fields: [picker('s', ['hero', 'quote']), { key: 'hero', type: 'component' }], components: { hero: { fields: [] }, quote: { fields: [picker('x', ['hero'])] } } }, 'hero', 'banner');
    expect(schema).toEqual({ fields: [picker('s', ['banner', 'quote']), { key: 'hero', type: 'component', component: 'banner' }], components: { banner: { fields: [] }, quote: { fields: [picker('x', ['banner'])] } } });
    expect(renameBlocks([{ type: 'hero', fields: { a: 1 } }, { hero: { a: 2 } }, { type: 'quote' }, 'x'], 'hero', 'banner')).toEqual([{ type: 'banner', fields: { a: 1 } }, { banner: { a: 2 } }, { type: 'quote' }, 'x']);
  });
  it('the definition most types have is the shared one, then the first type\'s', () => {
    const t = (slug: string, key: string) => ({ slug, schema: { components: { hero: { fields: [f(key)] } } } });
    expect(commonDefinitions([t('a', 'x'), t('b', 'y'), t('c', 'y')]).get('hero')!.fields[0]!.key).toBe('y');
    expect(commonDefinitions([t('b', 'y'), t('a', 'x')]).get('hero')!.fields[0]!.key).toBe('x');
  });
});

describe('renames carried to another environment', () => {
  it('one, and a chain as one step', () => {
    expect(carriedRenames(fields('a'), fields('b'), [row(1, { a: 'b' })])).toEqual({ a: 'b' });
    expect(carriedRenames(fields('a'), fields('c'), [row(1, { a: 'b' }), row(2, { b: 'c' })])).toEqual({ a: 'c' });
  });
  it('a swap, once', () => {
    const swap = [row(1, { a: 'b', b: 'a' })];
    expect(carriedRenames(fields('a', 'b'), fields('b', 'a'), swap)).toEqual({ a: 'b', b: 'a' });
    expect(carriedRenames(fields('a', 'b'), fields('b', 'a'), swap, new Set(['r1']))).toEqual({});
  });
  it('inside a list that was renamed too, whichever came first', () => {
    const days = (key: string, inner: string) => ({ fields: [{ key, type: 'repeater', fields: [f(inner)] }] });
    expect(carriedRenames(days('days', 'place'), days('legs', 'town'), [row(1, { days: 'legs' }), row(2, { 'legs.place': 'town' })])).toEqual({ days: 'legs', 'days.place': 'town' });
    expect(carriedRenames(days('days', 'place'), days('legs', 'town'), [row(1, { 'days.place': 'town' }), row(2, { days: 'legs' })])).toEqual({ days: 'legs', 'days.place': 'town' });
  });
  it('not where it was made here already, or the new field is gone again', () => {
    expect(carriedRenames(fields('b'), fields('b'), [row(1, { a: 'b' })])).toEqual({});
    expect(carriedRenames(fields('a'), fields('z'), [row(1, { a: 'b' })])).toEqual({});
  });
  it('not onto a field that is here and stays', () => {
    expect(carriedRenames(fields('a', 'b'), fields('b'), [row(1, { a: 'b' })])).toEqual({});
  });
  it('a known one again where this side was put back to before it, but not onto a new field of the old name', () => {
    const known = new Set(['r1']);
    expect(carriedRenames(fields('a'), fields('b'), [row(1, { a: 'b' })], known)).toEqual({ a: 'b' });
    expect(carriedRenames(fields('a'), fields('a', 'b'), [row(1, { a: 'b' })], known)).toEqual({});
  });
});
