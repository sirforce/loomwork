/**
 * Spec 072: variables in SEO text.
 */
import { describe, it, expect } from 'vitest';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { resolveSeo } from '../../../src/modules/seo/resolve-seo.js';
import { seoFieldsSchema, siteSettingsSchema, templateProblems, typeSeoConfigSchema, changedTemplateProblems, fieldKeysOf } from '../../../src/modules/seo/seo.schemas.js';
import { parseSeoInput, seoData, storedSeoCopy } from '../../../src/modules/seo/seo-write.js';
import type { SeoFields, SeoItem, SiteSettings, TypeSeoConfig } from '../../../src/modules/seo/seo.types.js';

const site: SiteSettings = { name: 'Harbor Table', base_url: 'https://harbortable.example', default_locale: 'en', title_separator: ' | ' };
const dish: SeoItem = { kind: 'collection_item', slug: null, id: 7, type: 'menu', type_name: 'Menu', title: 'Chowder', fields: { name: 'Chowder', course: 'Starter', price: 9, chef: '', note: 'Ask about {item.price} {site.name}' }, published: null, updated: null };
const type: TypeSeoConfig = { url_pattern: '/menu/{id}' };
/** Values as the API stores them after a save: with the note of which fields hold variables. */
const saved = (seo: SeoFields | null): SeoFields | null => (seo ? ((seoData(null, seo as never).seo as SeoFields | undefined) ?? null) : null);
const resolve = (seo: SeoFields | null, over: { site?: SiteSettings; type?: TypeSeoConfig; item?: SeoItem; locale?: string; page?: number | null } = {}) =>
  resolveSeo(over.site ?? site, over.type ?? type, over.item ?? dish, saved(seo), over.locale ?? 'en', ['en'], null, null, over.page ?? null);
const resolveStored = (seo: SeoFields | null, over: { type?: TypeSeoConfig; item?: SeoItem } = {}) => resolveSeo(site, over.type ?? type, over.item ?? dish, seo, 'en', ['en']);

describe('an item\'s own SEO values', () => {
  it('fills variables in the title, the description and the share fields', () => {
    const r = resolve({ title: '{item.name} | {type.name} | {site.name}', description: '{item.course} on the {type.name}, {item.price} euro ({locale})', og_title: 'Try the {item.name}', og_description: '{item.course}: {item.name}', og_image: 'https://cdn.example/c.jpg', og_image_alt: 'A bowl of {item.name}' });
    expect(r.title).toBe('Chowder | Menu | Harbor Table');
    expect(r.description).toBe('Starter on the Menu, 9 euro (en)');
    expect(r.open_graph).toMatchObject({ title: 'Try the Chowder', description: 'Starter: Chowder', image_alt: 'A bowl of Chowder' });
    expect(r.twitter).toMatchObject({ title: 'Try the Chowder', description: 'Starter: Chowder', image_alt: 'A bowl of Chowder' });
    expect(r.meta_tags).toContainEqual({ name: 'description', content: 'Starter on the Menu, 9 euro (en)' });
    expect(r.meta_tags).toContainEqual({ property: 'og:title', content: 'Try the Chowder' });
  });

  it('removes an empty variable and the separator it leaves', () => {
    expect(resolve({ title: '{item.name} | {item.chef} | {site.name}' }).title).toBe('Chowder | Harbor Table');
    expect(resolve({ title: '{item.chef} | {item.name}' }).title).toBe('Chowder');
    expect(resolve({ title: '{item.name} | {site.name}' }, { site: { ...site, name: null } }).title).toBe('Chowder');
    // Nothing left of it: the next source is used
    expect(resolve({ title: '{item.chef}' }).title).toBe('Chowder');
    // (here: the start of the item's text, a value, which is shown as it is)
    expect(resolve({ description: '{item.chef}' }).description).toBe('Ask about {item.price} {site.name}');
  });

  it('never expands a value again, and leaves an unknown name as written', () => {
    expect(resolve({ title: '{item.note}' }).title).toBe('Ask about {item.price} {site.name}');
    expect(resolve({ title: '{nope} {item.name}' }).title).toBe('{nope} Chowder');
  });

  it('returns text without variables exactly as it was', () => {
    for (const text of ['Plain', '  padded  ', 'A | | B', '{ not one }']) expect(resolve({ title: text }).title).toBe(text);
  });

  it('{page_number} comes from the request, and is empty for page 1', () => {
    const seo = { title: '{item.name} {page_number} | {site.name}' };
    expect(resolve(seo, { page: 3 }).title).toBe('Chowder 3 | Harbor Table');
    expect(resolve(seo, { page: 1 }).title).toBe('Chowder | Harbor Table');
    expect(resolve(seo).title).toBe('Chowder | Harbor Table');
  });

  it('{type.name} is "Post" for a post, and a post has its title, slug and summary', () => {
    const post: SeoItem = { kind: 'post', slug: 'winter-menu', title: 'Our winter menu', fields: {}, summary: 'What we cook.', published: null, updated: null };
    const r = resolve({ title: '{type.name}: {item.title} ({item.slug})', description: '{item.summary} {item.anything}' }, { item: post, type: {} });
    expect(r.title).toBe('Post: Our winter menu (winter-menu)');
    expect(r.description).toBe('What we cook.');
  });
});

