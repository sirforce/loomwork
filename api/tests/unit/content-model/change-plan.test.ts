/** Spec 079, 4.4: what a change to a type means for its content. */
import { describe, expect, it } from 'vitest';
import { converted, planChange, renameInSeo } from '../../../src/modules/content-model/change-plan.js';
import { mapGroups, type Schema } from '../../../src/modules/content-model/groups.js';

const text = (key: string) => ({ key, type: 'short_text' });
const type: Schema = {
  fields: [text('price'), { key: 'days', type: 'repeater', fields: [text('place'), { key: 'stops', type: 'repeater', fields: [text('name')] }] }, { key: 'sections', type: 'component_picker', components: ['hero'] }],
  components: { hero: { fields: [text('headline')] } },
};
const changed = (edit: (s: any) => void) => { const s = structuredClone(type); edit(s); return s; };

describe('planChange', () => {
  it('finds nothing to do for labels, order and rules', () => {
    const plan = planChange(type, changed((s) => { s.fields.reverse(); s.fields[2].name = 'Price'; s.fields[2].required = true; }));
    expect([plan.renames.size, plan.retire, plan.convert, plan.added]).toEqual([0, [], [], []]);
  });

  it('retires a field that is gone, or whose type cannot hold the values, at any depth', () => {
    const plan = planChange(type, changed((s) => { s.fields[0].type = 'number'; s.fields[1].fields[1].fields = [text('title')]; s.components.hero.fields = []; }));
    expect(plan.retire.map((r) => [r.container, r.key, r.reason])).toEqual([['', 'price', 'type_changed'], ['days.stops', 'name', 'removed'], ['components.hero', 'headline', 'removed']]);
    expect(plan.added).toEqual(['days.stops.title']);
  });

  it('follows renames, also of what holds a group, and lets two fields swap keys', () => {
    const plan = planChange(type, changed((s) => { s.fields[1].key = 'legs'; s.fields[1].fields[0].key = 'town'; }), { days: 'legs', 'days.place': 'town' });
    expect(plan.retire).toEqual([]);
    expect(plan.moved.get('days.stops')).toBe('legs.stops');
    const two: Schema = { fields: [text('a'), text('b')] };
    expect(planChange(two, two, { a: 'b', b: 'a' }).renames.get('')).toEqual(new Map([['a', 'b'], ['b', 'a']]));
  });

  it('refuses a rename that cannot be done, and says which', () => {
    const problems = (after: Schema, renames: Record<string, string>) => { try { planChange(type, after, renames); return null; } catch (e) { return JSON.stringify((e as { details: unknown }).details); } };
    expect(problems(type, { nothing: 'x' })).toContain('renames.nothing');
    expect(problems(type, { price: 'cost' })).toContain('has no field');
    expect(problems(changed((s) => s.fields.shift()), { price: 'days' })).toContain('already');
    expect(problems(changed((s) => { s.fields[0] = { key: 'cost', type: 'number' }; }), { price: 'cost' })).toContain('cannot hold');
  });
});

it('plain text keeps its meaning as rich text', () => {
  expect(converted('a < b\nc\n\nd & e', 'to_html')).toBe('<p>a &lt; b<br>c</p><p>d &amp; e</p>');
  expect(converted('/v2/pages/a/b/', 'to_list')).toEqual(['/v2/pages/a/b/']);
});

it('SEO settings follow a renamed field', () => {
  // Settings the same save changed are left as they were written
  expect(renameInSeo({ image_field: 'fields.price', description_field: 'price', title_template: '{item.price} new', url_pattern: null }, new Map([['price', 'cost']]), { image_field: 'fields.price', description_field: 'price', title_template: '{item.price}' })).toEqual({ image_field: 'fields.cost', description_field: 'cost', title_template: '{item.price} new', url_pattern: null });
  const seo = { title_template: '{price} {title} {item.price:label} | {site_name}', url_pattern: '/x/{fields.price}/{price}', json_ld_map: { offers: 'fields.price' }, image_field: 'fields.priced' };
  expect(renameInSeo(seo, new Map([['price', 'cost'], ['title', 'x']]))).toEqual({ title_template: '{cost} {title} {item.cost:label} | {site_name}', url_pattern: '/x/{fields.cost}/{price}', json_ld_map: { offers: 'fields.cost' }, image_field: 'fields.priced' });
});

it('mapGroups visits every group with its place', () => {
  const seen: string[] = [];
  mapGroups({ days: [{ place: 'x', stops: [{ name: 'y' }] }], sections: [{ type: 'hero', fields: { headline: 'h' } }, { hero: { headline: 'old' } }, { type: 'gone', fields: {} }] }, type, (g) => seen.push(`${g.container}|${g.at}`));
  expect(seen).toEqual(['days.stops|days[0].stops[0].', 'days|days[0].', 'components.hero|sections[0].', 'components.hero|sections[1].', '|']);
});

it('looks inside a list that is in a component', () => {
  const schema = (...keys: string[]) => ({ fields: [], components: { hero: { fields: [{ key: 'slides', type: 'repeater', fields: keys.map((key) => ({ key, type: 'short_text' })) }] } } });
  const plan = planChange(schema('label', 'note'), schema('title'), { 'components.hero.slides.label': 'title' });
  expect(plan.renames.get('components.hero.slides')).toEqual(new Map([['label', 'title']]));
  expect(plan.retire).toMatchObject([{ container: 'components.hero.slides', key: 'note' }]);
});
