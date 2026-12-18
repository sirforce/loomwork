/**
 * Showcase sections (spec 059), framework-neutral parts: the persistent player's state machine, embeds behind
 * consent, the events calendar (.ics and JSON-LD), waveforms and video sources, consent categories and the privacy
 * text, the DJ sample's booking form (validity, jump and branch paths), and the shared core staying identical.
 */
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { calculate, endingFor, pathFor, validateAnswers, validateDefinition, type FormDefinition } from '@loomwork-cms/forms';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { analyticsConfig, consentCategories, consentCookie, embedProviders, readConsent } from '../src/lib/loomwork/analytics';
import { INITIAL_PLAYER, createPlayer, formatTime, mediaSessionMetadata, playerReducer, type PlayerState, type Track } from '../src/lib/loomwork/player';
import {
  anchorHref,
  availabilityDates,
  calendarMonths,
  embedProvidersFor,
  eventIcs,
  eventJsonLd,
  foldIcsLine,
  formatPrice,
  heroMotionAllowed,
  icsDataUrl,
  jsonLdText,
  mediaKind,
  mixcloudEmbed,
  parseWaveform,
  sectionId,
  spotifyEmbed,
  toCalendarEvent,
  trackFromMix,
  videoSources,
} from '../src/lib/loomwork/showcase';
import { privacySections } from '../src/lib/loomwork/site';
import { createLoader, type Loader } from '../src/lib/server/loomwork/loader';
import { API, TOKEN, fakeApi, loadPack } from './fixtures/samples';

const repo = resolve(__dirname, '..', '..', '..');
const t = (id: string, duration = 60): Track => ({ id, title: id.toUpperCase(), src: `https://cdn.test/${id}.m4a`, duration });
const queue = [t('a'), t('b'), t('c')];
const run = (s: PlayerState, ...actions: Parameters<typeof playerReducer>[1][]) => actions.reduce(playerReducer, s);

