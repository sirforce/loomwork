/**
 * Showcase section components (spec 059) rendered on the server from the Halcyon Hart sample: the video hero
 * (poster only by default and with reduced motion, the video when motion is allowed), the mixes and the
 * persistent player, the consent placeholders of Spotify and Mixcloud, theme nights, packages, the events calendar
 * (Event JSON-LD, .ics), case studies, testimonials, the press kit, the booking form, social and in-page links.
 */
import { createSSRApp, h } from 'vue';
import { renderToString } from 'vue/server-renderer';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import AudioPlayer from '../app/components/AudioPlayer.vue';
import ContentView from '../app/components/ContentView.vue';
import SectionList from '../app/components/SectionList.vue';
import VideoHero from '../app/components/sections/VideoHero.vue';
import { applyDemo } from '../shared/loomwork/demo';
import { player } from '../shared/loomwork/player';
import type { SectionContext } from '../shared/loomwork/showcase';
import type { SectionView, View } from '../shared/loomwork/types';
import { createLoader, type Loader } from '../shared/loomwork/loader';
import { API, TOKEN, fakeApi, loadPack } from './fixtures/samples';

const pack = loadPack('halcyon-hart');
let loader: Loader;
const pages: Record<string, Extract<View, { kind: 'page' }>> = {};
const ctx: SectionContext = { siteName: 'Halcyon Hart', siteUrl: 'https://dj.loomwork.link', now: '2027-01-02T00:00:00Z' };

beforeAll(async () => {
  vi.stubGlobal('fetch', fakeApi(pack).fetch);
  loader = createLoader({ apiUrl: API, readToken: TOKEN });
  for (const p of ['/', '/mixes', '/events', '/packages', '/press', '/booking', '/about', '/work', '/theme-nights']) {
    const { view } = await loader.load(p);
    if (view.kind !== 'page') throw new Error(`${p}: ${view.kind}`);
    pages[p] = view;
  }
});
afterAll(() => vi.unstubAllGlobals());

const section = (path: string, type: string): SectionView => {
  const s = pages[path]!.sections.find((x) => x.type === type);
  if (!s) throw new Error(`${path} has no ${type}`);
  return s;
};
async function render(component: any, opts: { props: Record<string, unknown> }) {
  const app = createSSRApp({ render: () => h(component, opts.props) });
  app.component('NuxtLink', { props: ['to'], setup: (p: any, { slots, attrs }: any) => () => h('a', { ...attrs, href: p.to }, slots.default?.()) });
  return { body: (await renderToString(app)).replace(/<!--[\s\S]*?-->/g, '') };
}
const html = async (sections: SectionView[], c: SectionContext = ctx) => (await render(SectionList, { props: { sections, ctx: c } })).body;
const text = (h: string) => h.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ');

describe('video hero', () => {
  it('renders the poster only on the server (and so with reduced motion, Save-Data or no JavaScript)', async () => {
    const { body } = await render(VideoHero, { props: { section: section('/', 'video_hero'), hero: pages['/']!.hero } });
    expect(body).toMatch(/<img class="video-hero-poster" src="[^"]+hero-poster\.jpg"/);
    expect(body).not.toContain('<video');
    expect(body).not.toContain('Pause background video');
    expect(body).toContain('<h1>Halcyon Hart</h1>');
    expect(body).toContain('Open-format event DJ · Lumen Bay');
    expect(body).toContain('href="/booking"');
    expect(body).toContain('class="visually-hidden">A looping animation');
  });

  it('renders the looping video with every attribute when motion is allowed', async () => {
    const { body } = await render(VideoHero, { props: { section: section('/', 'video_hero'), hero: pages['/']!.hero, motion: true } });
    const video = /<video[^>]*>/.exec(body)![0];
    for (const a of ['autoplay', 'muted', 'loop', 'playsinline', 'poster=', 'aria-hidden="true"']) expect(video).toContain(a);
    const sources = [...body.matchAll(/<source src="[^"]+\/(hero-loop-[^"]+)" type="([^"]+)"( media="([^"]+)")?/g)].map((m) => [m[1], m[2], m[4]]);
    expect(sources).toEqual([
      ['hero-loop-1080.webm', 'video/webm', '(min-width: 1024px)'],
      ['hero-loop-1080.mp4', 'video/mp4', '(min-width: 1024px)'],
      ['hero-loop-720.webm', 'video/webm', undefined],
      ['hero-loop-720.mp4', 'video/mp4', undefined],
    ]);
    expect(body).toContain('Pause background video');
  });

  it('replaces the plain hero on the page, with a single h1', async () => {
    const { body } = await render(ContentView, { props: { view: pages['/']!, chrome: { siteName: 'Halcyon Hart', t: {} } as any } });
    expect(body.match(/<h1>/g)).toHaveLength(1);
    expect(body).toContain('class="video-hero"');
    expect(body).toContain('id="mixes"');
  });
});

