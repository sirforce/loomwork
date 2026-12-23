/**
 * What a visitor reads on pages rendered from fields, and where the site's own pages are linked from other locales.
 * Identical in the Next.js and Astro starters.
 */
import { describe, expect, it } from 'vitest';
import { choiceLabel, describeField, describeFields, href } from '@/lib/loomwork/content';
import { applyDemo, demoBanner, DEMO_PATH, PARTLY_TRANSLATED } from '@/lib/loomwork/demo';
import { defaultLocaleOnly } from '@/lib/loomwork/paths';
import { buildPageModel } from '@/lib/loomwork/page-model';
import { languageLinks, resolveRoute } from '@/lib/loomwork/routing';
import { navigation } from '@/lib/loomwork/site';
import { faviconTarget, siteChrome } from '@/lib/loomwork/site-pages';
import { fixture } from '../fixtures';

const coffee = fixture('ember-and-oak');
const shop = { ...coffee.index, commerce: true as const };
const fr = { index: shop, locale: 'fr' };
const en = { index: shop, locale: 'en' };

describe('pages the site serves in its default locale only', () => {
  it('knows them: /privacy, /demo, /forms/<key>, and /shop when the CMS has a catalog', () => {
    for (const path of ['/privacy', '/demo', '/forms/newsletter']) expect(defaultLocaleOnly(path, false)).toBe(true);
    for (const path of ['/shop', '/shop/cart', '/shop/guji-highlands']) {
      expect(defaultLocaleOnly(path, true)).toBe(true);
      expect(defaultLocaleOnly(path, false)).toBe(false);
    }
    for (const path of ['/', '/about', '/contact', '/shopping', '/forms']) expect(defaultLocaleOnly(path, true)).toBe(false);
  });

  it('links to them without a locale prefix, so a French page never links to a 404', () => {
    expect(href(fr, '/about')).toBe('/fr/about');
    expect(href(fr, '/shop')).toBe('/shop');
    expect(href(fr, '/shop/guji-highlands?sku=1')).toBe('/shop/guji-highlands?sku=1');
    expect(href(fr, '/privacy')).toBe('/privacy');
    expect(href(fr, '/demo')).toBe('/demo');
    expect(href(fr, '/forms/newsletter')).toBe('/forms/newsletter');
    // without a catalog, /shop is content like any other page
    expect(href({ index: coffee.index, locale: 'fr' }, '/shop')).toBe(coffee.index.commerce ? '/shop' : '/fr/shop');
  });

  it('keeps the shop in the French menu, at its one address', () => {
    const nav = navigation(shop, 'fr');
    expect(nav.find((l) => l.label === 'Shop')?.href).toBe('/shop');
    expect(nav.some((l) => l.href.startsWith('/fr/shop'))).toBe(false);
    // the automatic menu lists the shop in every locale too
    const auto = navigation({ ...shop, site: { ...shop.site, navigation: undefined } }, 'fr');
    expect(auto.filter((l) => l.href === '/shop')).toHaveLength(1);
    expect(auto.some((l) => l.href.startsWith('/fr/shop'))).toBe(false);
  });

  it('offers no language switcher on them', () => {
    for (const path of ['/shop', '/shop/cart', '/privacy', '/demo', '/forms/contact']) {
      expect(languageLinks(shop, { kind: 'page', locale: 'en', path }, null)).toEqual([]);
      expect(siteChrome(shop, path, true).languages).toEqual([]);
    }
    expect(languageLinks(shop, { kind: 'page', locale: 'en', path: '/about' }, null).map((l) => l.href)).toEqual(['/about', '/fr/about']);
  });
});

describe('numbers a visitor reads', () => {
  const text = (key: string, value: unknown, fields: Record<string, unknown> = {}) => {
    const v = describeField(en, key, value, fields);
    return v && 'text' in v ? `${v.label}: ${v.text}` : v;
  };

  it('never groups a year', () => {
    expect(text('year', 2025)).toBe('Year: 2025');
    expect(text('joined_year', 2015)).toBe('Joined year: 2015');
    expect(text('since_year', 2018)).toBe('Since year: 2018');
    expect(text('founded', 1998)).toBe('Founded: 1998');
    expect(text('year_opened', 2016)).toBe('Year opened: 2016');
    // other numbers keep their grouping
    expect(text('seat_limit', 1000)).toBe('Seat limit: 1,000');
    expect(text('salary_minimum', 118000)).toBe('Salary minimum: 118,000');
    expect(text('years', 12000)).toBe('Years: 12,000');
  });

  it('gives measures their unit', () => {
    expect(text('water_temp_c', 94)).toBe('Water temperature: 94 °C');
    expect(text('oven_temperature_f', 425)).toBe('Oven temperature: 425 °F');
    expect(text('water_grams', 320)).toBe('Water: 320 g');
    expect(text('coffee_grams', 20)).toBe('Coffee: 20 g');
    expect(text('dose_g', 18.5)).toBe('Dose: 18.5 g');
    expect(text('milk_ml', 1200)).toBe('Milk: 1,200 ml');
    expect(text('total_minutes', 4)).toBe('Total: 4 minutes');
  });

  it('reads seconds as a duration', () => {
    expect(text('seconds', 40)).toBe('Time: 40 s');
    expect(text('seconds', 60)).toBe('Time: 1 min');
    expect(text('seconds', 90)).toBe('Time: 1 min 30 s');
    expect(text('steep_seconds', 240)).toBe('Steep: 4 min');
  });
});

