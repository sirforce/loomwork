import { describe, expect, it } from 'vitest';
import { fallbackLabel, fieldValue, itemTitle, pagePath, parsePagePath, pickerWords, referenceTarget, storedList, toStored } from '@/lib/references';

describe('reference fields: what the schema says and how values are stored', () => {
  it('reads what a field points at, in the schema\'s own words and in the older ones', () => {
    expect(referenceTarget({ reference_type: 'page', page_type: 'brew-guide', multiple: true })).toEqual({ kind: 'page', pageType: 'brew-guide' });
    expect(referenceTarget({ reference_type: 'page' })).toEqual({ kind: 'page', pageType: null });
    expect(referenceTarget({ reference_type: 'collection', collection_key: 'products' })).toEqual({ kind: 'collection', collection: 'products' });
    expect(referenceTarget({ reference_type: 'collection' })).toBeNull();
    expect(referenceTarget({ reference: 'pages' })).toEqual({ kind: 'page', pageType: null });
    expect(referenceTarget({ reference: 'faqs' })).toEqual({ kind: 'collection', collection: 'faqs' });
    expect(referenceTarget({})).toEqual({ kind: 'page', pageType: null });
    expect(referenceTarget({ reference_type: 'something-else' })).toBeNull();
  });

  it('a page is stored as its path, a collection item as its number', () => {
    expect(pagePath('brew-guide', 'pour-over')).toBe('/v2/pages/brew-guide/pour-over/');
    expect(pagePath(null, 'about')).toBe('/v2/pages/*/about/');
    expect(parsePagePath('/v2/pages/brew-guide/pour-over/')).toEqual({ pageType: 'brew-guide', slug: 'pour-over' });
    expect(parsePagePath('/v2/pages/*/about')).toEqual({ pageType: '*', slug: 'about' });
    expect(parsePagePath('https://elsewhere.example/x')).toBeNull();
  });

  it('reads a list or a single value, whatever an earlier editor or an expanded read left there', () => {
    const page = { kind: 'page', pageType: 'brew-guide' } as const;
    const items = { kind: 'collection', collection: 'products' } as const;
    expect(storedList(['/v2/pages/brew-guide/pour-over/', '/v2/pages/brew-guide/cold-brew/'], page)).toEqual(['/v2/pages/brew-guide/pour-over/', '/v2/pages/brew-guide/cold-brew/']);
    expect(storedList('/v2/pages/brew-guide/pour-over/', page)).toEqual(['/v2/pages/brew-guide/pour-over/']);
    expect(storedList([3, 7, 3, '12'], items)).toEqual([3, 7, 12]);
    for (const nothing of [null, undefined, '', []]) expect(storedList(nothing, page)).toEqual([]);
    // The object the old picker wrote, and an expanded reference
    expect(toStored({ type: 'pages', slug: 'pour-over', title: 'Pour over' }, page)).toBe('/v2/pages/brew-guide/pour-over/');
    expect(toStored({ slug: 'pour-over', page_type: 'guide', fields: {} }, page)).toBe('/v2/pages/guide/pour-over/');
    expect(toStored({ meta: { id: 9, collection: 'products' }, name: 'Daybreak' }, items)).toBe(9);
    expect(toStored({ id: 4, title: 'x' }, items)).toBe(4);
    expect(storedList([{ nothing: true }, 1.5, true, { slug: '' }], page)).toEqual([]);
  });

  it('saves a list for a field that holds many, one value or nothing otherwise', () => {
    expect(fieldValue([3, 7], true)).toEqual([3, 7]);
    expect(fieldValue([], true)).toEqual([]);
    expect(fieldValue([3, 7], false)).toBe(3);
    expect(fieldValue([], false)).toBeNull();
  });

  it('never shows a blank for something it cannot name', () => {
    expect(fallbackLabel(12)).toEqual({ title: 'Item 12', detail: 'Not found in this collection' });
    expect(fallbackLabel('/v2/pages/brew-guide/gone/')).toEqual({ title: 'gone', detail: 'brew-guide (not found)' });
    expect(fallbackLabel('whatever')).toEqual({ title: 'whatever', detail: 'Not a page of this site' });
    expect(itemTitle({ meta: { id: 1 }, name: 'Daybreak blend', notes: 'x' }, 1)).toBe('Daybreak blend');
    expect(itemTitle({ meta: { id: 2 }, question: 'Do you ship?' }, 2)).toBe('Do you ship?');
    expect(itemTitle({ meta: { id: 3 }, origin: 'Huila' }, 3)).toBe('Huila');
    expect(itemTitle({ meta: { id: 4 }, price: 12 }, 4)).toBe('Item 4');
  });

  it('words the picker', () => {
    expect(pickerWords({ kind: 'page', pageType: 'brew-guide' }, true)).toBe('Add a brew-guide page');
    expect(pickerWords({ kind: 'page', pageType: null }, false)).toBe('Select a page');
    expect(pickerWords({ kind: 'collection', collection: 'products' }, true)).toBe('Add from products');
    expect(pickerWords({ kind: 'collection', collection: 'products' }, false)).toBe('Select from products');
  });
});

import { namedFields, readableKey } from '@/lib/cms-api';

describe('fields always have a name to show', () => {
  it('uses the schema\'s name, and the key made readable when it has none', () => {
    expect(readableKey('recommended_coffees')).toBe('Recommended coffees');
    expect(readableKey('hero-image')).toBe('Hero image');
    expect(readableKey('x')).toBe('X');
    const named = namedFields([
      { key: 'headline', name: 'Headline', type: 'short_text' },
      { key: 'opening_hours', name: '  ', type: 'short_text' },
      { key: 'steps', type: 'repeater', fields: [{ key: 'step_text', type: 'long_text' } as never] } as never,
    ]);
    expect(named.map((f) => f.name)).toEqual(['Headline', 'Opening hours', 'Steps']);
    expect(named[2]!.fields![0]!.name).toBe('Step text');
  });
});