describe('mixes and the persistent player', () => {
  it('lists mixes with play buttons, waveforms and anchors', async () => {
    const h = await html([section('/mixes', 'mix_list')]);
    expect(h.match(/class="mix-play"/g)).toHaveLength(6);
    expect(h).toContain('aria-label="Play Glass Hour"');
    expect(h).toContain('aria-pressed="false"');
    expect(h).toContain('id="glass-hour"');
    expect(h).toMatch(/<svg class="waveform[^"]*"[^>]*aria-hidden="true"/);
    expect(text(h)).toContain('122 BPM');
  });

  it('the player bar shows the current track with keyboard-reachable controls', async () => {
    expect((await render(AudioPlayer, { props: { siteName: 'Halcyon Hart' } })).body).not.toContain('lw-player');
    const mixes = section('/mixes', 'mix_list').fields.mixes;
    player.dispatch({ type: 'load', queue: [{ id: 'a', title: mixes[0].title, src: mixes[0].audio.src, duration: 56, waveform: [0.5, 1] }, { id: 'b', title: 'B', src: '/b.m4a' }] });
    try {
      const { body } = await render(AudioPlayer, { props: { siteName: 'Halcyon Hart' } });
      expect(body).toContain('aria-label="Audio player"');
      expect(body).toContain('<strong>Glass Hour</strong>');
      for (const l of ['Previous track or restart', 'Pause', 'Next track', 'Close the player', 'Seek']) expect(body).toContain(`aria-label="${l}"`);
      expect(body).toMatch(/<input type="range"[^>]*max="56"/);
      expect(body).toContain('aria-live="polite"');
      // The list marks the playing mix
      expect(await html([section('/mixes', 'mix_list')])).toContain('aria-label="Pause Glass Hour"');
    } finally {
      player.dispatch({ type: 'close' });
    }
  });

  it('theme nights play their sample mix', async () => {
    const h = await html([section('/theme-nights', 'theme_nights')]);
    expect(text(h)).toContain('Play the sample mix: Harbour Lights');
    expect(h).toContain('id="yacht-rock"');
    expect(text(h)).toContain('Boat shoes optional');
  });
});

describe('Spotify and Mixcloud behind consent', () => {
  it('shows click-to-load placeholders naming the platform, never an iframe, before consent', async () => {
    const s: SectionView = {
      type: 'streaming_embeds',
      core: false,
      fields: {
        spotify_url: 'https://open.spotify.com/playlist/37i9dQZF1DXcBWIGoYBM5M',
        spotify_profile_url: 'https://open.spotify.com/user/spotify',
        mixcloud_url: 'https://www.mixcloud.com/halcyonhart/sunset-session/',
        mixcloud_profile_url: 'https://www.mixcloud.com/halcyonhart/',
      },
      views: [],
    };
    const h = await html([s]);
    expect(h).not.toContain('<iframe');
    expect(text(h)).toContain('Spotify player');
    expect(text(h)).toContain('Load Spotify player');
    expect(text(h)).toContain('Load Mixcloud player');
    expect(text(h)).toContain('which sets cookies');
    expect(h).toContain('Always load music players on this site');
  });

  it('demo sample content points streaming links at /demo instead of fake third-party IDs', async () => {
    const h = await html([section('/mixes', 'streaming_embeds')]);
    expect(h).toContain('href="/demo"');
    expect(h).not.toContain('open.spotify.com');
    expect(h).not.toContain('mixcloud.com');
    expect(text(h)).toContain('Why there is no streaming link');
  });

  it('falls back to a plain link for an URL it cannot embed', async () => {
    const s: SectionView = { type: 'streaming_embeds', core: false, fields: { spotify_url: 'https://evil.test/x', spotify_profile_url: 'https://open.spotify.com/user/x' }, views: [] };
    const h = await html([s]);
    expect(h).not.toContain('Load Spotify player');
    expect(h).toContain('Listen on Spotify');
  });
});

