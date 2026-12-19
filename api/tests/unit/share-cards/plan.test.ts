import { describe, expect, it } from 'vitest';
import { deflateSync } from 'node:zlib';
import { cleanText, direction, escapeMarkup, fontCoverage, hasVisibleText, unsupportedCharacter } from '../../../src/modules/share-cards/scripts.js';
import { cardColors, contrast, DEFAULT_COLORS, MIN_CONTRAST, readableOn } from '../../../src/modules/share-cards/colors.js';
import { cardStorageKey, inputHash, planCard, TEMPLATE_VERSION } from '../../../src/modules/share-cards/plan.js';
import { cmapRanges, woffTable, woffToSfnt } from '../../../src/modules/share-cards/woff.js';
import { fontDescription } from '../../../src/modules/share-cards/fonts.js';
import type { SiteSettings } from '../../../src/modules/seo/seo.types.js';

describe('which text a card can draw', () => {
  it.each([
    ['plain English', 'Hello, world! (2026) "quoted" - 50% off'],
    ['Latin with accents', 'Crème brûlée à Zürich, Łódź, Ærøskøbing'],
    ['Vietnamese', 'Tiếng Việt cũng được hỗ trợ'],
    ['Greek', 'Γειά σου Κόσμε'],
    ['Cyrillic', 'Привет, мир: Україна'],
    ['Arabic', 'مرحبا بالعالم ١٢٣'],
    ['Hebrew', 'שלום עולם'],
    ['emoji', 'Launch day 🚀🎉 ❤️ 👍🏽 👩‍💻'],
    ['typography', 'A “smart” quote — an en–dash … and a €5 price ™ ½ № ₪'],
    ['flags and keycaps', '🇫🇷 #️⃣'],
    ['joiners and direction marks between letters', 'a\u200db\u200ec\u00add'],
  ])('%s is supported', (_name, text) => {
    expect(unsupportedCharacter(text)).toBeNull();
  });

  it.each([
    ['Chinese', '你好，世界', '你'],
    ['Japanese', 'こんにちは', 'こ'],
    ['Korean', '안녕하세요', '안'],
    ['Thai', 'สวัสดี', 'ส'],
    ['Devanagari', 'नमस्ते', 'न'],
    ['a single CJK character in English', 'Tokyo 東 guide', '東'],
    // Symbols the font packages' subsets leave out: a table of Unicode blocks once claimed these
    ['an arrow', 'Home → Pricing', '→'],
    ['a star', '5 ★ reviews', '★'],
    ['a subscript', 'H₂O', '₂'],
    ['a check mark', 'Done ✓', '✓'],
    ['a per mille sign', '5 ‰', '‰'],
  ])('%s is not', (_name, text, first) => {
    expect(unsupportedCharacter(text)).toBe(first);
  });

  it('takes direction from the first letter', () => {
    expect(direction('Hello שלום')).toBe('ltr');
    expect(direction('שלום Hello')).toBe('rtl');
    expect(direction('123 — مرحبا')).toBe('rtl');
    expect(direction('🎉 2026')).toBe('ltr');
    expect(direction('')).toBe('ltr');
  });

  it('reads coverage from the fonts themselves', () => {
    const ranges = fontCoverage();
    expect(fontCoverage()).toBe(ranges);
    expect(ranges.length).toBeGreaterThan(50);
    // Sorted, merged, and nothing absurd
    for (let i = 1; i < ranges.length; i++) expect(ranges[i]![0]).toBeGreaterThan(ranges[i - 1]![1] + 1);
    const has = (cp: number) => ranges.some(([a, b]) => cp >= a && cp <= b);
    expect([0x41, 0xe9, 0x416, 0x3a9, 0x5d0, 0x627, 0x1f680, 0x1ea1].every(has)).toBe(true);
    expect([0x4e00, 0x3042, 0xac00, 0xe01, 0x2192, 0xffff].some(has)).toBe(false);
  });

  it.each([
    ['a zero-width space', '\u200b'],
    ['direction marks', '\u200e\u200f'],
    ['a soft hyphen', '\u00ad'],
    ['a variation selector', '\ufe0f'],
    ['spaces and tabs', ' \t \n '],
    ['a byte order mark', '\ufeff'],
    ['nothing', ''],
  ])('text that is only %s has nothing to see', (_name, text) => {
    expect(hasVisibleText(text)).toBe(false);
    expect(cleanText(text, 50)).toBe('');
  });

  it('keeps invisible characters that sit inside visible text', () => {
    expect(hasVisibleText('a\u200db')).toBe(true);
    expect(cleanText('👩\u200d💻', 50)).toBe('👩\u200d💻');
  });

  it('cleans text to one bounded line', () => {
    expect(cleanText('  a\n\tb\u0000c  ', 50)).toBe('a b c');
    expect(cleanText('x'.repeat(400), 300)).toHaveLength(300);
    expect(cleanText('👍'.repeat(10), 3)).toBe('👍👍👍');
    expect(cleanText(null, 10)).toBe('');
    expect(cleanText(42, 10)).toBe('');
  });

  it('escapes markup', () => {
    expect(escapeMarkup('<b>Tom & "Jerry"</b>')).toBe('&lt;b&gt;Tom &amp; "Jerry"&lt;/b&gt;');
  });
});

