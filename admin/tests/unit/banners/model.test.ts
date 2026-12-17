import { describe, it, expect } from 'vitest';
import {
  STATUS_INFO,
  bannerErrorsFromResponse,
  bannerPathMatches,
  bannerStatus,
  cleanBanner,
  collapsedLabel,
  duplicateBanner,
  mergeBannersIntoSite,
  messageParts,
  moveBanner,
  newBanner,
  pathsWithoutMatch,
  slugifyBannerId,
  uniqueBannerId,
  validateBanner,
  validateBanners,
  type SiteBanner,
} from '@/lib/banners/model';

const NOW = new Date('2026-12-17T12:00:00Z');

const banner = (over: Partial<SiteBanner> = {}): SiteBanner => ({
  id: 'holiday',
  message: 'Closed 24–26 December',
  title: null,
  link: null,
  tone: 'info',
  starts_at: null,
  ends_at: null,
  timezone: null,
  scope: 'site',
  paths: [],
  exclude_paths: [],
  dismissible: false,
  collapsible: false,
  locales: null,
  ...over,
});

describe('bannerStatus', () => {
  it('is live while the window is open (start inclusive, end exclusive)', () => {
    expect(bannerStatus(banner({ starts_at: '2026-12-17T12:00:00Z' }), NOW)).toBe('live');
    expect(bannerStatus(banner({ starts_at: '2026-12-01T00:00:00Z', ends_at: '2026-12-31T00:00:00Z' }), NOW)).toBe('live');
    expect(bannerStatus(banner({ ends_at: '2026-12-18T00:00:00Z' }), NOW)).toBe('live');
  });

  it('is scheduled when it starts later', () => {
    expect(bannerStatus(banner({ starts_at: '2026-12-24T00:00:00Z' }), NOW)).toBe('scheduled');
  });

  it('is ended once the end has passed', () => {
    expect(bannerStatus(banner({ ends_at: '2026-12-17T12:00:00Z' }), NOW)).toBe('ended');
    expect(bannerStatus(banner({ starts_at: '2026-11-01T00:00:00Z', ends_at: '2026-11-02T00:00:00Z' }), NOW)).toBe('ended');
  });

  it('calls a banner with no window "draft", and says plainly that it shows on the site', () => {
    expect(bannerStatus(banner(), NOW)).toBe('draft');
    expect(STATUS_INFO.draft.label).toBe('No dates');
    expect(STATUS_INFO.draft.label).not.toMatch(/draft/i);
    expect(STATUS_INFO.draft.description).toMatch(/shows on the site/i);
    expect(STATUS_INFO.live.label).toBe('Live');
    expect(STATUS_INFO.scheduled.label).toBe('Scheduled');
    expect(STATUS_INFO.ended.label).toBe('Ended');
  });
});

describe('ids', () => {
  it('slugifies a title or message', () => {
    expect(slugifyBannerId('Closed 24–26 December!')).toBe('closed-24-26-december');
    expect(slugifyBannerId('  Ünïcode — Café  ')).toBe('unicode-cafe');
    expect(slugifyBannerId('a'.repeat(100))).toHaveLength(64);
    expect(slugifyBannerId('***')).toBe('');
  });

  it('makes ids unique', () => {
    expect(uniqueBannerId('sale', ['sale', 'sale-2'])).toBe('sale-3');
    expect(uniqueBannerId('', [])).toBe('banner');
    expect(uniqueBannerId('a'.repeat(64), ['a'.repeat(64)])).toMatch(/^a{62}-2$/);
  });

  it('adds a new site-wide info banner with a free id', () => {
    const b = newBanner(['banner']);
    expect(b).toMatchObject({ id: 'banner-2', tone: 'info', scope: 'site', message: '', dismissible: true, collapsible: false });
  });

  it('duplicates without updated_at and with a new id', () => {
    const copy = duplicateBanner(banner({ updated_at: '2026-12-01T00:00:00.000Z' }), ['holiday']);
    expect(copy.id).toBe('holiday-copy');
    expect(copy.updated_at).toBeUndefined();
    expect(copy.message).toBe('Closed 24–26 December');
  });
});