describe('templates of a type and of the site', () => {
  it('a title follows: the item, the type, the site default, the item\'s title', () => {
    const defaults = { ...site, seo_defaults: { title_template: '{item.title} · {site.name}', description_template: '{type.name}: {item.title}' } };
    expect(resolve({ title: 'Own' }, { site: defaults, type: { ...type, title_template: '{title} | {site_name}' } }).title).toBe('Own');
    expect(resolve(null, { site: defaults, type: { ...type, title_template: '{title} | {site_name}' } }).title).toBe('Chowder | Harbor Table');
    expect(resolve(null, { site: defaults }).title).toBe('Chowder · Harbor Table');
    expect(resolve(null).title).toBe('Chowder');
  });

  it('a description follows: the item, the type\'s field, the type\'s template, a summary, the site default, then what it always did', () => {
    const defaults = { ...site, seo_defaults: { description_template: 'On the {type.name} at {site.name}' } };
    const withTemplate = { ...type, description_template: '{item.course}, {item.price} euro' };
    expect(resolve({ description: 'Own' }, { site: defaults, type: withTemplate }).description).toBe('Own');
    expect(resolve(null, { site: defaults, type: { ...withTemplate, description_field: 'fields.course' } }).description).toBe('Starter');
    expect(resolve(null, { site: defaults, type: withTemplate }).description).toBe('Starter, 9 euro');
    expect(resolve(null, { site: defaults }).description).toBe('On the Menu at Harbor Table');
    // A template that comes out empty is no description: the next source is used
    expect(resolve(null, { site: defaults, type: { ...type, description_template: '{item.chef}' } }).description).toBe('On the Menu at Harbor Table');
    // A summary written for the one item comes before the site's pattern
    const post: SeoItem = { kind: 'post', slug: 'p', title: 'P', fields: {}, summary: 'Hand-written summary', published: null, updated: null };
    expect(resolve(null, { site: defaults, item: post, type: {} }).description).toBe('Hand-written summary');
    expect(resolve(null, { site: defaults, item: post, type: { description_template: '{item.title} in short' } }).description).toBe('P in short');
  });

  it('a title template still means what it meant, name by name', () => {
    const old = (title_template: string, fields: Record<string, unknown> = dish.fields) => resolveStored(null, { type: { ...type, title_template }, item: { ...dish, fields } }).title;
    expect(old('{title} | {site_name}')).toBe('Chowder | Harbor Table');
    expect(old('{title}{separator}{site_name}')).toBe('Chowder | Harbor Table');
    expect(old('{fields.name}, {fields.course} | {site_name}')).toBe('Chowder, Starter | Harbor Table');
    expect(old('{name} ({course}) #{id} {type}')).toBe('Chowder (Starter) #7 menu');
    // A field wins over a variable of the same name, as it did when there were no variables
    expect(old('{title} ({locale})', { locale: 'Paris office' })).toBe('Chowder (Paris office)');
    expect(old('Page {page_number} of {title}', { page_number: 7 })).toBe('Page 7 of Chowder');
    expect(old('{site}', { site: 'fieldsite' })).toBe('fieldsite');
    expect(old('{item.x}', { item: { x: 'via the field called item' }, x: 'direct' })).toBe('via the field called item');
    // Values go in exactly as they are: spacing, non-breaking spaces, a dash of their own, a list, an object
    expect(old('{name} | {site_name}', { name: 'A  B   C' })).toBe('A  B   C | Harbor Table');
    expect(old('{name} | {site_name}', { name: '10\u00a0km à Paris\u202f: guide' })).toBe('10\u00a0km à Paris\u202f: guide | Harbor Table');
    expect(old('{kicker} {name}', { kicker: '', name: '– The Return' })).toBe('– The Return');
    expect(old('{name} {sub}', { name: 'Jazz /', sub: '' })).toBe('Jazz /');
    expect(old('{tags} | {title}', { tags: ['a', 'b'] })).toBe('a,b | Chowder');
    expect(old('{title}\u00a0: {site_name}')).toBe('Chowder\u00a0: Harbor Table');
    expect(old('{title}\n|\n{site_name}')).toBe('Chowder\n|\n{site_name}'.replace('{site_name}', 'Harbor Table'));
    // What was nothing is still nothing, digits and all; what was never a name is still text
    expect(old('{0} {title} {1st}')).toBe('Chowder');
    expect(old('{$price} {title}')).toBe('{$price} Chowder');
    expect(old('{title:label} x')).toBe('{title:label} x');
    expect(old('{constructor}{__proto__}{title}')).toBe('Chowder');
    // The one thing that changes: what an empty name left hanging is tidied away
    expect(old('{title} | {nothing_here}')).toBe('Chowder');
    expect(old('{name}, {role} | {site_name}', { name: 'Ann' })).toBe('Ann | Harbor Table');
    // And names that were nothing can now be variables
    expect(old('{title} {locale} · {type.name}')).toBe('Chowder en · Menu');
  });

  it('a description from a template is text, and no longer than a description may be', () => {
    const rich = { ...dish, fields: { ...dish.fields, body: `<p>Hello <a href="x">world</a></p>${'<p>More words here.</p>'.repeat(200)}` } };
    const d = resolveStored(null, { type: { ...type, description_template: '{item.body}' }, item: rich }).description!;
    expect(d.startsWith('Hello world')).toBe(true);
    expect(d).not.toMatch(/[<>]/);
    expect(d.length).toBeLessThanOrEqual(501);
  });
});