describe('player state machine', () => {
  it('starts idle and ignores controls with nothing queued', () => {
    expect(INITIAL_PLAYER.status).toBe('idle');
    for (const a of [{ type: 'play' }, { type: 'pause' }, { type: 'toggle' }, { type: 'next' }, { type: 'seek', position: 5 }, { type: 'time', position: 3 }] as const)
      expect(playerReducer(INITIAL_PLAYER, a)).toBe(INITIAL_PLAYER);
    expect(playerReducer(INITIAL_PLAYER, { type: 'load', queue: [] })).toBe(INITIAL_PLAYER);
  });

  it('load → loading → playing on the media event; pause and toggle', () => {
    let s = run(INITIAL_PLAYER, { type: 'load', queue, index: 1 });
    expect(s).toMatchObject({ status: 'loading', index: 1, position: 0, duration: 60 });
    s = run(s, { type: 'media', event: 'playing' });
    expect(s.status).toBe('playing');
    s = run(s, { type: 'toggle' });
    expect(s.status).toBe('paused');
    s = run(s, { type: 'toggle' });
    expect(s.status).toBe('loading');
    s = run(s, { type: 'media', event: 'playing' }, { type: 'pause' });
    expect(s.status).toBe('paused');
  });

  it('ignores the pause a new source causes while loading; honours one while playing', () => {
    const loading = run(INITIAL_PLAYER, { type: 'load', queue });
    expect(run(loading, { type: 'media', event: 'pause' }).status).toBe('loading');
    expect(run(loading, { type: 'media', event: 'playing' }, { type: 'media', event: 'pause' }).status).toBe('paused');
  });

  it('clamps the index and drops tracks without a source', () => {
    const s = run(INITIAL_PLAYER, { type: 'load', queue: [...queue, { id: 'x', title: 'X', src: '' }], index: 99 });
    expect(s.queue).toHaveLength(3);
    expect(s.index).toBe(2);
  });

  it('next and prev: prev restarts after 3 s, otherwise goes back; next stops at the end', () => {
    let s = run(INITIAL_PLAYER, { type: 'load', queue }, { type: 'media', event: 'playing' }, { type: 'next' });
    expect(s).toMatchObject({ index: 1, status: 'loading' });
    s = run(s, { type: 'media', event: 'playing' }, { type: 'time', position: 10 }, { type: 'prev' });
    expect(s).toMatchObject({ index: 1, position: 0 });
    expect(s.seekRequest).toBe(1);
    s = run(s, { type: 'prev' });
    expect(s.index).toBe(0);
    expect(run(s, { type: 'prev' })).toMatchObject({ index: 0, position: 0 });
    const last = run(INITIAL_PLAYER, { type: 'load', queue, index: 2 });
    expect(run(last, { type: 'next' })).toBe(last);
  });

  it('ended plays the next track, and ends after the last; play after the end starts over', () => {
    let s = run(INITIAL_PLAYER, { type: 'load', queue, index: 1 }, { type: 'media', event: 'playing' }, { type: 'media', event: 'ended' });
    expect(s).toMatchObject({ index: 2, status: 'loading' });
    s = run(s, { type: 'media', event: 'playing' }, { type: 'time', position: 59, duration: 61 }, { type: 'media', event: 'ended' });
    expect(s).toMatchObject({ index: 2, status: 'ended', position: 61, duration: 61 });
    s = run(s, { type: 'play' });
    expect(s).toMatchObject({ status: 'loading', position: 0 });
  });

  it('seek clamps to the duration and asks the element to jump', () => {
    const s = run(INITIAL_PLAYER, { type: 'load', queue }, { type: 'seek', position: 999 });
    expect(s.position).toBe(60);
    expect(run(s, { type: 'seek', position: -4 }).position).toBe(0);
    expect(run(s, { type: 'seek', position: Number.NaN })).toBe(s);
  });

  it('time keeps known durations, errors carry a message, close resets', () => {
    let s = run(INITIAL_PLAYER, { type: 'load', queue }, { type: 'time', position: 2, duration: Number.NaN });
    expect(s).toMatchObject({ position: 2, duration: 60 });
    s = run(s, { type: 'media', event: 'error' });
    expect(s.status).toBe('error');
    expect(s.error).toMatch(/could not be played/);
    expect(run(s, { type: 'play' }).status).toBe('loading');
    expect(run(s, { type: 'close' })).toMatchObject({ status: 'idle', queue: [] });
  });

  it('a store follows the Svelte store contract', () => {
    const store = createPlayer();
    const seen: string[] = [];
    const stop = store.subscribe((s) => seen.push(s.status));
    store.dispatch({ type: 'load', queue });
    store.dispatch({ type: 'pause' });
    store.dispatch({ type: 'pause' }); // no change, no notification
    stop();
    store.dispatch({ type: 'play' });
    expect(seen).toEqual(['idle', 'loading', 'paused']);
    expect(store.getState().status).toBe('loading');
  });

  it('formats times and Media Session metadata', () => {
    expect(formatTime(65.4)).toBe('1:05');
    expect(formatTime(Number.NaN)).toBe('0:00');
    expect(mediaSessionMetadata({ ...t('a'), cover: '/c.jpg' }, 'Halcyon Hart')).toEqual({ title: 'A', artist: 'Halcyon Hart', album: 'Halcyon Hart', artwork: [{ src: '/c.jpg', sizes: '512x512', type: 'image/jpeg' }] });
  });
});

