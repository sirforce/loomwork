import { describe, expect, it } from 'vitest';
import { existsSync, readdirSync } from 'node:fs';
import { drawCard, prepareLogo, LOGO_MAX_BYTES } from '../../../src/modules/share-cards/draw.js';
import { prepareFonts, THEME_FAMILIES, FALLBACK_PACKAGES } from '../../../src/modules/share-cards/fonts.js';
import { planCard } from '../../../src/modules/share-cards/plan.js';
import type { SiteSettings } from '../../../src/modules/seo/seo.types.js';

const site: SiteSettings = { name: 'Ember & Oak', base_url: 'https://emberandoak.example', theme: { fonts: { heading: 'fraunces' } } };
const inputs = (title: string, description: string | null = null, over: SiteSettings = {}) => {
  const plan = planCard({ ...site, ...over }, { kind: 'page', resourceId: 'p1', locale: 'en' }, { title, description });
  if (!plan.draw) throw new Error('not drawable');
  return plan.inputs;
};
// Loaded on first use, after the code under test has put the fonts in place (as the API does)
const lib = async () => (await import('sharp')).default;
const size = async (png: Buffer) => {
  const sharp = await lib();
  const meta = await sharp(png).metadata();
  return { format: meta.format, width: meta.width, height: meta.height, alpha: meta.hasAlpha };
};
const png = async (width: number, height: number, background = '#ff0000') => (await lib())({ create: { width, height, channels: 4, background } }).png().toBuffer();

describe('fonts', () => {
  it('unpacks every theme family and the fallbacks once', () => {
    const fonts = prepareFonts();
    expect(prepareFonts()).toBe(fonts);
    expect(process.env.FONTCONFIG_FILE).toBe(fonts.configFile);
    expect(existsSync(fonts.configFile)).toBe(true);
    for (const key of [...Object.keys(THEME_FAMILIES), ...FALLBACK_PACKAGES]) expect(fonts.weights[key], key).toContain('400');
    const files = readdirSync(fonts.dir);
    expect(files.every((f) => f.endsWith('.ttf'))).toBe(true);
    expect(files.some((f) => f.startsWith('noto-sans-arabic-arabic-700'))).toBe(true);
    expect(files.some((f) => f.startsWith('noto-emoji-'))).toBe(true);
  });
});

