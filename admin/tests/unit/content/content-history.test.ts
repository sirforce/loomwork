import { afterEach, describe, expect, it, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { CMSApiError, type FieldDefinition, type FieldType } from '@/lib/cms-api';
import { SEO_FIELD_LABELS } from '@/lib/seo';
import { POST_FIELDS, changedWords, differences, fieldLabel, hasMarkup, historyApi, historyPath, linesOf, problemWords, referenceKey, sharedMinutes, statusWords, summaryWords, versionFields, when, whoWords, wordParts, type Line, type Schema } from '@/lib/content-history';

const text = (lines: Line[]) => lines.map((l) => `${'  '.repeat(l.depth)}${l.label ? (l.text ? `${l.label}: ${l.text}` : `${l.label}:`) : l.text}`);

const fields: FieldDefinition[] = [
  { key: 'title', name: 'Title', type: 'short_text' },
  { key: 'body', name: 'Body', type: 'wysiwyg' },
  { key: 'featured', name: 'Featured', type: 'boolean' },
  { key: 'price', name: 'Price', type: 'number', format: 'money', currency: 'EUR' },
  { key: 'level', name: 'Level', type: 'dropdown', options: [{ label: 'Easy going', value: 'easy' }, 'hard'] },
  { key: 'photo', name: 'Photo', type: 'media' },
  { key: 'gallery', name: 'Gallery', type: 'media', multiple: true },
  { key: 'guide', name: 'Guide', type: 'reference', reference_type: 'collection', collection_key: 'guides' },
  { key: 'related', name: 'Related pages', type: 'reference', reference_type: 'page', page_type: 'tour', multiple: true },
  { key: 'stops', name: 'Stops', type: 'repeater', fields: [{ key: 'name', name: 'Name', type: 'short_text' }, { key: 'notes', name: 'Notes', type: 'wysiwyg' }] },
  { key: 'notice', name: 'Notice', type: 'component', component: 'notice' },
  { key: 'sections', name: 'Sections', type: 'component_picker', components: ['notice', 'quote'] },
];
const schema: Schema = {
  fields,
  components: {
    notice: { name: 'Notice', fields: [{ key: 'heading', name: 'Heading', type: 'short_text' }, { key: 'urgent', name: 'Urgent', type: 'boolean' }] },
    quote: { name: 'Quote', fields: [{ key: 'words', name: 'Words', type: 'long_text' }] },
  },
};
const of = (key: string, value: unknown) => text(linesOf(value, fields.find((f) => f.key === key), schema));

describe('a value as a person reads it (linesOf)', () => {
  it('says "(empty)" for nothing, in every shape nothing comes in', () => {
    for (const nothing of [undefined, null, '', [], {}, '<p></p>', '  ']) expect(of('body', nothing)).toEqual(['(empty)']);
  });

  it('rich text: a line per paragraph, heading and list item, without markup', () => {
    expect(of('body', '<h2>Day one</h2><p>We meet at the <strong>harbour</strong> &amp; walk.</p><ul><li>Boots</li><li>Water&nbsp;bottle</li></ul><p>Line<br>break</p>')).toEqual([
      'Day one',
      'We meet at the harbour & walk.',
      '• Boots',
      '• Water bottle',
      'Line',
      'break',
    ]);
    // An image in the text is named, not dropped
    expect(of('body', '<p>See</p><img src="https://media.example/a/map.png" alt="The route">')).toEqual(['See', 'Image: The route (map.png)']);
    // Text that only looks like markup is not eaten
    expect(of('title', 'Use 2 < 3 and a > b')).toEqual(['Use 2 < 3 and a > b']);
  });

  it('rich text: where a link leads is said in words, never made a link; headings and pictures are marked', () => {
    expect(of('body', '<p>Read the <a href="https://www.example.com/terms/">terms</a> and <a href="mailto:hi@example.com">write</a>, or go <a href="/contact?x=1">here</a>.</p>')).toEqual([
      'Read the terms (→ example.com/terms) and write (→ hi@example.com), or go here (→ /contact?x=1).',
    ]);
    // What cannot be a place to go is not shown as one; a link whose text is its address is not said twice
    expect(of('body', '<p><a href="javascript:alert(1)">Click</a> <a href="https://example.com">example.com</a> <a>bare</a></p>')).toEqual(['Click example.com bare']);
    expect(of('body', `<p><a href="https://example.com/${'x'.repeat(200)}">long</a></p>`)[0]!.length).toBeLessThan(110);
    // A script or a style sheet is not words for a reader
    expect(of('body', '<p>Before</p><script>alert("x")</script><style>p{color:red}</style><p>After</p><script>never closed')).toEqual(['Before', 'After']);
    const lines = linesOf('<h2>Day one</h2><p>We meet.</p><img src="https://media.example/a/map.png" alt="The route">', fields.find((f) => f.key === 'body'), schema);
    expect(lines.map((l) => [l.text, l.heading === true, l.image === true])).toEqual([['Day one', true, false], ['We meet.', false, false], ['Image: The route (map.png)', false, true]]);
  });

  it('marks the heading of a row and of a section, keeps a picture\'s alt text, and can leave references unnamed', () => {
    const rows = linesOf([{ type: 'notice', fields: { heading: 'Bring boots', urgent: false } }], fields.find((f) => f.key === 'sections'), schema);
    expect(rows.map((l) => [l.text, l.row === true])).toEqual([['Section 1: Notice', true], ['Bring boots', false], ['No', false]]);
    expect(linesOf({ url: 'https://media.example/a/map.png', alt: 'The route' }, { key: 'pic', name: 'Pic', type: 'media' }, schema)[0]).toMatchObject({ text: 'map.png', alt: 'The route' });
    const ref = { key: 'more', name: 'More', type: 'reference', reference_type: 'page', page_type: 'walk', multiple: true } as const;
    expect(text(linesOf(['walk/coast-path'], ref, { ...schema, anonymousReferences: true }))).toEqual(['A linked page']);
    const item = { key: 'who', name: 'Who', type: 'reference', reference_type: 'collection', collection_key: 'authors' } as const;
    expect(text(linesOf(3, item, { ...schema, anonymousReferences: true }))).toEqual(['A linked item']);
  });

  it('yes and no, money, numbers, and a choice by its label', () => {
    expect(of('featured', true)).toEqual(['Yes']);
    expect(of('featured', false)).toEqual(['No']);
    expect(of('price', 129900)).toEqual(['1,299.00 EUR']);
    expect(of('level', 'easy')).toEqual(['Easy going']);
    expect(of('level', 'hard')).toEqual(['hard']);
    expect(linesOf(42, undefined, schema)[0]!.text).toBe('42');
  });

  it('media: the file by name, with its address kept for a thumbnail', () => {
    const one = linesOf('https://media.example/org/fjord%20view.jpg?v=2', fields[5], schema);
    expect(one).toEqual([{ depth: 0, text: 'fjord view.jpg', media: 'https://media.example/org/fjord%20view.jpg?v=2' }]);
    expect(of('gallery', ['https://media.example/a.jpg', 'https://media.example/b.pdf'])).toEqual(['a.jpg', 'b.pdf']);
    // Storage names a file by an id: that is said as what it is, with enough of the id to tell two apart
    expect(of('photo', 'https://media.example/org/4b29eeb0-b3af-46dd-9e42-c19c7b78bc87.png')).toEqual(['Picture 4b29eeb0 (png)']);
    expect(of('photo', 'https://media.example/org/0a1b2c3d-b3af-46dd-9e42-c19c7b78bc87.pdf')).toEqual(['File 0a1b2c3d (pdf)']);
    // Only what a browser may load as a picture is offered as one
    expect(linesOf('javascript:alert(1)', fields[5], schema)[0]).toEqual({ depth: 0, text: 'javascript:alert(1)' });
    expect(linesOf('https://media.example/b.pdf', fields[5], schema)[0]!.media).toBeUndefined();
  });

  it('references: a page by its type and slug, an item by its number and collection', () => {
    expect(of('guide', 12)).toEqual(['Item 12 in guides']);
    expect(of('related', ['/v2/pages/tour/fjord-walk/', '/v2/pages/*/about/'])).toEqual(['Page “fjord-walk” (tour)', 'Page “about”']);
    // As a read with `levels` would give it
    expect(of('guide', { meta: { id: 3 }, full_name: 'Ada' })).toEqual(['Item 3 in guides']);
  });

  it('a list of rows: each row named by its content, its fields under it', () => {
    expect(of('stops', [{ name: 'Harbour', notes: '<p>Meet here</p>' }, { name: '', notes: '' }])).toEqual([
      'Stop 1: Harbour',
      '  Name: Harbour',
      '  Notes: Meet here',
      'Stop 2',
      '  Name: (empty)',
      '  Notes: (empty)',
    ]);
  });

  it('a component and a list of sections: named by the component, fields under it', () => {
    expect(of('notice', { heading: 'Closed in winter', urgent: true })).toEqual(['Heading: Closed in winter', 'Urgent: Yes']);
    expect(of('sections', [{ type: 'notice', fields: { heading: 'Bring boots', urgent: false } }, { type: 'quote', fields: { words: 'Best walk\nof my life' } }, { type: 'gone', fields: { a: 1 } }])).toEqual([
      'Section 1: Notice',
      '  Heading: Bring boots',
      '  Urgent: No',
      'Section 2: Quote',
      '  Words:',
      '    Best walk',
      '    of my life',
      'Section 3: gone',
      '  A: 1',
    ]);
  });

  it('a value the content model does not describe is still read as lines, never as JSON', () => {
    const lines = text(linesOf({ old_key: 'kept', nested: { deep: [1, 'two', { three: true }] } }, undefined, schema));
    expect(lines).toEqual(['Old key: kept', 'Nested:', '  Deep:', '    1. 1', '    2. two', '    3.', '      Three: Yes']);
    expect(lines.join('\n')).not.toMatch(/[{}[\]"]/);
  });

  it('stops at a depth and a length a page can show', () => {
    let deep: unknown = 'bottom';
    for (let i = 0; i < 40; i++) deep = { inner: deep };
    expect(linesOf(deep, undefined, schema).length).toBeLessThan(20);
    const long = linesOf(Array.from({ length: 2000 }, (_, i) => `<p>Paragraph ${i}</p>`).join(''), fields[1], schema);
    expect(long.length).toBe(401);
    expect(long.at(-1)!.text).toBe('… and 1,600 more lines');
  });
});

describe('what differs between two versions (differences)', () => {
  const changes = [
    { field: 'seo.title', type: 'added' as const, from: null, to: 'For search' },
    { field: 'stops', type: 'modified' as const, from: [{ name: 'Harbour', notes: '' }], to: [{ name: 'Harbour', notes: '<p>Meet here</p>' }, { name: 'Summit', notes: '' }] },
    { field: 'old_thing', type: 'removed' as const, from: 'x', to: null },
    { field: 'title', type: 'modified' as const, from: 'Fjord', to: 'Fjord walk' },
  ];

  it('in the order of the content model, then SEO, then what the model no longer has; each with a label', () => {
    const found = differences(changes, schema);
    expect(found.map((d) => [d.field, d.label, d.type])).toEqual([
      ['title', 'Title', 'modified'],
      ['stops', 'Stops', 'modified'],
      ['seo.title', 'SEO title', 'added'],
      ['old_thing', 'Old thing (no longer in the content model)', 'removed'],
    ]);
  });

  it('marks the lines that are on one side only', () => {
    const stops = differences(changes, schema).find((d) => d.field === 'stops')!;
    expect(stops.before.filter((l) => l.changed).map((l) => l.text)).toEqual(['(empty)']);
    expect(stops.after.filter((l) => l.changed).map((l) => `${l.label ?? ''}|${l.text}`)).toEqual(['Notes|Meet here', '|Stop 2: Summit', 'Name|Summit', 'Notes|(empty)']);
    // The row both have is not marked
    expect(stops.after.find((l) => l.text === 'Stop 1: Harbour')!.changed).toBeFalsy();
  });

  it('a post is read with its own fields', () => {
    const found = differences([{ field: 'featured_image', type: 'modified', from: 'https://m.example/a.jpg', to: 'https://m.example/b.jpg' }, { field: 'body', type: 'modified', from: '<p>One</p>', to: '<p>Two</p>' }], { fields: POST_FIELDS });
    expect(found.map((d) => d.label)).toEqual(['Body', 'Featured image']);
    expect(found[1]!.after[0]).toMatchObject({ text: 'b.jpg', media: 'https://m.example/b.jpg', changed: true });
  });
});

describe('the words of the list', () => {
  it('names a field by its label, an SEO field as one, and anything else by its key made readable', () => {
    expect(fieldLabel('body', schema)).toBe('Body');
    // As the SEO tab names them
    expect(fieldLabel('seo.title', schema)).toBe('SEO title');
    expect(fieldLabel('seo.og_image', schema)).toBe('SEO: Sharing image');
    expect(fieldLabel('seo.description', schema)).toBe('SEO: Meta description');
    expect(fieldLabel('seo.something_new', schema)).toBe('SEO: Something new');
    // A field the content model no longer has is said to be one, where a value of it is shown
    expect(fieldLabel('long_gone', schema, true)).toBe('Long gone (no longer in the content model)');
    expect(fieldLabel('body', schema, true)).toBe('Body');
    expect(fieldLabel('title', { fields: [] }, true)).toBe('Title');
    expect(fieldLabel('seo.title', schema, true)).toBe('SEO title');
    // (While the model is not known, nothing is said to be gone)
    expect(fieldLabel('anything', { fields: [] }, true)).toBe('Anything');
    expect(fieldLabel('long_gone', schema)).toBe('Long gone');
    expect(changedWords(['body', 'seo.title', 'x'], schema)).toBe('Changed: Body, SEO title, X');
    expect(changedWords(Array.from({ length: 9 }, (_, i) => `f${i}`), schema)).toBe('Changed: F0, F1, F2, F3, F4, F5 and 3 more');
    expect(changedWords([], schema)).toBe('');
    // In the order of the content model, whatever order they were stored in
    expect(changedWords(['seo.title', 'photo', 'gone', 'title', 'body'], schema)).toBe('Changed: Title, Body, Photo, SEO title, Gone');
    // Against the version before, when the list knows it
    expect(changedWords(['body'], schema, 3)).toBe('Changed from version 3: Body');
  });

  it('says what a version is: on the site, a draft, or once on the site', () => {
    const v = (over: object) => ({ version_number: 2, status: 'published', is_draft: false, live: false, saved_by: null, locale: 'en', change_summary: null, changed_fields: [], created_at: '2026-01-01T10:00:00Z', ...over });
    expect(statusWords(v({ live: true }), 2)).toBe('On the site');
    expect(statusWords(v({ status: 'superseded' }), 5)).toBe('Was on the site');
    expect(statusWords(v({ status: 'published' }), 5)).toBe('Was on the site');
    // Only the newest version is the draft; a draft under it is an earlier one
    expect(statusWords(v({ status: 'draft', is_draft: true }), 2)).toBe('Draft');
    expect(statusWords(v({ status: 'draft', is_draft: true }), 5)).toBe('Earlier draft');
    // How it came about is in its summary, not in what it is
    expect(statusWords(v({ status: 'restored', is_draft: true }), 2)).toBe('Draft');
    expect(statusWords(v({ status: 'restored', live: true }), 5)).toBe('On the site');
  });

  it('says who saved it, when it is known', () => {
    expect(whoWords({ type: 'person', name: 'ada@example.com' })).toBe('ada@example.com');
    expect(whoWords({ type: 'api_key', name: 'cms_write_ab' })).toBe('API key cms_write_ab');
    expect(whoWords({ type: 'system', name: 'Loomwork' })).toBe('Loomwork');
    expect(whoWords(null)).toBe('');
  });

  it('keeps a summary a person or a restore wrote, and drops the one that only repeats the fields', () => {
    expect(summaryWords('Restored from version 2')).toBe('Restored from version 2');
    expect(summaryWords('Draft discarded (version 4); the live text of version 3 again')).toMatch(/^Draft discarded/);
    expect(summaryWords('Updated body, title')).toBe('');
    expect(summaryWords('No changes')).toBe('');
    expect(summaryWords(null)).toBe('');
  });
});

describe('every kind of field has its words', () => {
  // (Typed by FieldType: a kind added to the content model does not compile until it has a case here)
  const CASES: Record<FieldType, { field: Partial<FieldDefinition>; value: unknown; lines: string[] }> = {
    short_text: { field: {}, value: 'Fjord <b>walk</b>', lines: ['Fjord <b>walk</b>'] },
    long_text: { field: {}, value: 'One\nTwo', lines: ['One', 'Two'] },
    wysiwyg: { field: {}, value: '<p>One</p><p>Two</p>', lines: ['One', 'Two'] },
    number: { field: {}, value: 12.5, lines: ['12.5'] },
    date: { field: {}, value: '2027-01-05T00:00:00.000Z', lines: ['January 5, 2027'] },
    dropdown: { field: { options: [{ label: 'Easy going', value: 'easy' }] }, value: 'easy', lines: ['Easy going'] },
    boolean: { field: {}, value: false, lines: ['No'] },
    media: { field: {}, value: 'https://media.example/a/map.png', lines: ['map.png'] },
    reference: { field: { reference_type: 'collection', collection_key: 'guides' }, value: 12, lines: ['Item 12 in guides'] },
    component: { field: { component: 'notice' }, value: { heading: 'Closed', urgent: true }, lines: ['Heading: Closed', 'Urgent: Yes'] },
    component_picker: { field: { components: ['quote'] }, value: [{ type: 'quote', fields: { words: 'Fine' } }], lines: ['Section 1: Quote', '  Words: Fine'] },
    repeater: { field: { name: 'Stops', fields: [{ key: 'name', name: 'Name', type: 'short_text' }] }, value: [{ name: 'Harbour' }], lines: ['Stop 1: Harbour', '  Name: Harbour'] },
  };
  for (const [type, c] of Object.entries(CASES)) {
    it(type, () => {
      expect(text(linesOf(c.value, { key: 'f', name: 'F', type: type as FieldType, ...c.field }, schema))).toEqual(c.lines);
      expect(text(linesOf(null, { key: 'f', name: 'F', type: type as FieldType, ...c.field }, schema))).toEqual(['(empty)']);
    });
  }

  it('a date is a day; with a time of day it is a day and a time; what is not a date is shown as it is', () => {
    const date: FieldDefinition = { key: 'when', name: 'When', type: 'date' };
    expect(text(linesOf('2027-01-05', date, schema))).toEqual(['January 5, 2027']);
    expect(text(linesOf('2027-12-31T00:00:00Z', date, schema))).toEqual(['December 31, 2027']);
    expect(text(linesOf('2027-01-05T14:30:00.000Z', date, schema))[0]).toMatch(/^January [45], 2027 at \d{1,2}:\d{2}\s?(AM|PM)$/);
    expect(text(linesOf('next spring', date, schema))).toEqual(['next spring']);
  });

  it('a reference is named by what it points at once that is known, and by its number or slug until then', () => {
    const named: Schema = { ...schema, names: new Map([[referenceKey({ kind: 'collection', collection: 'guides' }, 12), 'Ada Fjordheim'], [referenceKey({ kind: 'page', pageType: 'tour' }, '/v2/pages/tour/fjord-walk/'), 'Fjord walk']]) };
    const lines = (key: string, value: unknown) => text(linesOf(value, fields.find((f) => f.key === key), named));
    expect(lines('guide', 12)).toEqual(['Ada Fjordheim (item 12 in guides)']);
    expect(lines('guide', 13)).toEqual(['Item 13 in guides']);
    expect(lines('related', ['/v2/pages/tour/fjord-walk/', '/v2/pages/*/about/'])).toEqual(['Fjord walk (page “fjord-walk”, tour)', 'Page “about”']);
  });
});

describe('markup is read in one pass', () => {
  it('text with very many openings of a tag and no end is read in well under a second', () => {
    const rich = fields.find((f) => f.key === 'body');
    for (const piece of ['<img ', '<a ', '<li ', '<br ', '</p ', '&amp', '<img src="a" alt="', '< ', '<<<<']) {
      for (const tail of ['', '>']) {
        const hostile = piece.repeat(Math.ceil(100_000 / piece.length)) + tail;
        const started = performance.now();
        linesOf(hostile, rich, schema);
        linesOf(hostile, undefined, schema);
        linesOf({ nested: [hostile] }, undefined, schema);
        hasMarkup(hostile);
        differences([{ field: 'body', type: 'modified', from: hostile, to: `${hostile} more` }], schema);
        expect(performance.now() - started, `${JSON.stringify(piece)} × 100,000 characters${tail && ', closed at the end'}`).toBeLessThan(400);
      }
    }
  });

  it('says what is markup and what only looks like it', () => {
    expect(hasMarkup('<p>Yes</p>')).toBe(true);
    expect(hasMarkup('a <br/> b')).toBe(true);
    expect(hasMarkup('2 < 3 and a > b')).toBe(false);
    expect(hasMarkup('<notclosed')).toBe(false);
    expect(hasMarkup('> <b')).toBe(false);
  });
});

describe('a comparison says more than which lines differ', () => {
  it('where a line changed, the words that differ are marked within it', () => {
    expect(wordParts('We meet at the harbour at nine.', 'We meet at the harbour at ten.')).toEqual([
      [{ text: 'We meet at the harbour at ', changed: false }, { text: 'nine.', changed: true }],
      [{ text: 'We meet at the harbour at ', changed: false }, { text: 'ten.', changed: true }],
    ]);
    expect(wordParts('Fjord walk', 'Fjord walk and summit')).toEqual([[{ text: 'Fjord walk', changed: false }], [{ text: 'Fjord walk', changed: false }, { text: ' and summit', changed: true }]]);
    expect(wordParts('Old start, same end', 'New start, same end')![0]).toEqual([{ text: 'Old', changed: true }, { text: ' start, same end', changed: false }]);
    // Nothing in common: the whole line is the difference, and is marked as a line
    expect(wordParts('One', 'Two')).toBeNull();
    const [body] = differences([{ field: 'body', type: 'modified', from: '<p>Same</p><p>We meet at nine.</p>', to: '<p>Same</p><p>We meet at ten.</p><p>New line</p>' }], schema);
    expect(body!.before[1]!.parts).toEqual([{ text: 'We meet at ', changed: false }, { text: 'nine.', changed: true }]);
    expect(body!.after[1]!.parts).toEqual([{ text: 'We meet at ', changed: false }, { text: 'ten.', changed: true }]);
    expect(body!.after[2]).toMatchObject({ text: 'New line', changed: true });
    expect(body!.after[2]!.parts).toBeUndefined();
    expect(body!.more).toBe(false);
  });

  it('says so when a difference is further down than can be shown', () => {
    const many = (last: string) => Array.from({ length: 600 }, (_, i) => `<p>Paragraph ${i}</p>`).join('') + `<p>${last}</p>`;
    const [far] = differences([{ field: 'body', type: 'modified', from: many('old end'), to: many('new end') }], schema);
    expect(far!.more).toBe(true);
    expect(far!.before).toHaveLength(401);
    expect(far!.before.some((l) => l.changed)).toBe(false);
    const [near] = differences([{ field: 'body', type: 'modified', from: `<p>old</p>${many('end')}`, to: `<p>new</p>${many('end')}` }], schema);
    expect(near!.more).toBe(false);
    expect(near!.after[0]).toMatchObject({ text: 'new', changed: true });
  });

  it('a version in full names fields the content model no longer has', () => {
    const shown = versionFields({ version_number: 1, status: 'draft', is_draft: true, live: false, saved_by: null, locale: 'en', change_summary: null, changed_fields: [], created_at: '2026-01-01T10:00:00Z', data: { title: 'T', old_key: 'kept' }, seo: { title: 'S', og_image_alt: '' } }, schema);
    expect(shown.map((f) => f.label)).toEqual([...fields.map((f) => f.name), 'Old key (no longer in the content model)', 'SEO title']);
  });
});

describe('times, and what went wrong', () => {
  it('shows seconds only for versions that share a minute with another', () => {
    const at = (n: number, iso: string) => ({ version_number: n, created_at: iso });
    const shared = sharedMinutes([at(3, '2026-03-01T10:00:50Z'), at(2, '2026-03-01T10:00:07Z'), at(1, '2026-03-01T09:59:59Z')]);
    expect([...shared].sort()).toEqual([2, 3]);
    expect(when('2026-03-01T10:00:07Z', true)).toMatch(/:\d{2}:07/);
    expect(when('2026-03-01T10:00:07Z')).not.toMatch(/:07/);
  });

  it('a failure of the network and a refusal are said in words a person can act on', () => {
    expect(problemWords(new TypeError('Failed to fetch'), 'x')).toBe('Could not reach the server. Check your connection and try again.');
    expect(problemWords(new CMSApiError(403, { error: 'Requires EDITOR role or higher' }), 'x', 'You do not have permission to restore versions here. Ask an Admin.')).toBe('You do not have permission to restore versions here. Ask an Admin.');
    expect(problemWords(new CMSApiError(403, { error: 'Requires VIEWER role or higher' }), 'x')).toBe('You do not have permission to see this. Ask an Admin.');
    expect(problemWords(new CMSApiError(502, { message: 'The content API did not answer.' }), 'x')).toBe('The content API did not answer.');
    expect(problemWords(null, 'The history could not be loaded.')).toBe('The history could not be loaded.');
  });

  it('the SEO fields are named as the SEO tab names them', () => {
    const panel = readFileSync(path.join(__dirname, '../../../src/components/seo/seo-panel.tsx'), 'utf8');
    for (const [key, label] of Object.entries(SEO_FIELD_LABELS)) {
      if (key === 'faq' || key === 'howto') continue; // (Their editors have their own headings)
      expect(panel, `${key}: “${label}”`).toContain(label.split(' (')[0]);
    }
  });
});

describe('the calls', () => {
  afterEach(() => vi.unstubAllGlobals());
  const stub = (answer: (url: URL, init?: RequestInit) => Response) => {
    const calls: Array<{ method: string; path: string; body?: unknown }> = [];
    vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = new URL(String(input), 'http://x');
      calls.push({ method: init?.method ?? 'GET', path: `${url.pathname}${url.search}`, ...(init?.body ? { body: JSON.parse(String(init.body)) as unknown } : {}) });
      return answer(url, init);
    }));
    return calls;
  };

  it('finds the item by its address once, then asks for versions by its id', async () => {
    const calls = stub((url) => (url.pathname.endsWith('/content-items/') ? Response.json({ data: [{ id: 'pg 1' }] }) : Response.json({ data: [], meta: { count: 0, current_page: 1, total_pages: 0 } })));
    const base = await historyPath({ type: 'page', pageType: 'tour', slug: 'fjord' });
    expect(base).toBe('/api/cms/content/page/pg%201/versions/');
    await historyApi.list(base, 2);
    await historyApi.list(base, 1, 'de');
    await historyApi.compare(base, 1, 3);
    await historyApi.version(base, 2);
    expect(calls.map((c) => c.path)).toEqual([
      '/api/cms/admin/content-items/?type=page&page_size=1&slug=fjord&page_type=tour',
      '/api/cms/content/page/pg%201/versions/?page=2&page_size=20',
      '/api/cms/content/page/pg%201/versions/?page=1&page_size=20&locale=de',
      '/api/cms/content/page/pg%201/versions/compare/?from=1&to=3',
      '/api/cms/content/page/pg%201/versions/2/',
    ]);
  });

  it('a restore says what it is on top of, and a refusal keeps what the API said', async () => {
    const calls = stub(() => Response.json({ code: 'STALE_DRAFT', message: 'ada@example.com saved a newer version while you were editing.', details: { current_version: 6, saved_by: { name: 'ada@example.com' } } }, { status: 409 }));
    await expect(historyApi.restore('/api/cms/content/post/p1/versions/', 2, 'published', 5)).rejects.toMatchObject({ status: 409, data: { code: 'STALE_DRAFT' } });
    expect(calls[0]).toEqual({ method: 'POST', path: '/api/cms/content/post/p1/versions/2/restore/', body: { restore_as: 'published', base_version: 5 } });
  });

  it('an item that is not there any more is said so', async () => {
    stub(() => Response.json({ data: [] }));
    await expect(historyPath({ type: 'post', slug: 'gone' })).rejects.toThrow(/could not be found/);
  });
});