describe('showcase helpers', () => {
  it('knows media kinds and builds video sources, 1080p for large screens', () => {
    expect([mediaKind('x.webm'), mediaKind('x.m4a?v=1'), mediaKind('x.pdf'), mediaKind('x.zip'), mediaKind('x.jpg')]).toEqual(['video', 'audio', 'document', 'archive', 'image']);
    const s = videoSources({ video_webm: { src: '/h.webm' }, video_mp4: '/h.mp4', video_webm_720: '/s.webm', video_mp4_720: '/s.mp4', poster: { src: '/p.jpg' } });
    expect(s).toEqual([
      { src: '/h.webm', type: 'video/webm', media: '(min-width: 1024px)' },
      { src: '/h.mp4', type: 'video/mp4', media: '(min-width: 1024px)' },
      { src: '/s.webm', type: 'video/webm' },
      { src: '/s.mp4', type: 'video/mp4' },
    ]);
    expect(videoSources({ video_mp4: '/only.mp4' })).toEqual([{ src: '/only.mp4', type: 'video/mp4' }]);
    expect(heroMotionAllowed({})).toBe(true);
    expect(heroMotionAllowed({ reducedMotion: true })).toBe(false);
    expect(heroMotionAllowed({ saveData: true })).toBe(false);
  });

  it('parses waveforms and turns mixes into tracks', () => {
    expect(parseWaveform('0,50,100,25', 2)).toEqual([0.5, 1]);
    expect(parseWaveform('nope')).toEqual([]);
    expect(parseWaveform([0, 0], 2)).toEqual([0.04, 0.04]);
    const track = trackFromMix({ title: 'Glass Hour', slug: 'glass-hour', audio: { src: '/m.m4a' }, cover_image: { src: '/c.jpg' }, duration_seconds: 56, waveform: '1,2,3', __card: { href: '/mixes#glass-hour' } }, 'Halcyon Hart');
    expect(track).toMatchObject({ id: 'glass-hour', title: 'Glass Hour', artist: 'Halcyon Hart', src: '/m.m4a', type: 'audio/mp4', cover: '/c.jpg', duration: 56, href: '/mixes#glass-hour' });
    expect(trackFromMix({ title: 'No audio' })).toBeNull();
  });

  it('accepts Spotify and Mixcloud URLs only in their own formats', () => {
    expect(spotifyEmbed('https://open.spotify.com/playlist/0000000000000000000000')?.src).toBe('https://open.spotify.com/embed/playlist/0000000000000000000000?utm_source=loomwork');
    expect(spotifyEmbed('spotify:track:4uLU6hMCjMI75M1A2tKUQC')).toMatchObject({ height: 152 });
    expect(spotifyEmbed('https://open.spotify.com/intl-de/album/1A2b3C4d5E6f7G8h9I0jKl?si=x')?.src).toContain('/embed/album/1A2b3C4d5E6f7G8h9I0jKl');
    for (const bad of ['https://evil.test/playlist/0000000000000000000000', 'javascript:alert(1)', 'https://open.spotify.com/playlist/"><script>', '']) expect(spotifyEmbed(bad)).toBeNull();
    expect(mixcloudEmbed('https://www.mixcloud.com/halcyon-hart-example/sunset-session-example/')?.src).toBe(
      'https://player-widget.mixcloud.com/widget/iframe/?hide_cover=1&feed=%2Fhalcyon-hart-example%2Fsunset-session-example%2F'
    );
    expect(mixcloudEmbed('https://www.mixcloud.com/user/')).toBeNull();
    expect(embedProvidersFor([{ schema: { components: { streaming_embeds: {}, rich_text: {} } } }, { schema: {} }])).toEqual(['Spotify', 'Mixcloud']);
    expect(embedProvidersFor([{ schema: { components: { rich_text: {} } } }])).toEqual([]);
  });

  it('links anchors and formats prices', () => {
    expect([anchorHref('mixes'), anchorHref('/booking'), anchorHref('#x'), anchorHref('bad value'), anchorHref('')]).toEqual(['#mixes', '/booking', '#x', null, null]);
    expect([sectionId('mixes'), sectionId('no spaces please'), sectionId(3)]).toEqual(['mixes', undefined, undefined]);
    expect(formatPrice(2400, 'USD')).toBe('$2,400');
    expect(formatPrice(12.5, 'EUR')).toBe('€12.50');
    expect(formatPrice('x')).toBe('');
  });
});

