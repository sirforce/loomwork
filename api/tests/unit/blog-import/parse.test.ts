import { describe, expect, it } from 'vitest';
import { createReadStream } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { BlogExportError, exportDate, parseBlogExport, type ParsedAuthor, type ParsedItem, type ParsedSite, type ParsedTerm } from '../../../src/modules/blog-import/parse.js';

const fixture = (name: string) => fileURLToPath(new URL(`../../fixtures/blog-export/${name}`, import.meta.url));
// Read in small pieces, so that every element is split across chunks somewhere
const file = (name: string, highWaterMark = 97) => createReadStream(fixture(name), { highWaterMark });
async function* text(...pieces: string[]) {
  for (const piece of pieces) yield piece;
}

async function read(source: AsyncIterable<Uint8Array | string>, limits = {}) {
  const got = { site: null as ParsedSite | null, authors: [] as ParsedAuthor[], terms: [] as ParsedTerm[], items: [] as ParsedItem[] };
  const summary = await parseBlogExport(source, { site: (s) => void (got.site = { ...s }), author: (a) => void got.authors.push(a), term: (t) => void got.terms.push(t), item: (i) => void got.items.push(i) }, limits);
  return { ...got, summary };
}
const failure = async (source: AsyncIterable<Uint8Array | string>, limits = {}): Promise<BlogExportError> => {
  try {
    await read(source, limits);
  } catch (error) {
    if (error instanceof BlogExportError) return error;
    throw error;
  }
  throw new Error('The file was read, and should not have been');
};

const NS = 'xmlns:wp="http://wordpress.org/export/1.2/" xmlns:content="http://purl.org/rss/1.0/modules/content/" xmlns:excerpt="http://wordpress.org/export/1.2/excerpt/" xmlns:dc="http://purl.org/dc/elements/1.1/"';
const wrap = (body: string, ns = NS) => `<?xml version="1.0" encoding="UTF-8"?><rss version="2.0" ${ns}><channel><title>T</title><link>https://old.example</link>${body}</channel></rss>`;
const post = (id: number, extra = '') => `<item><title>Post ${id}</title><wp:post_id>${id}</wp:post_id><wp:post_type>post</wp:post_type><wp:status>publish</wp:status>${extra}</item>`;