describe('packages, calendar, case studies, testimonials', () => {
  it('packages show "from" prices, inclusions and add-ons, with the demo notice', async () => {
    const s = applyDemo({ ...pages['/packages']!, sections: [section('/packages', 'pricing_packages')] }, 'Halcyon Hart');
    if (s.kind !== 'page') throw new Error();
    const h = await html(s.sections);
    expect(text(h)).toContain('From $3,192');
    expect(text(h)).toContain('Most booked');
    expect(text(h)).toContain('+$599');
    expect(text(h)).toContain('+$333 per hour');
    expect(h).toContain('id="whole-day"');
    expect(text(h)).toContain('Fictitious, for demonstration only');
  });

  it('the calendar groups events by month with Event JSON-LD, .ics downloads and taken dates', async () => {
    const h = await html([section('/events', 'event_calendar')]);
    const months = [...h.matchAll(/<h3 class="calendar-month">([^<]+)<\/h3>/g)].map((m) => m[1]);
    expect(months.slice(0, 2)).toEqual(['January 2027', 'February 2027']);
    expect(months).toContain('Dates already taken');
    expect(h).not.toContain('New Year'); // ended before "now"
    const ld = [...h.matchAll(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/g)].map((m) => JSON.parse(m[1]!));
    expect(ld.length).toBe(5);
    expect(ld[0]).toMatchObject({ '@type': 'Event', name: 'Winter Glasshouse Session', url: 'https://dj.loomwork.link/gigs/winter-glasshouse-session-2027' });
    expect(h).toMatch(/href="data:text\/calendar;charset=utf-8,BEGIN%3AVCALENDAR[^"]+" download="winter-glasshouse-session-2027\.ics"/);
    expect(text(h)).toContain('Saturday, January 23, 7:00 PM');
    expect(text(h)).toContain('Booked');
    expect(text(h)).toContain('On hold');
    expect(text(h)).toContain('Last tickets');
  });

  it('case studies open a lightbox (and link to the film without JavaScript)', async () => {
    const h = await html([section('/work', 'case_studies')]);
    expect(h).toMatch(/<a class="case-play" href="[^"]+work-wrenfield-barn-wedding\.mp4"[^>]*aria-label="Play the film: A barn wedding at Wrenfield"/);
    expect(text(h)).toContain('Wedding · Restored barn · Wrenfield Barn');
    expect(h).toContain('<dialog');
    expect(h).toContain('<details><summary>The story</summary>');
  });

  it('testimonials are quotes with attribution', async () => {
    const h = await html([section('/about', 'testimonials')]);
    expect(h.match(/<blockquote>/g)!.length).toBe(5);
    expect(text(h)).toContain('Ines Okafor Head of events, Northfield Athletic (fictional)');
  });
});

