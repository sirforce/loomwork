import { describe, expect, it } from 'vitest';
import { resolveSeoText, resolveTextWith, seoVariable, validateSeoTemplate, hasSeoVariables, SEO_VARIABLES, type SeoVariableScope } from '../src/index.js';

const scope: SeoVariableScope = {
  item: { title: 'Cold brew at home', slug: 'cold-brew', summary: 'Twelve hours, no heat.', fields: { city: 'Rotterdam', price: 12, vegan: true, reviewer: 'Ada', empty: '', nothing: null, list: ['a'], nested: { deep: 'Deep value' }, title: 'A field called title' } },
  site: { name: 'Ember & Oak', separator: ' | ' },
  type: { name: 'Guide' },
  locale: 'fr-CA',
  pageNumber: 3,
};
const r = (template: string, over: Partial<SeoVariableScope> = {}) => resolveSeoText(template, { ...scope, ...over });

describe('every variable', () => {
  it.each([
    ['{item.slug}', 'cold-brew'],
    ['{item.summary}', 'Twelve hours, no heat.'],
    ['{item.city}', 'Rotterdam'],
    ['{item.price}', '12'],
    ['{item.vegan}', 'true'],
    ['{site.name}', 'Ember & Oak'],
    ['{type.name}', 'Guide'],
    ['{locale}', 'fr-CA'],
    ['{page_number}', '3'],
    // The names a title template had before
    ['{slug}', 'cold-brew'],
    ['{summary}', 'Twelve hours, no heat.'],
    ['{site_name}', 'Ember & Oak'],
    ['{fields.city}', 'Rotterdam'],
    ['{fields.nested.deep}', 'Deep value'],
    ['{title}{separator}{site_name}', 'Cold brew at home | Ember & Oak'],
  ])('%s is %s', (template, expected) => {
    expect(r(template)).toBe(expected);
  });

  it('{item.title} is the item\'s title, whatever a field called title holds', () => {
    expect(r('{item.title}')).toBe('Cold brew at home');
    for (const title of ['', null, { en: 'x' }, ['x']]) expect(r('{item.title} | {site.name}', { item: { title: 'About', fields: { title } } })).toBe('About | Ember & Oak');
    // With no title of its own, a field of that name is what there is
    expect(r('{item.title}', { item: { fields: { title: 'From the field' } } })).toBe('From the field');
    expect(r('{item.title}', { item: { title: 'Cold brew at home', fields: {} } })).toBe('Cold brew at home');
    expect(r('{title}')).toBe('Cold brew at home');
    // A post has no fields
    expect(r('{item.title}: {item.summary}', { item: { title: 'News', summary: 'Short.' } })).toBe('News: Short.');
  });

  it('lists what exists', () => {
    expect(SEO_VARIABLES.map((v) => v.name)).toEqual(['item.title', 'item.slug', 'item.summary', 'item.<field>', 'site.name', 'type.name', 'locale', 'page_number']);
  });
});