describe('card colours', () => {
  it('uses the defaults without a theme', () => {
    expect(cardColors(null)).toEqual(DEFAULT_COLORS);
    expect(contrast(DEFAULT_COLORS.text, DEFAULT_COLORS.background)).toBeGreaterThan(MIN_CONTRAST);
  });

  it('computes WCAG contrast', () => {
    expect(contrast('#000000', '#ffffff')).toBeCloseTo(21, 5);
    expect(contrast('#ffffff', '#ffffff')).toBe(1);
    expect(contrast('#777777', '#ffffff')).toBeLessThan(4.5);
  });

  it('keeps a readable theme pair', () => {
    const c = cardColors({ colors: { background: '#FBF6EE', text: '#2B1D14', muted: '#6b5a4c', primary: '#b4532a' } });
    expect(c).toEqual({ background: '#fbf6ee', text: '#2b1d14', muted: '#6b5a4c', primary: '#b4532a' });
  });

  it.each([
    ['white on yellow', '#ffff00', '#ffffff', '#000000'],
    ['dark grey on black', '#000000', '#222222', '#ffffff'],
    ['light grey on white', '#ffffff', '#cccccc', '#000000'],
  ])('replaces %s with black or white', (_name, background, text, expected) => {
    const c = cardColors({ colors: { background, text, muted: text } });
    expect(c.text).toBe(expected);
    expect(c.muted).toBe(expected);
    expect(contrast(c.text, c.background)).toBeGreaterThanOrEqual(MIN_CONTRAST);
    expect(readableOn(background)).toBe(expected);
  });

  it('uses the dark set in dark mode only', () => {
    const theme = { colors: { background: '#ffffff', text: '#111111' }, dark: { background: '#0b1020', text: '#f4f6ff' } };
    expect(cardColors({ ...theme, mode: 'dark' }).background).toBe('#0b1020');
    expect(cardColors({ ...theme, mode: 'auto' }).background).toBe('#ffffff');
    expect(cardColors({ ...theme, mode: 'light' }).background).toBe('#ffffff');
  });

  it('ignores values that are not #RRGGBB', () => {
    const c = cardColors({ colors: { background: 'red', text: '#fff', primary: 'url(x)' } as never });
    expect(c).toEqual(DEFAULT_COLORS);
  });
});