describe('events calendar', () => {
  const raw = {
    slug: 'mirrorball-saturday-2027',
    name: 'Mirrorball Saturday, with strings; and more',
    summary: 'A full night of disco.\nUnder three mirror balls.',
    start_date: '2027-03-06T21:00:00-05:00',
    end_date: '2027-03-07T02:00:00-05:00',
    location_name: 'The Lantern Works',
    location_address: '17 Foundry Row, Lumen Bay',
    ticket_url: 'https://tickets.example/m',
    price: 20,
    currency: 'USD',
    availability: 'InStock',
    __card: { href: '/gigs/mirrorball-saturday-2027' },
  };
  const e = toCalendarEvent(raw)!;

  it('writes an RFC 5545 event in UTC with escaped text and CRLF lines', () => {
    const ics = eventIcs(e, { siteName: 'Halcyon Hart', siteUrl: 'https://dj.loomwork.link', stamp: new Date('2026-12-17T00:00:00Z') });
    expect(ics.startsWith('BEGIN:VCALENDAR\r\nVERSION:2.0\r\n')).toBe(true);
    expect(ics.endsWith('END:VEVENT\r\nEND:VCALENDAR\r\n')).toBe(true);
    expect(ics).toContain('UID:mirrorball-saturday-2027@dj.loomwork.link');
    expect(ics).toContain('DTSTAMP:20261217T000000Z');
    expect(ics).toContain('DTSTART:20270307T020000Z');
    expect(ics).toContain('DTEND:20270307T070000Z');
    expect(ics).toContain('SUMMARY:Mirrorball Saturday\\, with strings\\; and more');
    expect(ics).toContain('DESCRIPTION:A full night of disco.\\nUnder three mirror balls.');
    expect(ics).toContain('URL:https://dj.loomwork.link/gigs/mirrorball-saturday-2027');
    for (const line of ics.split('\r\n')) expect(new TextEncoder().encode(line).length).toBeLessThanOrEqual(75);
    expect(icsDataUrl(ics).startsWith('data:text/calendar;charset=utf-8,BEGIN%3AVCALENDAR')).toBe(true);
  });

  it('folds long lines at 75 octets without splitting characters', () => {
    const folded = foldIcsLine(`DESCRIPTION:${'é'.repeat(60)}`);
    for (const part of folded.split('\r\n')) expect(new TextEncoder().encode(part).length).toBeLessThanOrEqual(75);
    expect(folded.split('\r\n ').join('')).toBe(`DESCRIPTION:${'é'.repeat(60)}`);
    const noEnd = eventIcs({ ...e, end: undefined }, { siteName: 'X' });
    expect(noEnd).toContain('DTEND:20270307T050000Z'); // three hours by default
  });

  it('gives schema.org Event JSON-LD with an offer, and escapes it for a script tag', () => {
    const ld = eventJsonLd(e, 'https://dj.loomwork.link');
    expect(ld).toMatchObject({
      '@type': 'Event',
      startDate: '2027-03-06T21:00:00-05:00',
      eventStatus: 'https://schema.org/EventScheduled',
      location: { '@type': 'Place', name: 'The Lantern Works', address: '17 Foundry Row, Lumen Bay' },
      url: 'https://dj.loomwork.link/gigs/mirrorball-saturday-2027',
      offers: { price: 20, priceCurrency: 'USD', availability: 'https://schema.org/InStock', url: 'https://tickets.example/m' },
    });
    expect(jsonLdText({ name: '</script><b>' })).toBe('{"name":"\\u003c/script>\\u003cb>"}');
  });

  it('gives the event image as an ImageObject when it carries credits (spec 063), else as an absolute URL', () => {
    const plain = eventJsonLd({ ...e, image: { src: '/media/gig.jpg', alt: 'The crowd', width: 1600, height: 900 } }, 'https://dj.loomwork.link');
    expect(plain.image).toBe('https://dj.loomwork.link/media/gig.jpg');
    const credited = eventJsonLd(
      { ...e, image: { src: '/media/gig.jpg', alt: 'The crowd', width: 1600, height: 900, credit: 'Photo: Sam Lee', creator: 'Sam Lee', license_url: 'https://example.com/license' } },
      'https://dj.loomwork.link'
    );
    expect(credited.image).toEqual({
      '@type': 'ImageObject',
      contentUrl: 'https://dj.loomwork.link/media/gig.jpg',
      url: 'https://dj.loomwork.link/media/gig.jpg',
      width: 1600,
      height: 900,
      caption: 'The crowd',
      creditText: 'Photo: Sam Lee',
      creator: { '@type': 'Person', name: 'Sam Lee' },
      license: 'https://example.com/license',
    });
    expect(toCalendarEvent({ ...raw, image: { src: '/m.jpg', alt: '', credit: 'Loomwork', creator: 'Loomwork' } })!.image).toMatchObject({ credit: 'Loomwork', creator: 'Loomwork' });
  });

  it('groups upcoming events by month and lists the dates still ahead', () => {
    const now = new Date('2027-01-02T00:00:00Z');
    const past = toCalendarEvent({ ...raw, slug: 'old', start_date: '2026-12-31T21:00:00-05:00', end_date: '2026-12-31T23:00:00-05:00' })!;
    const later = toCalendarEvent({ ...raw, slug: 'later', start_date: '2027-03-20T21:00:00-05:00' })!;
    const months = calendarMonths([later, past, e], now);
    expect(months.map((m) => [m.label, m.events.map((x) => x.slug)])).toEqual([['March 2027', ['mirrorball-saturday-2027', 'later']]]);
    // An event late on New Year's Eve in its own time zone is a December event
    expect(calendarMonths([past], new Date('2026-12-01T00:00:00Z')).map((m) => m.label)).toEqual(['December 2026']);
    expect(availabilityDates([{ date: '2026-12-01', status: 'booked' }, { date: '2027-02-01', status: 'hold' }, { date: '2027-01-16', status: 'booked', label: 'Wedding' }, { date: '2027-03-01', status: 'nope' }], now)).toEqual([
      { date: '2027-01-16', status: 'booked', label: 'Wedding' },
      { date: '2027-02-01', status: 'hold' },
    ]);
  });
});