describe('text stored before there were variables', () => {
  it('is shown exactly as it was written', () => {
    for (const text of ['How to use {title} and {slug} in templates', 'Use {locale} and {page_number} in your theme', 'URL patterns: /{locale}/blog/{slug}', 'A  B {title}', '{site.name}', '{nope}']) {
      const r = resolveStored({ title: text, description: text, og_title: text, og_description: text, og_image: 'https://cdn.example/x.jpg', og_image_alt: text });
      expect([r.title, r.description, r.open_graph.title, r.open_graph.description, r.open_graph.image_alt]).toEqual([text, text, text, text, text]);
    }
  });

  it('stays so when it is sent back unchanged, and takes variables when it is changed', () => {
    const stored = { title: 'How to use {title}', description: 'Plain' };
    // The same text again (an editor that sends everything it loaded): nothing is noted
    expect(seoData(stored, { title: 'How to use {title}', description: 'Plain' }).seo).toEqual(stored);
    // Changed to a text with a variable: noted, for that field
    expect(seoData(stored, { description: 'About {item.name}' }).seo).toEqual({ title: 'How to use {title}', description: 'About {item.name}', variables: ['description'] });
    // A noted field stays noted while it is not changed, and loses the note when it loses its variables
    const noted = { title: '{item.name} | {site.name}', variables: ['title'] };
    expect(seoData(noted, { noindex: true }).seo).toEqual({ ...noted, noindex: true });
    expect(seoData(noted, { title: 'Plain now' }).seo).toEqual({ title: 'Plain now' });
    expect(seoData(noted, { title: null }).seo).toBeUndefined();
    expect(seoData(null, { title: 'x', og_title: '{title} {nope_is_text_here}' } as never).seo).toEqual({ title: 'x', og_title: '{title} {nope_is_text_here}', variables: ['og_title'] });
    expect(seoData(noted, undefined).seo).toEqual(noted);
  });

  it('a client cannot say which fields hold variables: what it sends for that is dropped', () => {
    expect(parseSeoInput({ title: 'How to use {title}', variables: ['title', 'description'] })).toEqual({ title: 'How to use {title}' });
    expect(seoData({ title: 'Literal {title}' }, parseSeoInput({ title: 'Literal {title}', variables: ['title'] })).seo).toEqual({ title: 'Literal {title}' });
    expect(() => parseSeoInput({ variables: 'title' })).toThrow();
  });

  it('a copy of stored values (a duplicate) is taken as it is: not checked, its note kept', () => {
    const stored = storedSeoCopy({ title: 'Legacy {whatever}', og_title: '{item.name}', variables: ['og_title'] });
    expect(parseSeoInput(stored)).toBe(stored);
    expect(seoData(null, parseSeoInput(stored)).seo).toEqual({ title: 'Legacy {whatever}', og_title: '{item.name}', variables: ['og_title'] });
    // The same values typed in as new input are checked
    expect(() => parseSeoInput({ title: 'Legacy {whatever}' })).toThrow();
  });

  it('a post\'s old seo_title and meta_description columns are never filled', () => {
    const post: SeoItem = { kind: 'post', slug: 'p', title: 'P', fields: {}, published: null, updated: null };
    expect(resolveStored({ title: '{nope} {item.title}', description: '{site.name}' }, { item: post, type: {} })).toMatchObject({ title: '{nope} {item.title}', description: '{site.name}' });
  });
});

