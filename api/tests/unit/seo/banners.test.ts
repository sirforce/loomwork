/**
 * Notification banners (spec 061): validation, `updated_at` stamping and read-time filtering.
 */
import { describe, it, expect } from 'vitest';
import { siteSettingsSchema } from '../../../src/modules/seo/seo.schemas.js';
import { bannersForRead, stampBanners, MAX_BANNERS } from '../../../src/modules/seo/banners.js';
import type { SiteBanner } from '../../../src/modules/seo/seo.types.js';

const base = { id: 'holiday', message: 'Closed 24–26 December. [Opening hours](/visit)', tone: 'info', scope: 'site' };
const parse = (banners: unknown[]) => siteSettingsSchema.safeParse({ banners });
const ok = (banners: unknown[]) => expect(parse(banners).success).toBe(true);
const bad = (banners: unknown[]) => expect(parse(banners).success).toBe(false);

describe('site.banners schema', () => {
  it('accepts a full banner and fills defaults', () => {
    const r = siteSettingsSchema.safeParse({
      banners: [
        {
          ...base,
          title: 'Holidays',
          link: { label: 'Order now', url: 'https://shop.example/order' },
          tone: 'warning',
          starts_at: '2026-12-20T00:00:00Z',
          ends_at: '2027-01-02T00:00:00+01:00',
          timezone: 'Europe/London',
          scope: 'site',
          exclude_paths: ['/checkout', '/shop/*'],
          dismissible: true,
          collapsible: true,
          locales: ['en', 'fr'],
          translations: { fr: { message: 'Fermé du 24 au 26 décembre.', title: 'Fêtes' } },
        },
        { id: 'mondays', message: 'Closed Mondays', scope: 'pages', paths: ['/reservations'] },
      ],
    });
    expect(r.success).toBe(true);
    const second = r.success ? r.data.banners![1]! : null;
    expect(second).toMatchObject({ tone: 'info', dismissible: false, collapsible: false, exclude_paths: [], paths: ['/reservations'] });
  });

  it('validates ids: slug format and unique', () => {
    bad([{ ...base, id: 'Has Spaces' }]);
    bad([{ ...base, id: '' }]);
    bad([{ ...base, id: 'x'.repeat(65) }]);
    bad([base, { ...base }]);
    ok([base, { ...base, id: 'other' }]);
  });

  it('limits the list to 10 banners', () => {
    expect(MAX_BANNERS).toBe(10);
    ok(Array.from({ length: 10 }, (_, i) => ({ ...base, id: `b${i}` })));
    bad(Array.from({ length: 11 }, (_, i) => ({ ...base, id: `b${i}` })));
  });

  it('requires a message of at most 300 characters', () => {
    bad([{ ...base, message: '' }]);
    bad([{ ...base, message: 'x'.repeat(301) }]);
    ok([{ ...base, message: 'x'.repeat(300) }]);
  });

  it('allows only site paths and https links, in the call to action and inline', () => {
    bad([{ ...base, link: { label: 'Go', url: 'javascript:alert(1)' } }]);
    bad([{ ...base, link: { label: 'Go', url: 'http://plain.example' } }]);
    bad([{ ...base, link: { label: 'Go', url: '//evil.example' } }]);
    bad([{ ...base, link: { label: '', url: '/x' } }]);
    bad([{ ...base, message: 'See [this](javascript:alert(1))' }]);
    bad([{ ...base, message: 'See [this](data:text/html,x)' }]);
    ok([{ ...base, message: 'See [this](https://example.com/x) and **that**' }]);
  });

  it('requires ends_at after starts_at, with either open-ended', () => {
    bad([{ ...base, starts_at: '2026-12-20T00:00:00Z', ends_at: '2026-12-19T00:00:00Z' }]);
    bad([{ ...base, starts_at: '2026-12-20T00:00:00Z', ends_at: '2026-12-20T00:00:00Z' }]);
    bad([{ ...base, starts_at: 'next tuesday' }]);
    ok([{ ...base, starts_at: '2026-12-20T00:00:00Z', ends_at: null }]);
    ok([{ ...base, starts_at: null, ends_at: '2026-12-20T00:00:00Z' }]);
  });

  it('checks scope, paths and exclusions', () => {
    bad([{ ...base, scope: 'pages', paths: [] }]);
    bad([{ ...base, scope: 'pages' }]);
    bad([{ ...base, scope: 'everywhere' }]);
    bad([{ ...base, scope: 'pages', paths: ['shop'] }]);
    bad([{ ...base, scope: 'pages', paths: ['/sh op'] }]);
    bad([{ ...base, scope: 'pages', paths: ['/a*b'] }]);
    bad([{ ...base, scope: 'pages', paths: Array.from({ length: 51 }, (_, i) => `/p${i}`) }]);
    ok([{ ...base, scope: 'pages', paths: ['/', '/blog/*', '/shop'] }]);
  });

  it('accepts IANA time zones only and known tones', () => {
    bad([{ ...base, timezone: 'Mars/Olympus' }]);
    ok([{ ...base, timezone: 'UTC' }]);
    ok([{ ...base, timezone: 'America/New_York' }]);
    bad([{ ...base, tone: 'party' }]);
  });

  it('rejects unknown keys', () => {
    bad([{ ...base, colour: 'red' }]);
  });
});