describe('drawing a card', () => {
  it('draws a 1200x630 PNG without transparency', async () => {
    const card = await drawCard(inputs('Our autumn roast lands on Friday', 'Two farms, one roast.'));
    expect(await size(card.png)).toEqual({ format: 'png', width: 1200, height: 630, alpha: false });
    expect(card.layout).toMatchObject({ titleSize: 68, logo: false, direction: 'ltr' });
    expect(card.layout.descriptionLines).toBe(1);
  });

  it('shrinks a longer title and cuts a very long one', async () => {
    const medium = await drawCard(inputs('A headline that is long enough to need a third line at the largest size, so it steps down once'));
    expect(medium.layout.titleSize).toBeLessThan(68);
    const long = await drawCard(inputs('word '.repeat(60).trim(), 'A description that will not fit.'));
    expect(long.layout.titleSize).toBe(46);
    expect(long.layout.titleLines).toBeLessThanOrEqual(4);
    expect(await size(long.png)).toMatchObject({ width: 1200, height: 630 });
  });

  it('cuts a title that is one unbroken word', async () => {
    const card = await drawCard(inputs('x'.repeat(300)));
    expect(card.layout.titleLines).toBeLessThanOrEqual(4);
    expect(await size(card.png)).toMatchObject({ width: 1200, height: 630 });
  });

  it('cuts inside a first word that is too long on its own, and keeps what fits', async () => {
    const card = await drawCard(inputs(`https://example.com/${'a-very-long-path-segment/'.repeat(12)} and more`));
    expect(card.layout.titleSize).toBe(46);
    expect(card.layout.titleLines).toBeGreaterThanOrEqual(3);
    expect(card.layout.titleLines).toBeLessThanOrEqual(4);
  });

  it('draws the site name as the title when the title has nothing to see, and refuses a card with no text at all', async () => {
    const card = await drawCard(inputs('\u200b', '\u200b'));
    expect(card.layout).toMatchObject({ titleLines: 1, descriptionLines: 0 });
    await expect(drawCard({ ...inputs('x'), title: '', siteName: '' })).rejects.toThrow(/title or a site name/);
  });

  it('keeps a very long host and site name out of the text above them', async () => {
    const long = await drawCard(inputs('Title', 'Description', { name: 'A site name that is much too long to sit beside anything at all in the footer of a card, really', base_url: `https://${'sub.'.repeat(30)}example.com` }));
    const short = await drawCard(inputs('Title', 'Description', { name: 'Short' }));
    expect(await size(long.png)).toMatchObject({ width: 1200, height: 630 });
    // The footers differ; above them (y < 480) the cards are the same picture: nothing ran up into the body
    expect(long.png.equals(short.png)).toBe(false);
    const top = async (png: Buffer) => (await lib())(png).extract({ left: 0, top: 0, width: 1200, height: 480 }).raw().toBuffer();
    expect((await top(long.png)).equals(await top(short.png))).toBe(true);
  });

  it('draws without a description', async () => {
    const card = await drawCard(inputs('Just a title'));
    expect(card.layout.descriptionLines).toBe(0);
    expect(await size(card.png)).toMatchObject({ width: 1200, height: 630 });
  });

  it('keeps a long description to three lines', async () => {
    const card = await drawCard(inputs('Short', 'A sentence about coffee and the people who grow it. '.repeat(12)));
    expect(card.layout.descriptionLines).toBeLessThanOrEqual(3);
    expect(card.layout.descriptionLines).toBeGreaterThanOrEqual(2);
  });

  it.each([
    ['emoji', 'Launch day 🚀🎉 for everyone 👩‍💻', 'ltr'],
    ['Arabic', 'مرحبا بكم في موقعنا الجديد: أخبار هذا الأسبوع', 'rtl'],
    ['Hebrew', 'שלום עולם: המדריך המלא לקפה ביתי', 'rtl'],
    ['Cyrillic and Greek', 'Привет, мир. Γειά σου Κόσμε', 'ltr'],
    ['markup characters', '<script>alert("x")</script> & more', 'ltr'],
  ])('draws %s text', async (_name, title, dir) => {
    const card = await drawCard(inputs(title, title));
    expect(await size(card.png)).toMatchObject({ format: 'png', width: 1200, height: 630 });
    expect(card.layout.direction).toBe(dir);
  });

  it('draws with every theme font', async () => {
    for (const key of Object.keys(THEME_FAMILIES)) {
      const card = await drawCard(inputs('Heading in a theme font', 'Body text', { theme: { fonts: { heading: key, body: key } } }));
      expect(await size(card.png), key).toMatchObject({ width: 1200, height: 630 });
    }
  });

  it('is the same picture for the same inputs', async () => {
    const a = await drawCard(inputs('Same', 'Same'));
    const b = await drawCard(inputs('Same', 'Same'));
    expect(a.png.equals(b.png)).toBe(true);
    const c = await drawCard(inputs('Other', 'Same'));
    expect(a.png.equals(c.png)).toBe(false);
  });

  it('draws a card with nothing but a site name', async () => {
    const card = await drawCard(inputs('', null));
    expect(await size(card.png)).toMatchObject({ width: 1200, height: 630 });
  });
});

describe('the logo', () => {
  it('puts a PNG logo on the card', async () => {
    const withLogo = await drawCard(inputs('Title'), await png(400, 200));
    const without = await drawCard(inputs('Title'), null);
    expect(withLogo.layout.logo).toBe(true);
    expect(withLogo.png.equals(without.png)).toBe(false);
  });

  it('scales a logo into the footer', async () => {
    const wide = await prepareLogo(await png(2000, 200));
    expect(wide).toMatchObject({ width: 240 });
    const tall = await prepareLogo(await png(100, 1000));
    expect(tall).toMatchObject({ height: 64 });
    const small = await prepareLogo(await png(20, 20));
    expect(small).toMatchObject({ width: 20, height: 20 });
  });

  it.each([
    ['none', null],
    ['empty', Buffer.alloc(0)],
    ['an SVG', Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="10" height="10"><rect width="10" height="10"/></svg>')],
    ['text', Buffer.from('not an image at all')],
    ['a truncated PNG', Buffer.from('89504e470d0a1a0a0000000d49484452', 'hex')],
    ['an SVG with a byte order mark and a declaration', Buffer.from('\ufeff<?xml version="1.0"?><svg xmlns="http://www.w3.org/2000/svg"/>')],
    ['a TIFF', Buffer.from('49492a00080000000000000000000000', 'hex')],
    ['one over the size limit', Buffer.alloc(LOGO_MAX_BYTES + 1, 1)],
  ])('draws without a logo that is %s', async (_name, logo) => {
    expect(await prepareLogo(logo)).toBeNull();
    const card = await drawCard(inputs('Title'), logo);
    expect(card.layout.logo).toBe(false);
    expect(await size(card.png)).toMatchObject({ width: 1200, height: 630 });
  });

  it('accepts JPEG and WebP', async () => {
    const base = (await lib())({ create: { width: 100, height: 50, channels: 3, background: '#00ff00' } });
    expect(await prepareLogo(await base.clone().jpeg().toBuffer())).not.toBeNull();
    expect(await prepareLogo(await base.clone().webp().toBuffer())).not.toBeNull();
  });
});
