import { describe, expect, it } from 'vitest';
import { addField, blankField, draftChanges, named, slugFrom, findField, keyFrom, moveField, problemsIn, removeField, renamesOf, seoKeysNow, seoRef, toDraft, toFields, updateDef, updateKey, updateLabel, type FieldDef } from '@/lib/content-model/draft';

const text = (key: string, more: object = {}): FieldDef => ({ key, type: 'short_text', ...more });
const FIELDS: FieldDef[] = [text('price', { name: 'Price', options: undefined }), { key: 'days', type: 'repeater', fields: [text('spot'), text('note')] }];
const uid = (draft: ReturnType<typeof toDraft>, was: string) => findField(draft, (f) => f.was === was)!.uid;

describe('the draft of a definition', () => {
  it('gives back what it was made of, and knows properties it has no input for', () => {
    const fields = [text('a', { default: 'x', allowedTypes: ['image/png'] }), ...FIELDS];
    expect(toFields(toDraft(fields))).toEqual(JSON.parse(JSON.stringify(fields)));
  });

  it('sends a renamed key as a rename, by the path the field had', () => {
    let d = toDraft(FIELDS);
    d = updateKey(d, uid(d, 'days'), 'legs');
    d = updateKey(d, uid(d, 'days.spot'), 'stop');
    d = addField(d, null, { ...blankField('number'), key: 'extra' });
    expect(renamesOf(d)).toEqual({ days: 'legs', 'days.spot': 'stop' });
    expect(toFields(d).map((f) => f.key)).toEqual(['price', 'legs', 'extra']);
    // Back to its old key: no rename
    expect(renamesOf(updateKey(d, uid(d, 'days'), 'days'))).toEqual({ 'days.spot': 'stop' });
  });

  it('makes the key of a new field from its label, until someone types one; a saved field keeps its key', () => {
    let d = addField(toDraft(FIELDS), null, blankField('short_text'));
    const added = d.at(-1)!.uid;
    d = updateLabel(d, added, 'Größe & 2nd Price!');
    expect(d.at(-1)!.key).toBe('grosse_2nd_price');
    d = updateKey(d, added, 'size');
    d = updateLabel(d, added, 'Other');
    expect(d.at(-1)!.key).toBe('size');
    expect(updateLabel(d, uid(d, 'price'), 'Cost')[0]).toMatchObject({ key: 'price', def: { name: 'Cost' } });
    expect(keyFrom('Price', ['price', 'price_2'])).toBe('price_3');
    expect(keyFrom('2024', [])).toBe('field_2024');
  });

  it('adds, moves and removes at any depth', () => {
    let d = toDraft(FIELDS);
    const days = uid(d, 'days');
    d = addField(d, days, { ...blankField('boolean'), key: 'open' });
    d = moveField(d, findField(d, (f) => f.key === 'open')!.uid, 0);
    d = removeField(d, uid(d, 'days.note'));
    expect(toFields(d)[1]!.fields!.map((f) => f.key)).toEqual(['open', 'spot']);
  });

  it('leaves out settings that were emptied', () => {
    let d = toDraft([text('a', { name: 'A', description: 'Help', maxLength: 5, required: true })]);
    d = updateDef(d, d[0]!.uid, { name: '', description: '  ', maxLength: undefined, required: false });
    expect(toFields(d)).toEqual([text('a')]);
  });
});

describe('changing the type of a field', () => {
  it('and back brings its fields back, and leaves nothing of the type between', () => {
    let d = toDraft(FIELDS);
    const days = uid(d, 'days');
    d = updateDef(d, days, { type: 'component' });
    d = updateDef(d, days, { component: 'hero' });
    expect(toFields(d)[1]).toEqual({ key: 'days', type: 'component', component: 'hero' });
    d = updateDef(d, days, { type: 'reference', reference_type: 'page', multiple: true });
    expect(toFields(d)[1]).toEqual({ key: 'days', type: 'reference', reference_type: 'page', multiple: true });
    d = updateDef(d, days, { type: 'repeater' });
    expect(toFields(d)).toEqual(JSON.parse(JSON.stringify(FIELDS)));
  });
});

it('keeps empty settings that were saved that way', () => {
  const fields = [text('a', { required: false, description: '', default: false })];
  let d = toDraft(fields);
  expect(toFields(d)).toEqual(fields);
  d = updateLabel(d, d[0]!.uid, 'A');
  expect(toFields(d)).toEqual([{ ...fields[0], name: 'A' }]);
});

it('SEO settings follow the field they name, saved or new', () => {
  let d = addField(toDraft(FIELDS), null, blankField('media'));
  const added = d.at(-1)!;
  const seo = { description_field: seoRef(d[0]!), image_field: seoRef(added), og_type: 'x' };
  expect(seo.description_field).toBe('fields.price');
  d = updateKey(updateLabel(d, added.uid, 'Photo'), uid(d, 'price'), 'cost');
  expect(seoKeysNow(seo, d)).toEqual({ description_field: 'fields.cost', image_field: 'fields.photo', og_type: 'x' });
  expect(seoKeysNow(seo, removeField(d, added.uid)).image_field).toBeNull();
  expect(seoKeysNow({ image_field: 'photo' }, d)).toEqual({ image_field: 'photo' });
});