describe('consent categories and privacy', () => {
  it('keeps analytics and music players in separate cookies', () => {
    expect(readConsent('lw_consent=granted; lw_consent_embeds=denied')).toBe('granted');
    expect(readConsent('lw_consent=granted; lw_consent_embeds=denied', 'embeds')).toBe('denied');
    expect(readConsent('lw_consent=granted', 'embeds')).toBe('unset');
    expect(consentCookie('granted', true, 'embeds')).toMatch(/^lw_consent_embeds=granted; Path=\/; Max-Age=15552000; SameSite=Lax; Secure$/);
    expect(consentCookie('denied', false)).toMatch(/^lw_consent=denied;/);
  });

  it('offers the categories the site needs', () => {
    expect(consentCategories(analyticsConfig({}), [])).toEqual([]);
    expect(consentCategories(analyticsConfig({ POSTHOG_KEY: 'phc_abcdefgh123' }), ['Spotify', 'Mixcloud']).map((c) => c.id)).toEqual(['embeds']);
    expect(consentCategories(analyticsConfig({ GA4_MEASUREMENT_ID: 'G-ABC1234' }), ['Spotify'])).toEqual([
      { id: 'analytics', label: 'Analytics', providers: ['Google Analytics'] },
      { id: 'embeds', label: 'Music players', providers: ['Spotify'] },
    ]);
    expect(embedProviders(['Spotify', 'Unknown']).map((p) => p.name)).toEqual(['Spotify']);
  });

  it('mentions Spotify and Mixcloud on the privacy page only when the site has their players', () => {
    const text = (embeds?: string[]) => JSON.stringify(privacySections({ siteName: 'X', demo: false, analytics: {}, turnstile: false, embeds }));
    expect(text()).not.toMatch(/Spotify|Mixcloud/);
    expect(text()).toContain('No cookies: this site sets no cookies');
    const withPlayers = text(['Spotify', 'Mixcloud']);
    expect(withPlayers).toContain('Spotify: Spotify players (music embeds) load only when you choose to play one');
    expect(withPlayers).toContain('Mixcloud: ');
    expect(withPlayers).toContain('Spotify and Mixcloud set cookies only when you load one of their players');
    const both = JSON.stringify(privacySections({ siteName: 'X', demo: false, analytics: analyticsConfig({ GA4_MEASUREMENT_ID: 'G-ABC1234' }), turnstile: false, embeds: ['Spotify'] }));
    expect(both).toContain('the Spotify players you choose to load');
  });
});