describe('a real-shaped export', () => {
  it('gives the site, its authors, its categories and tags, and every item', async () => {
    const got = await read(file('small.xml'));
    expect(got.site).toEqual({ title: 'Harbor Notes', link: 'https://old.harbor.example', base_url: 'https://old.harbor.example' });
    expect(got.authors).toEqual([
      { login: 'ada', email: 'ada@harbor.example', display_name: 'Ada Lovelace', first_name: 'Ada', last_name: 'Lovelace' },
      { login: 'grace.h', email: 'grace@harbor.example', display_name: 'Grace', first_name: '', last_name: '' },
    ]);
    // A navigation menu is a term too, and is not content
    expect(got.terms).toEqual([
      { kind: 'category', slug: 'news', name: 'News' },
      { kind: 'category', slug: 'boat-care', name: 'Boat care &amp; repair' },
      { kind: 'tag', slug: 'winter', name: 'Winter' },
    ]);
    expect(got.items.map((i) => [i.source_id, i.type, i.status])).toEqual([
      ['101', 'post', 'publish'], ['102', 'post', 'draft'], ['103', 'post', 'publish'], ['110', 'page', 'publish'], ['111', 'page', 'publish'],
      ['201', 'attachment', 'inherit'], ['202', 'attachment', 'inherit'], ['300', 'nav_menu_item', 'publish'], ['104', 'post', 'trash'],
    ]);
    expect(got.summary).toMatchObject({ authors: 2, terms: 3, items: 9, bytes: 9152 });
  });

  it('reads an item whole: text, dates, terms, featured image, comments counted and not kept', async () => {
    const { items } = await read(file('small.xml'));
    const winter = items[0]!;
    expect(winter).toMatchObject({
      source_id: '101', type: 'post', title: 'Winter &amp; the harbor', link: 'https://old.harbor.example/2026/01/winter-harbor/', slug: 'winter-harbor', status: 'publish',
      date: '2026-01-05T09:30:00.000Z', creator: 'ada', excerpt: 'Ice came early this year.', parent: null, has_password: false, thumbnail_id: '201', comments: 2, oversized: [],
    });
    expect(winter.content).toContain('<p>Ice came early.');
    expect(winter.content).toContain('[gallery ids="201,202"]');
    // Categories and tags by their domain; a post format is neither
    expect(winter.categories).toEqual([{ slug: 'news', name: 'News' }, { slug: 'boat-care', name: 'Boat care & repair' }]);
    expect(winter.tags).toEqual([{ slug: 'winter', name: 'Winter' }]);
    // Nothing of a comment is kept: not its text, not who wrote it
    expect(JSON.stringify(items)).not.toContain('reader@elsewhere.example');
    expect(JSON.stringify(items)).not.toContain('Lovely.');

    expect(items[1]).toMatchObject({ source_id: '102', slug: '', date: '2026-02-01T08:00:00.000Z', creator: 'grace.h' });
    expect(items[2]).toMatchObject({ source_id: '103', has_password: true });
    expect(JSON.stringify(items[2])).not.toContain('letmein');
    expect(items[4]).toMatchObject({ source_id: '111', type: 'page', slug: 'team', parent: '110' });
    expect(items[5]).toMatchObject({ source_id: '201', type: 'attachment', attachment_url: 'https://old.harbor.example/files/uploads/2026/01/ice.jpg', alt: 'Ice on the quay', parent: '101' });
  });

  it('reads the same whatever the size of the pieces it arrives in', async () => {
    const whole = await read(file('small.xml', 1024 * 1024));
    for (const size of [1, 7, 64, 4096]) expect((await read(file('small.xml', size))).items, `${size} bytes at a time`).toEqual(whole.items);
  });

  it('waits for a slow handler before reading on', async () => {
    const order: string[] = [];
    await parseBlogExport(text(wrap(post(1)), '', ''), {
      item: async (i) => {
        order.push(`start ${i.source_id}`);
        await new Promise((r) => setTimeout(r, 15));
        order.push(`end ${i.source_id}`);
      },
    });
    async function* three() {
      yield `<?xml version="1.0"?><rss version="2.0" ${NS}><channel><title>T</title><link>https://old.example</link>${post(1)}`;
      order.push('second piece asked for');
      yield post(2);
      yield '</channel></rss>';
    }
    order.length = 0;
    await parseBlogExport(three(), { item: async (i) => { order.push(`start ${i.source_id}`); await new Promise((r) => setTimeout(r, 15)); order.push(`end ${i.source_id}`); } });
    expect(order).toEqual(['start 1', 'end 1', 'second piece asked for', 'start 2', 'end 2']);
  });

  it('takes the older export versions, and any prefix for the namespaces', async () => {
    for (const version of ['1.0', '1.1', '1.2']) {
      const ns = `xmlns:x="http://wordpress.org/export/${version}/" xmlns:c="http://purl.org/rss/1.0/modules/content/"`;
      const got = await read(text(wrap('<item><title>A</title><x:post_id>7</x:post_id><x:post_type>post</x:post_type><c:encoded>Body</c:encoded></item>', ns)));
      expect(got.items[0], version).toMatchObject({ source_id: '7', type: 'post', content: 'Body' });
    }
    // The same local names in another namespace are not the export's
    const other = await failure(text(wrap('<item><title>A</title><x:post_id>7</x:post_id></item>', 'xmlns:x="http://example.com/export/1.2/"')));
    expect(other.code).toBe('NOT_AN_EXPORT');
  });
});

describe('dates', () => {
  it('are read as UTC; the zero date and nonsense are no date', () => {
    expect(exportDate('2026-01-05 09:30:00')).toBe('2026-01-05T09:30:00.000Z');
    for (const bad of ['0000-00-00 00:00:00', '', 'yesterday', '2026-02-31 00:00:00', '2026-13-01 00:00:00', '1066-10-14 09:00:00', '9999-01-01 00:00:00', '2026-01-05']) expect(exportDate(bad), bad).toBeNull();
  });
});