describe('planning a card', () => {
  const site: SiteSettings = {
    name: 'Ember & Oak',
    base_url: 'https://www.emberandoak.example/',
    organization: { logo: 'https://cdn.example/logo.png' },
    theme: { fonts: { heading: 'fraunces', body: 'dm-sans' }, colors: { primary: '#b4532a' } },
  };
  const ref = { kind: 'page' as const, resourceId: 'p1', locale: 'en' };

  it('collects what the card shows', () => {
    const plan = planCard(site, ref, { title: ' Autumn  roast ', description: 'Two farms.\nOne roast.' });
    expect(plan.draw).toBe(true);
    if (!plan.draw) return;
    expect(plan.inputs).toMatchObject({
      version: TEMPLATE_VERSION, kind: 'page', resourceId: 'p1', locale: 'en', title: 'Autumn roast', description: 'Two farms. One roast.',
      siteName: 'Ember & Oak', host: 'emberandoak.example', logo: 'https://cdn.example/logo.png', headingFont: 'fraunces', bodyFont: 'dm-sans', direction: 'ltr',
    });
    expect(plan.hash).toMatch(/^[0-9a-f]{64}$/);
  });

  it('falls back to Inter and no host or logo', () => {
    const plan = planCard({ theme: { fonts: { heading: 'comic-sans' as never } }, base_url: 'not a url' }, ref, { title: 'T' });
    expect(plan.draw && plan.inputs).toMatchObject({ headingFont: 'inter', bodyFont: 'inter', host: '', logo: null, description: '', siteName: '' });
  });

  it('hashes the same inputs the same, whatever the key order', () => {
    const a = planCard(site, ref, { title: 'T', description: 'D' });
    const b = planCard({ theme: site.theme!, organization: site.organization!, base_url: site.base_url!, name: site.name! }, { locale: 'en', resourceId: 'p1', kind: 'page' }, { description: 'D', title: 'T' });
    expect(a.hash).toBe(b.hash);
  });

  it.each([
    ['title', () => planCard(site, ref, { title: 'Other', description: 'D' })],
    ['description', () => planCard(site, ref, { title: 'T', description: 'Other' })],
    ['locale', () => planCard(site, { ...ref, locale: 'fr' }, { title: 'T', description: 'D' })],
    ['item', () => planCard(site, { ...ref, resourceId: 'p2' }, { title: 'T', description: 'D' })],
    ['kind', () => planCard(site, { ...ref, kind: 'post' }, { title: 'T', description: 'D' })],
    ['site name', () => planCard({ ...site, name: 'Other' }, ref, { title: 'T', description: 'D' })],
    ['base URL', () => planCard({ ...site, base_url: 'https://other.example' }, ref, { title: 'T', description: 'D' })],
    ['logo', () => planCard({ ...site, organization: { logo: 'https://cdn.example/2.png' } }, ref, { title: 'T', description: 'D' })],
    ['a colour', () => planCard({ ...site, theme: { ...site.theme, colors: { primary: '#000000' } } }, ref, { title: 'T', description: 'D' })],
    ['a font', () => planCard({ ...site, theme: { ...site.theme, fonts: { heading: 'anton' } } }, ref, { title: 'T', description: 'D' })],
  ])('a different %s is a different hash', (_name, other) => {
    expect(other().hash).not.toBe(planCard(site, ref, { title: 'T', description: 'D' }).hash);
  });

  it('does not change the hash for settings the card does not show', () => {
    const base = planCard(site, ref, { title: 'T' }).hash;
    expect(planCard({ ...site, twitter_site: '@x', navigation: { main: [] }, theme: { ...site.theme, radius: 'round', hero: 'split' } }, ref, { title: 'T' }).hash).toBe(base);
  });

  it.each([
    ['title', { title: '東京ガイド' }],
    ['description', { title: 'Tokyo guide', description: '東京' }],
  ])('refuses an unsupported script in the %s', (_name, text) => {
    const plan = planCard(site, ref, text);
    expect(plan).toMatchObject({ draw: false, reason: 'unsupported_characters' });
    expect(plan.hash).toMatch(/^[0-9a-f]{64}$/);
  });

  it.each([
    ['empty', ''],
    ['only a zero-width space', '\u200b'],
    ['only spaces', '   '],
  ])('a title that is %s uses nothing of its own: no card without a site name, the site name with one', (_name, title) => {
    expect(planCard({ base_url: 'https://x.example' }, ref, { title })).toMatchObject({ draw: false, reason: 'no_text' });
    const named = planCard(site, ref, { title, description: '\u200b' });
    expect(named.draw && named.inputs).toMatchObject({ title: '', description: '', siteName: 'Ember & Oak' });
  });

  it('gives a forced redraw a file name of its own', () => {
    const hash = 'ab'.repeat(32);
    expect(cardStorageKey('org1', hash, 'mb3x9k')).toBe(`org1/share-cards/${'ab'.repeat(16)}-mb3x9k.png`);
    expect(cardStorageKey('org1', hash, '../x')).toBe(`org1/share-cards/${'ab'.repeat(16)}.png`);
    expect(cardStorageKey('org1', hash, '')).toBe(`org1/share-cards/${'ab'.repeat(16)}.png`);
  });

  it('refuses when the site name cannot be drawn', () => {
    expect(planCard({ ...site, name: '東京' }, ref, { title: 'T' }).draw).toBe(false);
  });

  it('marks a right-to-left title', () => {
    const plan = planCard(site, ref, { title: 'مرحبا world' });
    expect(plan.draw && plan.inputs.direction).toBe('rtl');
  });

  it('names the file by the hash, under the organization', () => {
    expect(cardStorageKey('org1', 'ab'.repeat(32))).toBe(`org1/share-cards/${'ab'.repeat(16)}.png`);
  });

  it('describes fonts with fallbacks', () => {
    expect(fontDescription('fraunces', true, 68)).toBe('Fraunces, Inter, Noto Sans Arabic, Noto Sans Hebrew, Noto Emoji Bold 68');
    expect(fontDescription('inter', false, 30)).toBe('Inter, Noto Sans Arabic, Noto Sans Hebrew, Noto Emoji 30');
    expect(fontDescription('nope', false, 30)).toBe('Inter, Noto Sans Arabic, Noto Sans Hebrew, Noto Emoji 30');
    expect(fontDescription(null, true, 46)).toContain('Inter, Noto Sans Arabic');
  });
});