describe('Halcyon Hart sample: the booking form', () => {
  const form = JSON.parse(readFileSync(join(repo, 'samples/halcyon-hart/content/forms/booking.json'), 'utf8')) as { definition: FormDefinition; settings: any };
  const def = form.definition;
  const booked = JSON.parse(readFileSync(join(repo, 'samples/halcyon-hart/content/items/availability.json'), 'utf8'))
    .filter((a: any) => a.fields.status !== 'hold')
    .map((a: any) => a.fields.date);
  const wedding = { event_date: '2027-08-14', event_type: 'wedding', guests: '140', venue: 'Wrenfield Barn', package: '3192', addon_lighting: 'yes', addon_sax: 'yes', addon_ceremony: 'yes', extra_hours: '1', name: 'Mara', email: 'mara@example.com' };

  it('is a valid definition, with every sample form', () => {
    for (const f of readdirSync(join(repo, 'samples/halcyon-hart/content/forms'))) {
      const d = JSON.parse(readFileSync(join(repo, 'samples/halcyon-hart/content/forms', f), 'utf8')).definition;
      expect(validateDefinition(d).errors, f).toEqual([]);
    }
  });

  it('jumps to "already booked" for a date the CMS lists as taken, and asks nothing else', () => {
    for (const date of booked) {
      const answers = { event_date: date, event_type: 'wedding' };
      expect(pathFor(def, answers)).toEqual({ steps: ['check'], ending: 'already_booked' });
      expect(endingFor(def, answers).id).toBe('already_booked');
      expect(validateAnswers(def, answers).ok).toBe(true);
    }
  });

  it('a free date goes through every step, with an estimate from the package and add-ons', () => {
    expect(pathFor(def, wedding)).toEqual({ steps: ['check', 'event', 'package', 'contact'] });
    const r = validateAnswers(def, wedding);
    expect(r.errors).toEqual({});
    expect(r.answers.estimate).toBe(3192 + 599 + 865 + 399 + 333);
    expect(endingFor(def, wedding).id).toBe('wedding');
    // Ceremony sound is only offered for weddings
    const corporate = { ...wedding, event_type: 'corporate', package: '2527' };
    expect(validateAnswers(def, corporate).answers.estimate).toBe(2527 + 599 + 865 + 333);
    expect(endingFor(def, corporate).id).toBe('thanks');
    expect(calculate(def.fields.find((f) => f.key === 'estimate')!.formula!, { package: '1596' }, 0)).toBe(1596);
  });

  it('routes weddings to a review, corporate to an assignment, taken dates to a tag', () => {
    const steps = form.settings.pipeline.steps as Array<{ id: string; type: string; config: any }>;
    const route = steps[0]!;
    expect(route.type).toBe('branch');
    const pick = (answers: Record<string, unknown>) => route.config.paths.find((p: any) => {
      const c = p.when;
      return c.op === 'in' ? c.value.includes(answers[c.field]) : answers[c.field] === c.value;
    })?.goto ?? route.config.otherwise;
    expect(pick(wedding)).toBe('review');
    expect(pick({ ...wedding, event_type: 'corporate' })).toBe('assign-corporate');
    expect(pick({ ...wedding, event_type: 'private_party' })).toBe('notify');
    expect(pick({ ...wedding, event_date: booked[0] })).toBe('date-taken');
    expect(steps.find((s) => s.id === 'review')).toMatchObject({ type: 'review', config: { on_approve: 'hold-date', on_reject: 'decline' } });
    expect(steps.find((s) => s.id === 'assign-corporate')).toMatchObject({ type: 'assign', config: { to: 'corporate@halcyonhart.example' } });
  });
});

describe('the Halcyon Hart sample through the loader', () => {
  const pack = loadPack('halcyon-hart');
  let loader: Loader;
  beforeAll(() => {
    vi.stubGlobal('fetch', fakeApi(pack).fetch);
    loader = createLoader({ apiUrl: API, readToken: TOKEN });
  });
  afterAll(() => vi.unstubAllGlobals());

  it('gives showcase sections their resolved fields, two levels deep', async () => {
    const { view, chrome } = await loader.load('/');
    if (view.kind !== 'page') throw new Error(view.kind);
    expect(chrome.embeds).toEqual(['Spotify', 'Mixcloud']);
    const hero = view.sections.find((s) => s.type === 'video_hero')!;
    expect(hero.core).toBe(false);
    expect(hero.fields.poster.src).toMatch(/hero-poster\.jpg$/);
    const themes = view.sections.find((s) => s.type === 'theme_nights')!;
    // A theme night's sample mix is resolved, with its audio
    expect(themes.fields.nights[0].mix.audio.src).toMatch(/\.m4a$/);
    const mixes = view.sections.find((s) => s.type === 'mix_list')!;
    expect(mixes.fields.mixes[0].__card.href).toBe('/mixes#glass-hour');
    expect(mixes.views.length).toBeGreaterThan(0);
  });
});

describe('shared core', () => {
  const here = resolve(__dirname, '..', 'src', 'lib', 'loomwork');
  const other = resolve(__dirname, '..', '..', 'nuxt', 'shared', 'loomwork');
  it.skipIf(!existsSync(other))('matches the Nuxt starter (its loader.ts lives in src/lib/server here)', () => {
    const files = readdirSync(here).sort();
    expect(readdirSync(other).filter((f) => f !== 'loader.ts').sort()).toEqual(files);
    for (const f of files) expect(readFileSync(join(here, f), 'utf8'), f).toBe(readFileSync(join(other, f), 'utf8'));
  });
});