describe('missing values', () => {
  it.each([
    ['{item.title} | {item.missing} | {site.name}', 'Cold brew at home | Ember & Oak'],
    ['{item.empty} | {item.city} | {site.name}', 'Rotterdam | Ember & Oak'],
    ['{item.city} | {site.name} | {item.nothing}', 'Rotterdam | Ember & Oak'],
    ['{item.empty} | {item.nothing} | {item.missing}', ''],
    ['{item.empty} - {item.city} — {item.nothing} · {site.name}', 'Rotterdam — Ember & Oak'], // the first separator after a word stays
    ['{item.city}, {item.empty}: travel guide', 'Rotterdam: travel guide'],
    ['{item.city}, {item.empty} | {site.name}', 'Rotterdam | Ember & Oak'],
    ['{item.city}: {item.empty}', 'Rotterdam'],
    ['{item.city}, {item.empty} guide', 'Rotterdam, guide'],
    ['{item.city}|{item.empty}|{site.name}', 'Rotterdam|Ember & Oak'],
    ['«{item.empty}» {item.city}', 'Rotterdam'],
    ['{item.city} "{item.empty}"', 'Rotterdam'],
    ['Review by {item.missing} | {site.name}', 'Review by | Ember & Oak'],
    ['{item.list} | {item.nested} | {site.name}', 'Ember & Oak'],
    // Spacing that no gap touched is the author's
    ['  {item.city}   {item.empty}   guide  ', '  Rotterdam   guide  '],
    ['{item.empty}{item.city}', 'Rotterdam'],
    ['{item.city} ({item.empty})', 'Rotterdam'],
    ['{item.city} ({item.empty}) | {site.name}', 'Rotterdam | Ember & Oak'],
  ])('%s becomes %j', (template, expected) => {
    expect(r(template)).toBe(expected);
  });

  it('page 1 and no page are empty', () => {
    expect(r('Blog {page_number} | {site.name}', { pageNumber: 1 })).toBe('Blog | Ember & Oak');
    expect(r('Blog {page_number} | {site.name}', { pageNumber: null })).toBe('Blog | Ember & Oak');
    expect(r('Blog | {page_number} | {site.name}', { pageNumber: undefined })).toBe('Blog | Ember & Oak');
    expect(r('Blog | {page_number}', { pageNumber: 2.9 })).toBe('Blog | 2');
    expect(r('{page_number}', { pageNumber: -4 })).toBe('');
  });

  it('drops the site\'s own separator too, and leaves separators the author doubled', () => {
    expect(r('{item.city} ~ {item.empty} ~ {site.name}', { site: { name: 'Ember & Oak', separator: ' ~ ' } })).toBe('Rotterdam ~ Ember & Oak');
    expect(r('{item.city} | | {site.name}')).toBe('Rotterdam | | Ember & Oak');
    expect(r('- {item.city}')).toBe('- Rotterdam');
  });

  it('without a site, a type or a locale', () => {
    expect(resolveSeoText('{item.title} | {site.name} | {type.name} | {locale}', { item: { title: 'Alone' } })).toBe('Alone');
  });
});

describe('values are text, and are not expanded again', () => {
  it('a value containing braces stays as it is', () => {
    const tricky = { ...scope, item: { title: 'Use {site.name} and {item.secret} here', fields: { secret: 'S3CRET', city: '{item.secret}' } } };
    expect(resolveSeoText('{title} | {item.city}', tricky)).toBe('Use {site.name} and {item.secret} here | {item.secret}');
  });

  it('keeps unicode, removes control characters and line breaks', () => {
    expect(r('{item.city}', { item: { fields: { city: 'Zürich 東京 🎉 مرحبا' } } })).toBe('Zürich 東京 🎉 مرحبا');
    expect(r('{item.city} | {site.name}', { item: { fields: { city: 'Line one\nLine\ttwo\u0000\u202e' } } })).toBe('Line one Line two | Ember & Oak');
    expect(r('{item.city}', { item: { fields: { city: '<script>alert(1)</script> & "x"' } } })).toBe('<script>alert(1)</script> & "x"');
  });

  it('reads own properties only', () => {
    for (const name of ['item.constructor', 'item.toString', 'item.__proto__', 'fields.constructor.name', 'fields.__proto__.x']) expect(r(`x{${name}}x`)).toBe('xx');
    expect(seoVariable('item.a.b', scope).known).toBe(false);
  });
});