describe('unpacking WOFF', () => {
  /** A WOFF file with the given tables (tag, bytes), compressing those that shrink. */
  function woff(tables: Array<[string, Buffer]>): Buffer {
    const header = Buffer.alloc(44);
    header.write('wOFF', 0, 'latin1');
    header.writeUInt32BE(0x00010000, 4);
    header.writeUInt16BE(tables.length, 12);
    const dir = Buffer.alloc(tables.length * 20);
    const bodies: Buffer[] = [];
    let offset = 44 + dir.length;
    tables.forEach(([tag, data], i) => {
      const packed = deflateSync(data);
      const stored = packed.length < data.length ? packed : data;
      dir.write(tag, i * 20, 'latin1');
      dir.writeUInt32BE(offset, i * 20 + 4);
      dir.writeUInt32BE(stored.length, i * 20 + 8);
      dir.writeUInt32BE(data.length, i * 20 + 12);
      dir.writeUInt32BE(0xdeadbeef, i * 20 + 16);
      bodies.push(stored);
      offset += stored.length;
    });
    return Buffer.concat([header, dir, ...bodies]);
  }

  it('restores every table byte for byte', () => {
    const cmap = Buffer.from('a'.repeat(1000));
    const head = Buffer.from([1, 2, 3, 4, 5]);
    const out = woffToSfnt(woff([['cmap', cmap], ['head', head]]));
    expect(out.readUInt32BE(0)).toBe(0x00010000);
    expect(out.readUInt16BE(4)).toBe(2);
    const table = (i: number) => {
      const e = 12 + i * 16;
      return { tag: out.toString('latin1', e, e + 4), checksum: out.readUInt32BE(e + 4), data: out.subarray(out.readUInt32BE(e + 8), out.readUInt32BE(e + 8) + out.readUInt32BE(e + 12)) };
    };
    expect(table(0)).toMatchObject({ tag: 'cmap', checksum: 0xdeadbeef });
    expect(table(0).data.equals(cmap)).toBe(true);
    expect(table(1).data.equals(head)).toBe(true);
    expect(out.readUInt32BE(12 + 16 + 8) % 4).toBe(0);
  });

  it.each([
    ['an empty buffer', Buffer.alloc(0)],
    ['another format', Buffer.concat([Buffer.from('wOF2'), Buffer.alloc(60)])],
    ['a directory longer than the file', (() => { const b = Buffer.alloc(44); b.write('wOFF', 0, 'latin1'); b.writeUInt16BE(9, 12); return b; })()],
    ['no tables', (() => { const b = Buffer.alloc(44); b.write('wOFF', 0, 'latin1'); return b; })()],
  ])('refuses %s', (_name, input) => {
    expect(() => woffToSfnt(input)).toThrow();
  });

  it('reads one table, and the ranges of a character map', () => {
    const cmap4 = Buffer.alloc(4 + 8 + 14 + 2 * 2 + 2 + 2 * 2 + 2 * 2 + 2 * 2);
    cmap4.writeUInt16BE(1, 2); // one encoding record
    cmap4.writeUInt16BE(3, 4); // Windows
    cmap4.writeUInt16BE(1, 6); // Unicode BMP
    cmap4.writeUInt32BE(12, 8);
    cmap4.writeUInt16BE(4, 12); // format 4
    cmap4.writeUInt16BE(4, 12 + 6); // two segments
    cmap4.writeUInt16BE(0x5a, 12 + 14); // end of segment 1
    cmap4.writeUInt16BE(0xffff, 12 + 16); // the closing segment
    cmap4.writeUInt16BE(0x41, 12 + 20); // start of segment 1 (after the pad)
    cmap4.writeUInt16BE(0xffff, 12 + 22);
    expect(cmapRanges(cmap4)).toEqual([[0x41, 0x5a]]);
    const file = woff([['cmap', cmap4], ['head', Buffer.from([1, 2, 3, 4])]]);
    expect(woffTable(file, 'cmap')!.equals(cmap4)).toBe(true);
    expect(woffTable(file, 'glyf')).toBeNull();
    expect(() => woffTable(Buffer.from('nope'), 'cmap')).toThrow();

    const cmap12 = Buffer.alloc(12 + 16 + 12);
    cmap12.writeUInt16BE(1, 2);
    cmap12.writeUInt16BE(3, 4);
    cmap12.writeUInt16BE(10, 6);
    cmap12.writeUInt32BE(12, 8);
    cmap12.writeUInt16BE(12, 12);
    cmap12.writeUInt32BE(1, 12 + 12);
    cmap12.writeUInt32BE(0x1f600, 12 + 16);
    cmap12.writeUInt32BE(0x1f64f, 12 + 20);
    expect(cmapRanges(cmap12)).toEqual([[0x1f600, 0x1f64f]]);
    expect(cmapRanges(Buffer.alloc(4))).toEqual([]);
  });

  it('refuses a table that claims more than it holds', () => {
    const bad = woff([['cmap', Buffer.from('a'.repeat(1000))]]);
    bad.writeUInt32BE(5000, 44 + 12);
    expect(() => woffToSfnt(bad)).toThrow();
  });
});