describe('fields that are not facts for a visitor', () => {
  it('shows a lone picture without a heading that names its field', () => {
    for (const key of ['hero_image', 'image', 'cover_image', 'photo']) {
      const v = describeField(en, key, 'https://m.example/a.jpg', {});
      expect(v?.kind).toBe('image');
      expect(v?.label).toBe('');
    }
    expect(describeField(en, 'floor_plan', 'https://m.example/plan.png', {})?.label).toBe('Floor plan');
  });

  it('leaves out colour codes, option keys and form settings', () => {
    const keys = (fields: Record<string, unknown>) => describeFields(en, fields).map((v) => v.key);
    expect(keys({ finish: 'Matte powder coat', swatch: '#4f6b4a', option_value: 'Moss' })).toEqual(['finish']);
    expect(keys({ frequency: 'fortnightly', placeholder: 'you@example.com', email_placeholder: 'x', button_label: 'Subscribe free', privacy_note: 'We only use your email.' })).toEqual(['frequency', 'privacy_note']);
    // a button label with its URL is a link
    const link = describeFields(en, { button_label: 'Subscribe free', button_url: '/forms/newsletter' });
    expect(link).toHaveLength(1);
    expect(link[0]).toMatchObject({ kind: 'link', link: { href: '/forms/newsletter', label: 'Subscribe free' } });
    // labels that are content stay
    expect(keys({ duration_label: '5 to 7 weeks' })).toEqual(['duration_label']);
  });

  it('writes machine values as words', () => {
    expect(choiceLabel('employment_type', 'FULL_TIME')).toBe('Full time');
    expect(choiceLabel('salary_unit', 'YEAR')).toBe('Year');
    expect(choiceLabel('currency', 'USD')).toBe('USD');
    expect(choiceLabel('country', 'USA')).toBe('USA');
    expect(choiceLabel('grind', 'medium-fine')).toBe('Medium Fine');
  });
});

describe('the sample pages read as finished', () => {
  it('a brew guide gives its measures units and its steps a time', async () => {
    const route = resolveRoute(coffee.index, '/brew-guides/pour-over')!;
    const model = await buildPageModel(coffee.index, route, coffee.ds);
    const json = JSON.stringify(model);
    expect(json).toContain('"label":"Water temperature","kind":"number","text":"94 °C"');
    expect(json).toContain('"text":"320 g"');
    expect(json).toContain('"label":"Time","kind":"number","text":"1 min"');
    expect(json).not.toContain('Water temp c');
    expect(json).not.toContain('"label":"Seconds"');
  });

  it('a Volta colourway shows no swatch code, option key or "Hero image" heading', async () => {
    const volta = fixture('volta');
    const route = resolveRoute(volta.index, '/colours/moss')!;
    const json = JSON.stringify(await buildPageModel(volta.index, route, volta.ds));
    expect(json).toContain('Matte powder coat');
    expect(json).not.toContain('#4f6b4a');
    expect(json).not.toContain('"label":"Option value"');
    expect(json).not.toContain('"label":"Hero image"');
  });

  it("the Wayfarer newsletter section links to its form and shows no form settings", async () => {
    const travel = fixture('wayfarer-journal');
    const route = resolveRoute(travel.index, '/newsletter')!;
    const model = await buildPageModel(travel.index, route, travel.ds);
    const section = JSON.stringify((model as unknown as { sections: unknown[] }).sections[0]);
    expect(section).toContain('"cta":{"href":"/forms/newsletter","label":"Subscribe free"}');
    expect(section).not.toContain('you@example.com');
    expect(section).not.toContain('"label":"Button label"');
    expect(travel.pack as unknown as { forms: Array<{ key: string }> }).toHaveProperty('forms');
    expect((travel.pack as unknown as { forms: Array<{ key: string }> }).forms.map((f) => f.key)).toContain('newsletter');
  });
});

describe('demo sites', () => {
  it('say so when a page is in a locale the demo only partly covers', async () => {
    expect(demoBanner('Ember & Oak').note).toBeUndefined();
    expect(demoBanner('Ember & Oak', PARTLY_TRANSLATED).note).toBe(PARTLY_TRANSLATED);
    const model = (await buildPageModel(coffee.index, resolveRoute(coffee.index, '/fr/about')!, coffee.ds))!;
    expect(applyDemo(model, coffee.index).chrome.demoNote).toBe(PARTLY_TRANSLATED);
    const english = (await buildPageModel(coffee.index, resolveRoute(coffee.index, '/about')!, coffee.ds))!;
    expect(applyDemo(english, coffee.index).chrome.demoNote).toBeUndefined();
  });

  it("send the fictional business's social profiles to the demo page", async () => {
    const model = (await buildPageModel(coffee.index, resolveRoute(coffee.index, '/about')!, coffee.ds))!;
    expect(model.chrome.social?.some((l) => l.url.startsWith('https://'))).toBe(true);
    const demo = applyDemo(model, coffee.index);
    for (const l of demo.chrome.social ?? []) expect(l.url.startsWith('mailto:') || l.url === DEMO_PATH).toBe(true);
    for (const l of siteChrome(coffee.index, '/privacy', true).social ?? []) expect(l.url.startsWith('mailto:') || l.url === DEMO_PATH).toBe(true);
    // a real site keeps its profiles
    expect(siteChrome(coffee.index, '/privacy', false).social).toEqual(model.chrome.social);
  });
});

describe('/favicon.ico', () => {
  it('leads to the icon the pages name: the logo, else the bundled icon', () => {
    expect(faviconTarget('https://media.test/logo.png', '/icon.svg')).toBe('https://media.test/logo.png');
    expect(faviconTarget('/logo.png', '/icon.svg')).toBe('/logo.png');
    expect(faviconTarget(null, '/icon.svg')).toBe('/icon.svg');
    expect(faviconTarget('javascript:alert(1)', '/icon.svg')).toBe('/icon.svg');
    expect(faviconTarget('//evil.example/x.png', '/favicon.svg')).toBe('/favicon.svg');
  });
});
