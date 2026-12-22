import { describe, expect, it } from 'vitest';
import { checkContent, contentReferences, type ContentSchema } from '../src/index.js';

const schema: ContentSchema = {
  fields: [
    { key: 'title', name: 'Title', type: 'short_text', required: true },
    { key: 'body', type: 'wysiwyg' },
    { key: 'price', type: 'number', min: 1, max: 10 },
    { key: 'size', type: 'dropdown', options: ['s', { label: 'Large', value: 'l' }] },
    { key: 'sold_out', type: 'boolean', required: true },
    { key: 'photos', type: 'media', multiple: true },
    { key: 'days', type: 'repeater', fields: [{ key: 'name', type: 'short_text', required: true }, { key: 'stops', type: 'repeater', fields: [{ key: 'place', type: 'short_text', required: true }] }] },
    { key: 'hero', type: 'component', component: 'hero' },
    { key: 'sections', type: 'component_picker', components: ['hero', 'quote'] },
    { key: 'guide', type: 'reference', reference_type: 'page', page_type: 'guide' },
    { key: 'faqs', type: 'reference', reference_type: 'collection', collection_key: 'faq', multiple: true },
  ],
  components: {
    hero: { fields: [{ key: 'headline', type: 'short_text', required: true }, { key: 'link', type: 'reference', reference_type: 'page' }] },
    quote: { fields: [{ key: 'text', type: 'long_text' }] },
    unused: { fields: [] },
  },
};
const found = (fields: Record<string, unknown>, options?: Parameters<typeof checkContent>[2]) => checkContent({ title: 'T', ...fields }, schema, options).map((p) => `${p.path}: ${p.code}`);

describe('checkContent', () => {
  it('finds nothing wrong with complete content', () => {
    expect(
      found({
        body: '<p>Hi</p>', price: 10, size: 'l', sold_out: false, photos: ['https://x.test/a.jpg'],
        days: [{ name: 'Mon', stops: [{ place: 'Pier' }] }], hero: { headline: 'H' },
        sections: [{ type: 'quote', fields: { text: 'x' } }, { hero: { headline: 'old shape' } }],
        guide: '/v2/pages/guide/a/', faqs: [1, 2],
      })
    ).toEqual([]);
  });

  it('counts nothing, blanks, empty lists and empty rich text as missing, but not false or 0', () => {
    for (const empty of [undefined, null, '', '   ']) expect(checkContent({ title: empty }, schema).map((p) => p.code)).toEqual(['required']);
    const one = (type: string, value: unknown) => checkContent({ a: value }, { fields: [{ key: 'a', type, required: true }] }).length;
    expect(one('media', [])).toBe(1);
    expect(one('wysiwyg', '<p></p>')).toBe(1);
    expect(one('wysiwyg', '<p>&nbsp;<br></p>')).toBe(1);
    expect(one('wysiwyg', '<p><img src="a.jpg"></p>')).toBe(0);
    expect(one('number', 0)).toBe(0);
    expect(one('boolean', false)).toBe(0);
    expect(one('boolean', undefined)).toBe(0);
  });

  it('checks numbers and choices', () => {
    expect(found({ price: 0 })).toEqual(['price: below_min']);
    expect(found({ price: 11 })).toEqual(['price: above_max']);
    expect(found({ price: '5' })).toEqual(['price: not_a_number']);
    expect(found({ size: 'xl' })).toEqual(['size: not_a_choice']);
    expect(found({ price: null, size: '' })).toEqual([]);
  });

  it('names unknown fields at every depth, and lets the caller allow some at the top', () => {
    expect(found({ extra: 1, days: [{ name: 'a', extra: 1 }], hero: { headline: 'h', extra: 1 } })).toEqual(['days[0].extra: unknown_field', 'hero.extra: unknown_field', 'extra: unknown_field']);
    expect(checkContent({ title: 'x' }, { fields: [] }, { builtIn: ['title'] })).toEqual([]);
  });

  it('looks inside repeaters, components and sections', () => {
    expect(found({ days: [{ name: 'a' }, { stops: [{}] }] })).toEqual(['days[1].name: required', 'days[1].stops[0].place: required']);
    expect(found({ hero: {} })).toEqual(['hero.headline: required']);
    expect(found({ sections: [{ type: 'quote', fields: {} }, { type: 'hero', fields: {} }] })).toEqual(['sections[1].headline: required']);
  });

  it('does not ask for the fields of a component that was left out', () => {
    expect(found({ hero: null })).toEqual([]);
  });

  it('refuses sections the picker does not offer, and values of the wrong shape', () => {
    expect(found({ sections: [{ type: 'unused', fields: {} }, { type: 'gone', fields: {} }] })).toEqual(['sections[0]: unknown_component', 'sections[1]: unknown_component']);
    expect(found({ sections: 'x', days: {}, hero: 'x', guide: 'Guide', faqs: ['1'] })).toEqual(['days: wrong_shape', 'hero: wrong_shape', 'sections: wrong_shape', 'guide: wrong_shape', 'faqs[0]: wrong_shape']);
  });

  it('says what is wrong without repeating the value', () => {
    const [p] = checkContent({ title: 'T', size: 'secret' }, schema);
    expect(p).toEqual({ path: 'size', code: 'not_a_choice', message: 'size is not one of the choices' });
    expect(checkContent({}, schema)[0]!.message).toBe('Title is required');
  });

  it('is safe with property names that every object has', () => {
    expect(checkContent(JSON.parse('{"title":"T","__proto__":1,"constructor":2}'), schema).map((p) => p.path).sort()).toEqual(['__proto__', 'constructor']);
    expect(found({ sections: [{ type: 'constructor', fields: {} }] })).toEqual(['sections[0]: unknown_component']);
  });

  it('stays quick on long text without tags closing', () => {
    const start = Date.now();
    checkContent({ title: 'T', body: '<'.repeat(100_000) }, { fields: [{ key: 'title', type: 'short_text' }, { key: 'body', type: 'wysiwyg', required: true }] });
    expect(Date.now() - start).toBeLessThan(200);
  });
});