describe('moveBanner', () => {
  it('moves an item and leaves the list intact otherwise', () => {
    const list = ['a', 'b', 'c'].map((id) => banner({ id }));
    expect(moveBanner(list, 0, 2).map((b) => b.id)).toEqual(['b', 'c', 'a']);
    expect(moveBanner(list, 2, 0).map((b) => b.id)).toEqual(['c', 'a', 'b']);
    expect(moveBanner(list, 0, -1)).toBe(list);
    expect(list.map((b) => b.id)).toEqual(['a', 'b', 'c']);
  });
});

describe('validateBanner (mirrors the API)', () => {
  it('accepts a complete banner', () => {
    expect(validateBanner(banner(), [])).toEqual({});
  });

  it('checks the id format and uniqueness', () => {
    expect(validateBanner(banner({ id: 'Bad Id' }), []).id).toBe('Lowercase letters, numbers and hyphens, up to 64');
    expect(validateBanner(banner(), ['holiday']).id).toBe('Another banner already uses this id');
  });

  it('requires a message of at most 300 characters with safe links', () => {
    expect(validateBanner(banner({ message: '   ' }), []).message).toBe('Write a message');
    expect(validateBanner(banner({ message: 'x'.repeat(301) }), []).message).toBe('At most 300 characters (301 now)');
    expect(validateBanner(banner({ message: 'See [this](javascript:alert(1))' }), []).message).toBe('Links must be site paths or https URLs');
    expect(validateBanner(banner({ message: 'See [this](http://x.com)' }), []).message).toBe('Links must be site paths or https URLs');
    expect(validateBanner(banner({ message: 'See [this](//evil.com)' }), []).message).toBe('Links must be site paths or https URLs');
    expect(validateBanner(banner({ message: 'See [hours](/visit) or [map](https://maps.example)' }), [])).toEqual({});
  });

  it('limits the title and checks the link', () => {
    expect(validateBanner(banner({ title: 'x'.repeat(81) }), []).title).toBe('At most 80 characters');
    expect(validateBanner(banner({ link: { label: '', url: '/shop' } }), [])['link.label']).toBe('Add the link text');
    expect(validateBanner(banner({ link: { label: 'Shop', url: 'shop' } }), [])['link.url']).toBe('A site path starting with / or an https:// URL');
    expect(validateBanner(banner({ link: { label: '', url: '' } }), [])).toEqual({});
  });

  it('needs the end after the start', () => {
    const errors = validateBanner(banner({ starts_at: '2026-12-24T00:00:00Z', ends_at: '2026-12-24T00:00:00Z' }), []);
    expect(errors.ends_at).toBe('The end must be after the start');
  });

  it('needs at least one valid path for a page banner', () => {
    expect(validateBanner(banner({ scope: 'pages', paths: [] }), []).paths).toBe('A page banner needs at least one path');
    expect(validateBanner(banner({ scope: 'pages', paths: ['shop'] }), []).paths).toBe('"shop": a path starting with /, optionally ending in /* for a prefix');
    expect(validateBanner(banner({ scope: 'pages', paths: ['/blog/*', '/shop'] }), [])).toEqual({});
    expect(validateBanner(banner({ exclude_paths: ['/a b'] }), []).exclude_paths).toMatch(/^"\/a b"/);
  });

  it('checks the time zone and translations', () => {
    expect(validateBanner(banner({ timezone: 'Mars/Olympus' }), []).timezone).toBe('An IANA time zone, e.g. Europe/London');
    expect(validateBanner(banner({ translations: { fr: { message: 'x'.repeat(301) } } }), [])['translations.fr.message']).toBe(
      'At most 300 characters (301 now)'
    );
  });

  it('validates a list with duplicate ids per index', () => {
    const errors = validateBanners([banner(), banner()]);
    expect(errors[1]?.id).toBe('Another banner already uses this id');
    expect(errors[0]).toBeUndefined();
  });
});

