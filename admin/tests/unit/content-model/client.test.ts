import { describe, expect, it } from 'vitest';
import { bodyOf, ModelError, type Edit, type ModelThing } from '@/lib/content-model/client';
import { changeLines, curly, refusalWords, sourceWords, summaryLines } from '@/lib/content-model/words';

const thing = (over: Partial<ModelThing>): ModelThing => ({ kind: 'page-types', id: '1', key: 'tour', name: 'Tour', description: '', fields: [], components: {}, seo: undefined, version: 1, count: 0, usedBy: [], differsIn: [], ...over });
const edit = (over: Partial<Edit> = {}): Edit => ({ name: 'Tour', description: '', fields: [{ key: 'a', type: 'short_text' }], seo: undefined, renames: {}, ...over });

describe('the body of a change', () => {
  it('holds only definitions that are the page type’s own: a copy of the library would freeze it', () => {
    const library = [thing({ kind: 'components', key: 'hero' }), thing({ kind: 'components', key: 'quote', differsIn: ['tour'] })];
    const type = thing({ components: { hero: { fields: [] }, quote: { fields: [] }, old: { fields: [] } } });
    expect(Object.keys((bodyOf(type, edit(), library).schema as { components: object }).components)).toEqual(['quote', 'old']);
    expect(bodyOf(thing({ components: { hero: { fields: [] } } }), edit(), library)).toEqual({ schema: { fields: edit().fields } });
  });
  it('keeps SEO settings the screen has no input for, and leaves out emptied ones', () => {
    expect(bodyOf(thing({}), edit({ seo: { url_pattern: '/t/{slug}', title_template: '', og_type: 'article', schema_type: null }, renames: { b: 'a' } }), [])).toEqual({ schema: { fields: edit().fields, seo: { url_pattern: '/t/{slug}', og_type: 'article' } }, renames: { b: 'a' } });
  });
  it('of a component has no schema, and says when a name was emptied', () => {
    expect(bodyOf(thing({ kind: 'components' }), edit({ name: ' ' }), [])).toEqual({ name: null, description: null, fields: edit().fields });
  });
});

describe('words', () => {
  it('say what happens to content', () => {
    const c = { path: 'price', name: 'Price', versions: 2 };
    expect(changeLines({ renamed: [{ ...c, items: 1, to: 'cost' }], retired: [{ ...c, items: 0, reason: 'removed' }], converted: [{ ...c, items: 3, from: 'short_text', to: 'wysiwyg' }], added: ['x'], items: 4 })).toEqual([
      'Price (price) becomes “cost”. Its value moves in 1 item.', 'Price (price) changes from short text to rich text. Its value is converted in 3 items.', 'Price (price) is removed. No item has a value in it.', 'New: “x”.',
    ]);
    expect(changeLines(null)).toEqual([]);
  });
  it('say what a version changed', () => {
    expect(summaryLines({ added: ['a'], removed: [], renamed: [{ from: 'b', to: 'c' }], changed: [{ path: 'd', settings: ['maxLength', 'label'] }], reordered: ['e'], settings: ['name', 'seo'] })).toEqual(['Added “a”', 'Renamed “b” to “c”', 'Changed “d”: longest text, label', 'Changed the order of fields', 'Changed the name and the SEO settings']);
    expect(sourceWords({ source: 'restore', restored_from: 3 })).toBe('Restored version 3');
  });
  it('say a field that gets its earlier type back once, and name a field that comes back', () => {
    const c = { path: 'summary', versions: 1 };
    expect(changeLines({ renamed: [], converted: [], added: [], items: 1, retired: [{ ...c, name: 'Summary', items: 0, reason: 'type_changed' }], restored: [{ ...c, items: 1 }, { path: 'fee', items: 2, versions: 2 }] })).toEqual([
      'Summary (summary) gets the type it had before, with its value in 1 item.', '“fee” comes back, with its value in 2 items.',
    ]);
  });
  it('call the first version of something made here Created', () => {
    expect(sourceWords({ source: 'change', restored_from: null, number: 1 })).toBe('Created');
    expect(sourceWords({ source: 'change', restored_from: null, number: 2 })).toBe('Changed');
    expect(sourceWords({ source: 'import', restored_from: null, number: 1 })).toBe('Imported');
  });
  it('use the quotes of the screen for what the API says', () => {
    expect(curly('Sites that read "level" have to read the new key. Send another `key`.')).toBe('Sites that read “level” have to read the new key. Send another key.');
  });
});

describe('a refusal, in the words of the screen', () => {
  const refused = (status: number, code: string | undefined, message: string, problems: string[] = []) => refusalWords(new ModelError(status, message, code, problems), [{ key: 'title', name: 'Title', type: 'short_text' }, { key: 'stops', name: 'Stops', type: 'repeater', fields: [{ key: 'place', type: 'short_text' }] }]);
  it('says what to do about a key that is taken', () => {
    expect(refused(409, 'FIELD_KEY_TAKEN', 'There is a field "stops" there now. Send another `key` to restore this one under.').message).toBe('There is a field “stops” now. Put this one back under another key.');
  });
  it('speaks of removed fields, putting back and deleting for good', () => {
    expect(refused(409, 'RETIRED_FIELDS_INSIDE', '"stops" has retired fields inside it (stops.note). Restore or purge them first.').message)
      .toBe('“stops” has removed fields inside it (stops.note). Put them back or delete them for good under Removed fields first.');
    expect(refused(409, 'RETIRED_FIELDS_INSIDE', 'Blocks of "hero" are kept in the retired field "old". Restore or purge it before removing "blocks".').message)
      .toBe('Blocks of “hero” are kept in the removed field “old”. Put it back or delete it for good under Removed fields before you remove “blocks”.');
  });
  it('names the field a problem is in, not its number', () => {
    expect(refused(422, 'VALIDATION', 'Invalid request body', ['fields[0].colour: Unknown property', 'fields[1].fields[0]: Too deep', 'seo.x: Unknown property'])).toEqual({
      message: 'This can’t be saved as it is.', problems: ['Title (colour): Unknown property', 'Stops → place: Too deep', 'seo.x: Unknown property'],
    });
  });
  it('keeps a shared component out of API words, and passes on what it does not know', () => {
    expect(refused(409, 'COMPONENT_SHARED', 'The component "hero" is also used by guide. To change it for all of them, use PATCH /v2/admin/components/hero/.').message).toBe('The component “hero” is shared with other page types. Change it under Components, or give this page type its own there with “Make it separate…”.');
    expect(refused(409, 'STALE_MODEL', 'Ada saved a newer version while you were editing. Nothing was saved. Load it, and make your change again.').message).toBe('Ada saved a newer version while you were editing. Nothing was saved.');
    expect(refused(409, 'SOMETHING_NEW', 'A new "reason"').message).toBe('A new “reason”');
    expect(refusalWords(new Error('boom')).message).toBe('boom');
    expect(refusalWords('?').message).toBe('Something went wrong. Try again.');
  });
});