describe('JSON-LD and meta tags are data', () => {
  it('a value with quotes, braces and markup is one JSON string', () => {
    const nasty = { ...dish, fields: { ...dish.fields, name: 'Chowder", "@type": "Hack"} </script><script>alert(1)</script>' } };
    const r = resolve({ title: '{item.name} | {site.name}', description: '{item.name}', schema_type: 'Product' }, { item: nasty });
    const text = JSON.stringify(r.json_ld);
    const back = JSON.parse(text) as Array<Record<string, unknown>>;
    expect(back).toEqual(r.json_ld);
    // The value is inside strings only: no key or node came out of it
    expect(text).toContain('Chowder\\", \\"@type\\": \\"Hack\\"}');
    expect(back.some((n) => n['@type'] === 'Hack')).toBe(false);
    expect(r.title).toBe('Chowder", "@type": "Hack"} </script><script>alert(1)</script> | Harbor Table');
  });
});

describe('what can be saved', () => {
  it('an item\'s values: known variables, prose in braces; unknown ones are refused by name', () => {
    expect(seoFieldsSchema.safeParse({ title: '{item.title} | {site.name}', description: '{ not a variable } {item.any_field}', og_title: '{type.name} {page_number}', og_description: '{locale}', og_image_alt: '{title} {slug} {site_name}{separator}{fields.x}' }).success).toBe(true);
    // Variable names are written in lower case, and take no modifier
    for (const bad of ['{Title}', '{LOCALE}', '{name}']) expect(seoFieldsSchema.safeParse({ title: bad }).success, bad).toBe(false);
    for (const field of ['title', 'description', 'og_title', 'og_description', 'og_image_alt']) {
      const bad = seoFieldsSchema.safeParse({ [field]: 'Hello {site.secret}' });
      expect(bad.success, field).toBe(false);
      expect(JSON.stringify(bad.error!.flatten().fieldErrors)).toContain('{site.secret} is not a variable');
    }
    // Fields that are not text for visitors take no variables and are not checked for them
    expect(seoFieldsSchema.safeParse({ focus_keyword: '{nope}', answer: '{nope}' }).success).toBe(true);
    expect(seoFieldsSchema.safeParse({ title: '{env.SECRET}' }).success).toBe(false);
    expect(seoFieldsSchema.safeParse({ title: '{item.title:label}' }).success).toBe(false);
  });

  it('a type\'s templates are checked when they change: the old names in a title template, only fields the type has', () => {
    const fields = fieldKeysOf([{ key: 'name' }, { key: 'author' }, 'junk', { nope: 1 }, { key: 'rows', fields: [{ key: 'nested' }] }]);
    expect([...fields]).toEqual(['name', 'author', 'rows']);
    expect(templateProblems('{item.name} {name} {author.name} {fields.anything} {id} {title} {published}', { fields, oldNames: true })).toEqual([]);
    expect(templateProblems('{item.chef}', { fields, oldNames: true })).toEqual(['{item.chef}: this type has no field "chef"']);
    expect(templateProblems('{chef}', { fields, oldNames: true }).join(' ')).toMatch(/\{chef\} is not a variable/);
    expect(templateProblems('{nested}', { fields, oldNames: true }).join(' ')).toMatch(/not a variable/);
    // A description template is new: it takes the table, not every old name
    expect(templateProblems('{name}', { fields }).join(' ')).toMatch(/\{name\} is not a variable/);
    expect(templateProblems('{title} {fields.name} {item.name}', { fields })).toEqual([]);

    const check = (next: object, before: object | null) => changedTemplateProblems(next as never, before as never, { fields, oldTitleNames: true });
    expect(check({ title_template: '{item.chef}', description_template: '{nope}' }, null)).toEqual({ title_template: ['{item.chef}: this type has no field "chef"'], description_template: [expect.stringContaining('{nope} is not a variable')] });
    // Left as it was: not looked at, whatever it says
    expect(check({ title_template: '{title} by {gone.name}', description_template: '{nope}' }, { title_template: '{title} by {gone.name}', description_template: '{nope}' })).toEqual({});
    expect(check({ title_template: '{title} by {gone.name}!' }, { title_template: '{title} by {gone.name}' })).toHaveProperty('title_template');
    expect(check({ title_template: null }, { title_template: '{x}' })).toEqual({});
  });

  it('the schemas themselves take any text, so that a package written before this still imports', () => {
    expect(typeSeoConfigSchema.safeParse({ title_template: '{title} by {author.name} {whatever}', description_template: '{anything}' }).success).toBe(true);
    expect(siteSettingsSchema.safeParse({ posts: { title_template: '{title} by {author.name}' }, seo_defaults: { title_template: '{x}' } }).success).toBe(true);
    expect(siteSettingsSchema.safeParse({ seo_defaults: { subtitle_template: 'x' } }).success).toBe(false);
  });

  it('the site\'s templates are checked when they change: defaults take the table only, a posts title template its old names', () => {
    const defaults = (next: object, before: object | null = null) => changedTemplateProblems(next as never, before as never);
    expect(defaults({ title_template: '{item.title} | {site.name}', description_template: '{item.anything}' })).toEqual({});
    for (const bad of ['{name} {whatever}', '{sitename}', '{item_title}', '{site.password}']) expect(defaults({ title_template: bad }), bad).toHaveProperty('title_template');
    const posts = (next: object, before: object | null = null) => changedTemplateProblems(next as never, before as never, { fields: new Set<string>(), oldTitleNames: true });
    expect(posts({ title_template: '{title} | {site_name} {published}', description_template: '{item.summary}' })).toEqual({});
    expect(posts({ title_template: '{title} {category}' })).toHaveProperty('title_template');
    expect(posts({ title_template: '{title} {category}' }, { title_template: '{title} {category}' })).toEqual({});
  });
});