describe('cleanBanner and saving', () => {
  it('drops empty optionals and paths the scope ignores, keeping updated_at', () => {
    const cleaned = cleanBanner(
      banner({ title: '  ', link: { label: '', url: '' }, paths: ['/x'], exclude_paths: ['/checkout'], updated_at: '2026-12-01T00:00:00.000Z', locales: [] })
    );
    expect(cleaned).toMatchObject({ title: null, link: null, paths: [], exclude_paths: ['/checkout'], locales: null, updated_at: '2026-12-01T00:00:00.000Z' });
    expect(cleanBanner(banner({ scope: 'pages', paths: ['/x'], exclude_paths: ['/y'] }))).toMatchObject({ paths: ['/x'], exclude_paths: [] });
  });

  it('merges the banners into the site, keeping every other key', () => {
    const site = { name: 'Harbor', theme: { mode: 'dark' }, banners: [] };
    const merged = mergeBannersIntoSite(site, [banner()]);
    expect(merged.name).toBe('Harbor');
    expect(merged.theme).toEqual({ mode: 'dark' });
    expect(merged.banners).toHaveLength(1);
  });

  it('reads API errors', () => {
    expect(bannerErrorsFromResponse({ details: { errors: { banners: ['Must be after starts_at'] } } })).toEqual(['Must be after starts_at']);
    expect(bannerErrorsFromResponse({ details: { errors: { 'banners.0.id': ['Bad'] } } })).toEqual(['Banner 1 id: Bad']);
    expect(bannerErrorsFromResponse({ details: { errors: { name: ['Too long'] } } })).toEqual(['name: Too long']);
    expect(bannerErrorsFromResponse({ error: 'Forbidden' })).toEqual(['Forbidden']);
  });
});

describe('paths', () => {
  it('matches exact paths and prefixes like the starters', () => {
    expect(bannerPathMatches('/shop', '/shop/')).toBe(true);
    expect(bannerPathMatches('/shop', '/shop/hats')).toBe(false);
    expect(bannerPathMatches('/blog/*', '/blog')).toBe(true);
    expect(bannerPathMatches('/blog/*', '/blog/roasting')).toBe(true);
    expect(bannerPathMatches('/blog/*', '/blogroll')).toBe(false);
    expect(bannerPathMatches('/*', '/anything')).toBe(true);
  });

  it('lists rules that match no known page', () => {
    expect(pathsWithoutMatch(['/shop', '/blog/*', '/nope'], ['/', '/shop', '/blog/first'])).toEqual(['/nope']);
    // Nothing known: no warnings rather than false alarms
    expect(pathsWithoutMatch(['/nope'], [])).toEqual([]);
  });
});

describe('message rendering', () => {
  it('turns **bold** and safe links into parts and leaves the rest as text (as the starters do)', () => {
    expect(messageParts('**Closed** Monday. [Book](/reservations) or [x](javascript:alert(1)) <b>hi</b>')).toEqual([
      { type: 'bold', text: 'Closed' },
      { type: 'text', text: ' Monday. ' },
      { type: 'link', text: 'Book', url: '/reservations' },
      { type: 'text', text: ' or ' },
      { type: 'text', text: 'x' },
      { type: 'text', text: ') <b>hi</b>' },
    ]);
  });

  it('labels the collapsed bar with the title or the first 8 words', () => {
    expect(collapsedLabel({ title: 'Closed Mondays', message: 'whatever' })).toBe('Closed Mondays');
    expect(collapsedLabel({ title: null, message: 'one **two** three four five six seven eight nine ten' })).toBe('one two three four five six seven eight…');
    expect(collapsedLabel({ title: '', message: 'short [one](/x)' })).toBe('short one');
  });
});