describe('a value is the value: tidying looks only at the template', () => {
  const v = (template: string, fields: Record<string, unknown>) => resolveSeoText(template, { item: { title: 'Title', fields }, site: { name: 'Site', separator: ' | ' } });
  it.each([
    ['{item.kicker} {item.name}', { kicker: '', name: '– The Return' }, '– The Return'],
    ['{item.name} {item.sub}', { name: 'Jazz /', sub: '' }, 'Jazz /'],
    ['{item.city} {item.sub}', { city: '', sub: '- B' }, '- B'],
    ['{item.name} | {site.name}', { name: 'A  B   C' }, 'A  B   C | Site'],
    ['{item.name} | {site.name}', { name: '10\u00a0km à Paris\u202f: guide' }, '10\u00a0km à Paris\u202f: guide | Site'],
    ['{item.name}\u00a0: {site.name}', { name: 'Guide' }, 'Guide\u00a0: Site'],
    ['{item.name} | {item.sub}', { name: 'AC/DC: 9:30 | live', sub: '' }, 'AC/DC: 9:30 | live'],
    ['{item.name}, {item.sub}', { name: 'Q&A:', sub: '' }, 'Q&A:'],
  ])('%j with %o is %j', (template, fields, expected) => {
    expect(v(template, fields)).toBe(expected);
  });

  it('the marker characters the resolver uses cannot be smuggled in by a value or a template', () => {
    expect(v('{item.name} | {item.sub}', { name: 'a\ue000b\ue0010\ue002c', sub: '' })).toBe('ab0c');
    expect(v('\ue0010\ue002 {item.name}', { name: 'N' })).toBe('0 N');
  });

  it('a modifier is not a variable: the text stays as written', () => {
    expect(v('{item.name:label} x', { name: 'N' })).toBe('{item.name:label} x');
  });
});

describe('text without variables', () => {
  it.each(['Plain title', '  spaced  out  ', 'A | | B', '{ not a variable }', '{}', '{123}', 'Price: {€12}', '', 'Tabs\tand\nlines'])('%j is returned as it was', (text) => {
    expect(r(text)).toBe(text);
    expect(hasSeoVariables(text)).toBe(false);
  });

  it('an unknown name is left as written', () => {
    expect(r('{nope} | {site.name}')).toBe('{nope} | Ember & Oak');
    expect(r('{nope}')).toBe('{nope}');
    expect(r('{item.a.b}')).toBe('{item.a.b}');
  });
});

describe('what can be saved', () => {
  it.each(['{item.title} | {site.name}', '{title}{separator}{site_name}', '{fields.name}, {fields.address.city}', '{type.name} {page_number} ({locale})', 'No variables', '{ prose }', '{item.anything}'])('%s is fine', (template) => {
    expect(validateSeoTemplate(template)).toEqual([]);
  });

  it.each([
    ['{nope}', /\{nope\} is not a variable/],
    ['{site.url}', /\{site\.url\} is not a variable/],
    ['{settings.secret}', /not a variable/],
    ['{env.DATABASE_URL}', /not a variable/],
    ['{item.a.b}', /not a variable/],
    ['{submission.id}', /not a variable/],
    ['{item.title:label}', /take no modifier/],
    ['{steps.x.output.y}', /not a variable/],
  ])('%s is refused', (template, message) => {
    expect(validateSeoTemplate(template).join(' ')).toMatch(message);
  });

  it('checks {item.<field>} against the type\'s fields when it knows them', () => {
    const fields = new Set(['city', 'price']);
    expect(validateSeoTemplate('{item.city} {item.title} {item.slug} {item.summary}', { fields })).toEqual([]);
    expect(validateSeoTemplate('{item.country}', { fields })).toEqual(['{item.country}: this type has no field "country"']);
    // Each problem once
    expect(validateSeoTemplate('{nope} {nope} {nope}')).toHaveLength(1);
  });
});

describe('the generic resolver', () => {
  const lookup = (name: string) => (name === 'a' ? { known: true, text: 'A' } : name === 'e' ? { known: true, text: ' ' } : { known: false, text: '' });
  it('is the forms resolver with another table', () => {
    expect(resolveTextWith('{a} and {e} and {x}', lookup)).toBe('A and and {x}');
    expect(resolveTextWith('{a}\n{e}\n{a}', lookup)).toBe('A\nA');
    expect(resolveTextWith('{a}\n{a}', lookup, { singleLine: true })).toBe('A\nA');
    expect(resolveTextWith('nothing here', lookup)).toBe('nothing here');
    expect(resolveTextWith('{a} | {e}', lookup, { separators: ['|'] })).toBe('A');
  });
});