describe('files that are not exports', () => {
  it.each([
    ['a truncated export', 'malformed.xml', 'NOT_XML'],
    ['a site feed', 'feed.xml', 'NOT_AN_EXPORT'],
    ['something that is not XML', 'not-xml.xml', 'NOT_XML'],
    ['an undefined entity (no DTD is read to define it)', 'undefined-entity.xml', 'NOT_XML'],
  ])('%s is refused, with a reason', async (_name, name, code) => {
    const error = await failure(file(name));
    expect(error.code).toBe(code);
    expect(error.message.length).toBeGreaterThan(20);
  });

  it('nothing at all, another root element, another encoding', async () => {
    expect((await failure(text(''))).code).toBe('NOT_AN_EXPORT');
    expect((await failure(text('<html><body>Hello</body></html>'))).code).toBe('NOT_AN_EXPORT');
    expect((await failure(text(`<?xml version="1.0" encoding="UTF-16"?><rss ${NS}><channel/></rss>`))).code).toBe('ENCODING');
    expect((await failure(text(`<?xml version="1.0" encoding="ISO-8859-1"?><rss ${NS}><channel/></rss>`))).code).toBe('ENCODING');
  });

  it('says on which line a malformed file breaks', async () => {
    const error = await failure(text(`<?xml version="1.0"?>\n<rss ${NS}>\n<channel>\n<item><title>Unclosed</item>\n</channel></rss>`));
    expect(error).toMatchObject({ code: 'NOT_XML', line: 4 });
    expect(error.message).toContain('line 4');
  });
});