const b = (over: Partial<SiteBanner>): SiteBanner => ({
  id: 'x', message: 'Hello', tone: 'info', scope: 'site', paths: [], exclude_paths: [], dismissible: false, collapsible: false, ...over,
});

describe('stampBanners', () => {
  const now = new Date('2026-12-17T12:00:00Z');

  it('stamps new and changed banners, keeps unchanged ones, and stores times in UTC', () => {
    const stored = [
      b({ id: 'same', updated_at: '2026-12-01T00:00:00.000Z' }),
      b({ id: 'changed', message: 'Old', updated_at: '2026-12-01T00:00:00.000Z' }),
    ];
    const out = stampBanners(
      [
        b({ id: 'same', updated_at: '1999-01-01T00:00:00.000Z' }),
        b({ id: 'changed', message: 'New' }),
        b({ id: 'new', starts_at: '2026-12-20T01:00:00+01:00' }),
      ],
      stored,
      now
    );
    expect(out.map((x) => x.updated_at)).toEqual(['2026-12-01T00:00:00.000Z', now.toISOString(), now.toISOString()]);
    expect(out[2]!.starts_at).toBe('2026-12-20T00:00:00.000Z');
  });

  it('treats a re-ordered list as unchanged banners', () => {
    const stored = [b({ id: 'a', updated_at: '2026-01-01T00:00:00.000Z' }), b({ id: 'b', updated_at: '2026-02-01T00:00:00.000Z' })];
    const out = stampBanners([b({ id: 'b' }), b({ id: 'a' })], stored, now);
    expect(out.map((x) => x.updated_at)).toEqual(['2026-02-01T00:00:00.000Z', '2026-01-01T00:00:00.000Z']);
  });
});

describe('bannersForRead', () => {
  const now = new Date('2026-12-17T12:00:00Z');
  const banners = [
    b({ id: 'always' }),
    b({ id: 'live', starts_at: '2026-12-01T00:00:00.000Z', ends_at: '2026-12-31T00:00:00.000Z' }),
    b({ id: 'soon', starts_at: '2026-12-20T00:00:00.000Z' }),
    b({ id: 'ended', ends_at: '2026-12-10T00:00:00.000Z' }),
    b({ id: 'later', starts_at: '2027-01-05T00:00:00.000Z', ends_at: '2027-01-06T00:00:00.000Z' }),
  ];

  it('returns only the banners active now, in order, and the next start or end', () => {
    const r = bannersForRead(banners, now);
    expect(r.banners.map((x) => x.id)).toEqual(['always', 'live']);
    expect(r.banners_next_change_at).toBe('2026-12-20T00:00:00.000Z');
  });

  it('starts at starts_at (inclusive) and ends at ends_at (exclusive)', () => {
    expect(bannersForRead(banners, new Date('2026-12-20T00:00:00Z')).banners.map((x) => x.id)).toContain('soon');
    expect(bannersForRead(banners, new Date('2026-12-31T00:00:00Z')).banners.map((x) => x.id)).not.toContain('live');
  });

  it('returns every banner in preview, with the same next change', () => {
    const r = bannersForRead(banners, now, { preview: true });
    expect(r.banners).toHaveLength(5);
    expect(r.banners_next_change_at).toBe('2026-12-20T00:00:00.000Z');
  });

  it('has no next change when nothing is scheduled', () => {
    expect(bannersForRead([b({ id: 'a' })], now).banners_next_change_at).toBeNull();
    expect(bannersForRead([], now)).toEqual({ banners: [], banners_next_change_at: null });
  });
});