describe('checkContent over what is stored already', () => {
  const old = { title: 'T', gone: { b: 1, a: 2 }, days: [{ name: 'Mon', left: 'x' }] };
  const left = (fields: Record<string, unknown>) => checkContent(fields, schema, { stored: old }).map((p) => `${p.path}: ${p.code}`);

  it('lets a field pass that the type no longer has, while its value stays as it was', () => {
    expect(left({ ...old, gone: { a: 2, b: 1 } })).toEqual([]);
    // Moved with its row
    expect(left({ ...old, days: [{ name: 'Sun' }, { name: 'Mon', left: 'x' }] })).toEqual([]);
  });

  it('refuses a new or changed value there, and everything else as before', () => {
    expect(left({ ...old, gone: 'other' })).toEqual(['gone: unknown_field']);
    expect(left({ ...old, days: [{ name: 'Mon', left: 'y' }] })).toEqual(['days[0].left: unknown_field']);
    expect(left({ ...old, title: '', more: 1 })).toEqual(['title: required', 'more: unknown_field']);
  });
});

describe('contentReferences', () => {
  it('lists what content points at, with what each field asks for', () => {
    expect(contentReferences({ guide: '/v2/pages/guide/a/', faqs: [3, 4], sections: [{ type: 'hero', fields: { headline: 'h', link: '/v2/pages/x/b/' } }] }, schema)).toEqual([
      { path: 'sections[0].link', kind: 'page', page_type: 'x', slug: 'b', wants: null },
      { path: 'guide', kind: 'page', page_type: 'guide', slug: 'a', wants: 'guide' },
      { path: 'faqs[0]', kind: 'collection_item', id: 3, wants: 'faq' },
      { path: 'faqs[1]', kind: 'collection_item', id: 4, wants: 'faq' },
    ]);
  });
});