describe('hostile files', () => {
  it('a document type declaration ends the read: no entity is ever expanded', async () => {
    const items: ParsedItem[] = [];
    const started = Date.now();
    const error = await parseBlogExport(file('hostile-entities.xml'), { item: (i) => void items.push(i) }).catch((e) => e);
    expect(error).toBeInstanceOf(BlogExportError);
    expect(error.code).toBe('DOCTYPE');
    expect(items).toEqual([]);
    expect(Date.now() - started).toBeLessThan(2000);
  });

  it('external entities are never fetched or read: the declaration alone ends the read', async () => {
    const error = await failure(file('hostile-external.xml'));
    expect(error.code).toBe('DOCTYPE');
  });

  it('a doctype anywhere before the root, however it is written', async () => {
    for (const doctype of ['<!DOCTYPE rss>', '<!DOCTYPE rss SYSTEM "http://evil.example/x.dtd">', '<!doctype rss [<!ENTITY a "b">]>', '<!DOCTYPE rss PUBLIC "-//X//Y" "x.dtd" [ <!ENTITY % p SYSTEM "file:///etc/hostname"> %p; ]>']) {
      const error = await failure(text(`<?xml version="1.0"?>${doctype}<rss ${NS}><channel><title>T</title>${post(1)}</channel></rss>`));
      expect(['DOCTYPE', 'NOT_XML'], doctype).toContain(error.code);
    }
  });

  it('text is taken as text: markup inside CDATA is not parsed, and numeric references are only characters', async () => {
    const got = await read(file('hostile-content.xml'));
    expect(got.items[0]!.title).toBe("<script>alert('title')</script>Hello <b>world</b>");
    expect(got.items[0]!.slug).toBe('../../etc/passwd');
    expect(got.items[0]!.categories).toEqual([{ slug: '<script>', name: "<script>alert('cat')</script>" }]);
    const refs = await read(text(wrap('<item><title>&#60;b&#62; &#x26; &lt;i&gt; &amp;amp;</title><wp:post_id>1</wp:post_id><wp:post_type>post</wp:post_type></item>')));
    expect(refs.items[0]!.title).toBe('<b> & <i> &amp;');
  });

  it('a field is cut at its limit and the item says so; the read goes on', async () => {
    const big = 'x'.repeat(5000);
    const got = await read(text(wrap(`${post(1, `<content:encoded><![CDATA[${big}]]></content:encoded>`)}<item><title>${big}</title><wp:post_id>2</wp:post_id><wp:post_type>post</wp:post_type></item>${post(3)}`)), { maxContent: 1000, maxText: 100 });
    expect(got.items[0]!.content).toHaveLength(1000);
    expect(got.items[0]!.oversized).toEqual(['content:encoded']);
    expect(got.items[1]!.title).toHaveLength(100);
    expect(got.items[1]!.oversized).toEqual(['title']);
    expect(got.items[2]).toMatchObject({ source_id: '3', oversized: [] });
  });

  it('text in many small pieces is still counted against the limit', async () => {
    const pieces = [`<?xml version="1.0"?><rss ${NS}><channel><title>T</title><item><wp:post_id>1</wp:post_id><wp:post_type>post</wp:post_type><content:encoded>`];
    for (let i = 0; i < 400; i++) pieces.push('<![CDATA[0123456789]]>');
    pieces.push('</content:encoded></item></channel></rss>');
    const got = await read(text(...pieces), { maxContent: 256 });
    expect(got.items[0]!.content).toHaveLength(256);
  });

  it('stops at the size limit, the entry limit and the depth limit', async () => {
    const many = wrap(Array.from({ length: 30 }, (_, i) => post(i + 1)).join(''));
    expect((await failure(text(many), { maxBytes: 500 })).code).toBe('TOO_LARGE');
    const tooMany = await failure(text(many), { maxEntries: 10 });
    expect(tooMany.code).toBe('TOO_MANY');
    const deep = wrap(`<item>${'<a>'.repeat(40)}x${'</a>'.repeat(40)}</item>`);
    expect((await failure(text(deep))).code).toBe('TOO_DEEP');
    // Handlers were not given more than the limit allows
    const seen: string[] = [];
    await parseBlogExport(text(many), { item: (i) => void seen.push(i.source_id) }, { maxEntries: 10 }).catch(() => {});
    expect(seen.length).toBeLessThanOrEqual(10);
  });

  it('a tag with a flood of attributes never reaches the parser, whatever the size of the pieces', async () => {
    const flood = `<category ${Array.from({ length: 4000 }, (_, i) => `a${i}="1"`).join(' ')}>x</category>`;
    const doc = wrap(post(1, flood));
    for (const size of [64 * 1024, 1024, 7]) {
      async function* pieces() {
        for (let i = 0; i < doc.length; i += size) yield doc.slice(i, i + size);
      }
      const error = await failure(pieces());
      expect(error.code, `${size} at a time`).toBe('TOO_LARGE');
      expect(error.message).toMatch(/a tag far larger/);
    }
    // 60 MB of attributes: refused within the first piece, in no time and no memory to speak of
    const before = process.memoryUsage().heapUsed;
    const started = Date.now();
    async function* huge() {
      yield `<?xml version="1.0"?><rss ${NS}><channel><title>T</title><item><category `;
      const chunk = Array.from({ length: 6000 }, (_, i) => `a${i}="1"`).join(' ');
      for (let i = 0; i < 1000; i++) yield ` b${i}${chunk}`;
    }
    expect((await failure(huge())).code).toBe('TOO_LARGE');
    expect(Date.now() - started).toBeLessThan(1500);
    expect(process.memoryUsage().heapUsed - before).toBeLessThan(40 * 1024 * 1024);
  });

  it('one huge attribute value, tag name, comment, processing instruction or run of text is refused early', async () => {
    const big = 'x'.repeat(10 * 1024 * 1024);
    const cases: Array<[string, string]> = [
      ['an attribute value', wrap(post(1, `<category nicename="${big}">x</category>`))],
      ['a tag name', wrap(`<item><${big}/></item>`)],
      ['a comment', wrap(`<!-- ${big} -->${post(1)}`)],
      ['a processing instruction', wrap(`<?pi ${big} ?>${post(1)}`)],
      ['text nobody asked for', wrap(`<item><wp:post_id>1</wp:post_id><wp:unknown>${big}</wp:unknown></item>`)],
      ['a CDATA section that never ends', wrap(`<item><wp:unknown><![CDATA[${big}`)],
    ];
    for (const [name, doc] of cases) {
      const started = Date.now();
      const error = await failure(text(doc));
      expect(error.code, name).toBe('TOO_LARGE');
      expect(Date.now() - started, name).toBeLessThan(2000);
    }
    // A `>` inside a quoted value does not end the tag, so it cannot be used to hide a long one
    const hidden = `<category ${Array.from({ length: 3000 }, (_, i) => `a${i}=">"`).join(' ')}>x</category>`;
    expect((await failure(text(wrap(post(1, hidden))))).code).toBe('TOO_LARGE');
    // Ordinary long content is fine: the limit on a run is far above the limit on a field
    const got = await read(text(wrap(post(1, `<content:encoded><![CDATA[${'x'.repeat(1_500_000)}]]></content:encoded>`))));
    expect(got.items[0]!.content).toHaveLength(1_500_000);
  });

  it('deep nesting handed over in one piece is refused at once (the parser would grind through it)', async () => {
    const deep = wrap(`<item>${'<a>'.repeat(300_000)}`);
    const started = Date.now();
    expect((await failure(text(deep))).code).toBe('TOO_DEEP');
    expect(Date.now() - started).toBeLessThan(1000);
    // Self-closing and closed elements do not count as depth
    const flat = wrap(`<item>${'<a/>'.repeat(5000)}${'<b></b>'.repeat(5000)}<wp:post_id>1</wp:post_id><wp:post_type>post</wp:post_type></item>`);
    expect((await read(text(flat))).items).toHaveLength(1);
  });

  it('a declaration is refused before the parser sees it, wherever it is and however it is split', async () => {
    const doc = `<?xml version="1.0"?><!-- a comment --><?pi x?><!DOCTYPE rss [<!ENTITY a "b">]><rss ${NS}><channel><title>T</title></channel></rss>`;
    for (const size of [1, 2, 3, 5, 1000]) {
      async function* pieces() {
        for (let i = 0; i < doc.length; i += size) yield doc.slice(i, i + size);
      }
      expect((await failure(pieces())).code, `${size} at a time`).toBe('DOCTYPE');
    }
    expect((await failure(text(wrap('<item><!ENTITY x "y"></item>')))).code).toBe('DOCTYPE');
    expect((await failure(text(wrap('<item><title><!ATTLIST a b CDATA #IMPLIED></title></item>')))).code).toBe('DOCTYPE');
    // Comments and CDATA are not declarations, also when their openers are split across pieces
    const fine = wrap(`<!-- note -->${post(1, '<content:encoded><![CDATA[a <!DOCTYPE x> b ]] > ]]></content:encoded>')}`);
    for (const size of [1, 4, 9]) {
      async function* pieces() {
        for (let i = 0; i < fine.length; i += size) yield fine.slice(i, i + size);
      }
      expect((await read(pieces())).items[0]!.content, `${size} at a time`).toBe('a <!DOCTYPE x> b ]] > ');
    }
  });

  it('an item cannot carry unbounded terms or meta', async () => {
    const terms = Array.from({ length: 500 }, (_, i) => `<category domain="post_tag" nicename="t${i}">T${i}</category>`).join('');
    const metas = Array.from({ length: 500 }, (_, i) => `<wp:postmeta><wp:meta_key>k${i}</wp:meta_key><wp:meta_value>v</wp:meta_value></wp:postmeta>`).join('');
    const got = await read(text(wrap(post(1, `${terms}${metas}<wp:postmeta><wp:meta_key>_thumbnail_id</wp:meta_key><wp:meta_value>9</wp:meta_value></wp:postmeta>`))), { maxPerItem: 50 });
    expect(got.items[0]!.tags).toHaveLength(50);
    // Meta past the limit is not read, the featured image among it
    expect(got.items[0]!.thumbnail_id).toBeNull();
  });

  it('reads a large export in flat memory, one item at a time', async () => {
    const body = `<content:encoded><![CDATA[${'<p>Paragraph of text for a post body.</p>'.repeat(60)}]]></content:encoded>`;
    async function* large() {
      yield `<?xml version="1.0"?><rss version="2.0" ${NS}><channel><title>Large</title><link>https://old.example</link>`;
      for (let i = 1; i <= 20_000; i++) yield post(i, body);
      yield '</channel></rss>';
    }
    let seen = 0;
    let held = 0;
    const before = process.memoryUsage().heapUsed;
    const summary = await parseBlogExport(large(), { item: () => { seen++; if (seen % 5000 === 0) held = Math.max(held, process.memoryUsage().heapUsed - before); } });
    expect(seen).toBe(20_000);
    expect(summary.items).toBe(20_000);
    expect(summary.bytes).toBeGreaterThan(45 * 1024 * 1024);
    // About 50 MB went through; far less than that was ever held
    expect(held).toBeLessThan(40 * 1024 * 1024);
  }, 60_000);

  it('a thumbnail id that is not a number is not one', async () => {
    const got = await read(text(wrap(post(1, '<wp:postmeta><wp:meta_key>_thumbnail_id</wp:meta_key><wp:meta_value>1; DROP TABLE</wp:meta_value></wp:postmeta>'))));
    expect(got.items[0]!.thumbnail_id).toBeNull();
  });
});