describe('problemsIn', () => {
  const known = { pageTypes: ['tour'], collections: ['faq'], components: ['hero'] };
  const said = (...fields: FieldDef[]) => [...problemsIn(toDraft(fields), known).values()].flat();
  it('does not hold up a change for what was saved that way', () => {
    const start = toDraft([{ key: 'r', type: 'reference', reference_type: 'collection', collection_key: 'gone' }, { key: 'any', type: 'reference' }, { key: 'd', type: 'dropdown' }]);
    expect(problemsIn(updateLabel(start, start[0]!.uid, 'R'), known, start).size).toBe(0);
    expect(problemsIn(updateDef(start, start[0]!.uid, { collection_key: 'other' }), known, start).size).toBe(1);
  });
  it('refuses the key of a field that was just taken out: its values would turn up in the new one', () => {
    const start = toDraft([...FIELDS, text('other')]);
    const without = removeField(start, uid(start, 'price'));
    const all = (d: typeof start) => [...problemsIn(d, known, start).values()].flat();
    expect(all(addField(without, null, { ...blankField('short_text'), key: 'price' }))[0]).toMatch(/just took out/);
    expect(all(updateKey(without, uid(start, 'other'), 'price'))[0]).toMatch(/just took out/);
    // Its own key back, a swap, and the key of a field that was renamed are all fine
    expect(all(updateKey(updateKey(start, uid(start, 'price'), 'other'), uid(start, 'other'), 'price'))).toEqual([]);
    expect(all(addField(updateKey(start, uid(start, 'price'), 'cost'), null, { ...blankField('short_text'), key: 'price' }))).toEqual([]);
  });
  it('lets a component offer itself, and not hold itself', () => {
    const self = { ...known, self: 'hero' };
    const of = (f: FieldDef) => [...problemsIn(toDraft([f]), self).values()].flat();
    expect(of({ key: 'p', type: 'component_picker', components: ['hero'] })).toEqual([]);
    expect(of({ key: 'c', type: 'component', component: 'hero' })[0]).toMatch(/hold itself/);
  });
  it('says what the API would refuse, in words', () => {
    expect(said(text('a'), text('a'))).toEqual(['Two fields here have the key “a”.', 'Two fields here have the key “a”.']);
    expect(said(text('Bad key'))[0]).toMatch(/small letters/);
    expect(said({ key: 'd', type: 'dropdown' })[0]).toMatch(/at least one choice/);
    expect(said({ key: 'd', type: 'dropdown', options: [{ label: 'Red', value: '' }, 'Blue'] })).toEqual(['Every choice needs a value.']);
    expect(said(text('a', { maxLength: 1.5 }))[0]).toMatch(/whole number/);
    expect(said({ key: 'r', type: 'reference' })[0]).toMatch(/what it points to/i);
    expect(said({ key: 'r', type: 'reference', reference_type: 'collection', collection_key: 'gone' })[0]).toMatch(/“gone”/);
    expect(said({ key: 'c', type: 'component' })[0]).toMatch(/component/);
    expect(said({ key: 'n', type: 'number', min: 5, max: 1 })[0]).toMatch(/smallest/);
    expect(said({ key: 'p', type: 'component_picker', components: ['hero'] }, { key: 'r', type: 'reference', reference: 'pages' }, { key: 'l', type: 'repeater', fields: [text('a')] })).toEqual([]);
  });
});

describe('the slug of a new type or component', () => {
  it('is the name in small letters and hyphens, digits first too', () => {
    expect(slugFrom('Blog Post')).toBe('blog-post');
    expect(slugFrom('404 page')).toBe('404-page');
    expect(slugFrom('Ünïcode Straße!')).toBe('unicode-strasse');
    expect(slugFrom('日本語')).toBe('');
  });
  it('starts with a letter where one is needed (a component)', () => {
    expect(slugFrom('3 columns', true)).toBe('block-3-columns');
    expect(slugFrom('Hero', true)).toBe('hero');
  });
});

describe('what a draft would lose when it is discarded', () => {
  const start = toDraft(FIELDS);
  it('is nothing when nothing changed', () => expect(draftChanges(start, start)).toEqual([]));
  it('names new, removed, renamed, changed and moved fields', () => {
    let d = updateKey(start, uid(start, 'price'), 'cost');
    d = updateDef(d, uid(start, 'days.spot'), { description: 'Where' });
    d = removeField(d, uid(start, 'days.note'));
    d = addField(d, null, { ...blankField('short_text'), key: 'subtitle', def: { type: 'short_text', name: 'Subtitle' } });
    expect(draftChanges(start, d)).toEqual(['New field “Subtitle”', 'Removed “note”', 'New key for “Price”: “price” becomes “cost”', 'Changed settings of “spot”']);
    expect(draftChanges(start, moveField(start, uid(start, 'days'), 0))).toEqual(['Changed the order of fields']);
  });
});

describe('a name with its key', () => {
  it('is shown when the name is known and differs', () => {
    const known = { pageTypes: ['tour'], collections: ['faq'], components: ['hero'], names: { pageTypes: { tour: 'Tour' }, collections: { faq: 'faq' }, components: {} } };
    expect(named(known, 'pageTypes', 'tour')).toBe('Tour (tour)');
    expect(named(known, 'collections', 'faq')).toBe('faq');
    expect(named(known, 'components', 'hero')).toBe('hero');
  });
});