describe('press kit, booking form, social and in-page links', () => {
  it('the press kit offers the PDF and ZIP as downloads, photos and the rider', async () => {
    const h = await html([section('/press', 'epk_download')]);
    expect(h).toMatch(/<a class="button" href="[^"]+halcyon-hart-press-kit\.pdf" download="">Press kit \(PDF\)<\/a>/);
    expect(h).toMatch(/href="[^"]+halcyon-hart-press-photos\.zip" download=""/);
    expect(h.match(/<li><a [^>]*href="[^"]+press-[a-z]+\.jpg"[^>]*target="_blank"/g)).toHaveLength(4);
    expect(text(h)).toContain('Tech rider');
    expect(h).toContain('href="mailto:press@halcyonhart.example"');
  });

  it('the booking page embeds the CMS form when the page loaded it, and links to it otherwise', async () => {
    const s = section('/booking', 'form_embed');
    expect(await html([s])).toContain('href="/forms/booking"');
    const def = pack.forms.find((f: any) => f.key === 'booking');
    const form = { key: 'booking', name: def.name, definition: def.definition, settings: { turnstile: false, closed: false }, started_token: 't' } as any;
    const h = await html([s], { ...ctx, forms: { booking: form } });
    expect(text(h)).toContain('Replies within 24 hours');
    expect(h).toContain('Check your date');
    expect(h).toMatch(/<form[^>]*>/);
    expect(h).toContain('type="date"');
  });

  it('social links: the section without links shows the site\'s profiles (spec 062), and the in-page navigation', async () => {
    const { chrome } = await loader.load('/about');
    expect(chrome.social?.length).toBeGreaterThan(0);
    const h = await html([section('/about', 'social_links'), section('/', 'anchor_nav')], { ...ctx, social: chrome.social });
    expect(h).toContain('<nav class="lw-social lw-social--section" aria-label="Follow along">');
    for (const l of chrome.social!) expect(h).toContain(`href="${l.url}" rel="me noopener"`);
    expect(h).toMatch(/<nav class="anchor-nav" aria-label="On this page">/);
    expect(h).toContain('href="#mixes"');
    expect(h).toContain('href="/booking"');
  });
});

describe('the social_links section (spec 062)', () => {
  const own = (links: unknown[]): SectionView => ({ ...section('/about', 'social_links'), fields: { heading: 'Elsewhere', links } });

  it('its own links win over the site\'s, site paths allowed, unsafe URLs dropped', async () => {
    const h = await html(
      [own([{ platform: 'instagram', label: 'Instagram', url: 'https://instagram.example/halcyonhart' }, { label: 'Newsletter', url: '/forms/newsletter' }, { label: 'Bad', url: 'javascript:alert(1)' }])],
      { ...ctx, social: [{ network: 'x', url: 'https://x.example/site', label: 'X', handle: null }] }
    );
    expect(h).toContain('href="https://instagram.example/halcyonhart" rel="me noopener" data-lw-network="instagram"');
    expect(h).toContain('href="/forms/newsletter" data-lw-network="other"');
    expect(h).not.toContain('x.example/site');
    expect(h).not.toContain('javascript:');
  });

  it('no links anywhere: the heading only, no list', async () => {
    const h = await html([own([])], ctx);
    expect(h).toContain('<h2>Elsewhere</h2>');
    expect(h).not.toContain('lw-social');
  });
});

describe('a gig page', () => {
  const gig = async () => {
    const { view } = await loader.load('/gigs/winter-glasshouse-session-2027');
    if (view.kind !== 'item') throw new Error(view.kind);
    return view;
  };

  it('has "Get tickets", "Add to calendar" (.ics) and Event JSON-LD; never the field name "Tickets URL"', async () => {
    const view = await gig();
    expect(view.hero.actions).toEqual([{ href: 'https://tickets.halcyonhart.example/winter-glasshouse-session-2027', label: 'Get tickets' }]);
    expect(view.details.map((d) => d.key)).not.toContain('ticket_url');
    const { body } = await render(ContentView, { props: { view, chrome: { siteName: 'Halcyon Hart', t: {} } as any } });
    expect(body).not.toContain('Tickets URL');
    expect(body).toMatch(/href="data:text\/calendar;charset=utf-8,BEGIN%3AVCALENDAR[^"]+" download="winter-glasshouse-session-2027\.ics"/);
    expect(text(body)).toContain('Add to calendar');
    const ld = [...body.matchAll(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/g)].map((m) => JSON.parse(m[1]!));
    expect(ld).toEqual([expect.objectContaining({ '@type': 'Event', name: 'Winter Glasshouse Session', startDate: '2027-01-23T19:00:00-05:00' })]);
  });

  it('on a demo the ticket button leads to the demo page', async () => {
    const view = await gig();
    const demo = applyDemo(view, 'Halcyon Hart');
    if (demo.kind !== 'item') throw new Error(demo.kind);
    expect(demo.hero.actions[0]?.href).toMatch(/^\/demo\b/);
  });

});