describe('the sample sites, which use no new variable, render exactly as before', () => {
  /** A title as spec 039 built it: the item's own, else the template filled name by name, else the title. */
  const before = (template: string | null | undefined, scope: Record<string, unknown>): string | null => {
    if (!template) return null;
    const read = (path: string): unknown => path.split('.').reduce<unknown>((cur, part) => (cur && typeof cur === 'object' ? (cur as Record<string, unknown>)[part] : undefined), scope);
    return template.replace(/\{([\w.]+)\}/g, (_m, key: string) => { const v = read(key); return v === null || v === undefined ? '' : String(v); }).trim();
  };
  const dir = join(__dirname, '../../../../samples/dist');
  const files = readdirSync(dir).filter((f) => f.endsWith('.loomwork.json'));

  it('has sample packages to check', () => {
    expect(files.length).toBe(8);
  });

  it.each(files)('%s', (file) => {
    const pkg = JSON.parse(readFileSync(join(dir, file), 'utf8')) as {
      site?: SiteSettings;
      page_types: Array<{ slug: string; name: string; schema: { seo?: TypeSeoConfig } }>;
      collections: Array<{ key: string; name: string; schema: { seo?: TypeSeoConfig } }>;
      pages: Array<{ slug: string; page_type: string | null; versions: Array<{ locale: string; title: string; fields: Record<string, unknown>; seo?: SeoFields | null }> }>;
      collection_items: Array<{ collection: string; ref: number; versions: Array<{ locale: string; fields: Record<string, unknown>; seo?: SeoFields | null }> }>;
    };
    const s = pkg.site ?? {};
    let checked = 0;
    const check = (item: SeoItem, config: TypeSeoConfig | undefined, seo: SeoFields | null | undefined, locale: string) => {
      const r = resolveSeo(s, config ?? null, item, seo ?? null, locale, [locale]);
      const scope = { ...item.fields, fields: item.fields, slug: item.slug, id: item.id, type: item.type, title: item.title, site_name: s.name ?? '', separator: s.title_separator ?? ' | ' };
      const expected = (typeof seo?.title === 'string' && seo.title.trim() ? seo.title : null) ?? (before(config?.title_template, scope) || null) ?? item.title;
      expect(r.title, `${item.kind} ${item.slug ?? item.id} (${locale})`).toBe(expected);
      // No brace of a variable reaches a visitor
      for (const text of [r.title, r.description ?? '', r.open_graph.title, r.open_graph.description ?? '']) expect(text).not.toMatch(/\{[a-z_.]+\}/i);
      checked++;
    };
    for (const p of pkg.pages) {
      const t = pkg.page_types.find((x) => x.slug === p.page_type);
      for (const v of p.versions) check({ kind: 'page', slug: p.slug, type: p.page_type, type_name: t?.name ?? null, title: (typeof v.fields.title === 'string' && v.fields.title) || v.title || p.slug, fields: v.fields, published: null, updated: null }, t?.schema.seo, v.seo, v.locale);
    }
    for (const i of pkg.collection_items) {
      const c = pkg.collections.find((x) => x.key === i.collection);
      for (const v of i.versions) {
        const title = ['title', 'name', 'question', 'heading'].map((k) => v.fields[k]).find((x) => typeof x === 'string' && x) as string | undefined;
        check({ kind: 'collection_item', slug: typeof v.fields.slug === 'string' ? v.fields.slug : null, id: i.ref, type: i.collection, type_name: c?.name ?? null, title: title ?? `${i.collection} #${i.ref}`, fields: v.fields, published: null, updated: null }, c?.schema.seo, v.seo, v.locale);
      }
    }
    expect(checked).toBeGreaterThan(5);
  });
});
