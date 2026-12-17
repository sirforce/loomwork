/**
 * Presentation settings are not content: columns, layout, frame and show_* switches never render as facts, eyebrows
 * and announcements show in the hero, captions sit under their image, and icons and logos are never cropped.
 */
import { createSSRApp, h } from 'vue';
import { renderToString } from 'vue/server-renderer';
import { afterAll, describe, expect, it, vi } from 'vitest';
import ContentView from '../app/components/ContentView.vue';
import { createLoader } from '../shared/loomwork/loader';
import { describeFields } from '../shared/loomwork/content';
import { API, TOKEN, fakeApi, loadPack } from './fixtures/samples';

async function render(component: any, props: Record<string, unknown>) {
  const app = createSSRApp({ render: () => h(component, props) });
  app.component('NuxtLink', { props: ['to'], setup: (p: any, { slots, attrs }: any) => () => h('a', { ...attrs, href: p.to }, slots.default?.()) });
  return renderToString(app);
}

async function page(set: string, path: string): Promise<string> {
  vi.stubGlobal('fetch', fakeApi(loadPack(set)).fetch);
  const { view, chrome } = await createLoader({ apiUrl: API, readToken: TOKEN }).load(path);
  return render(ContentView, { view, chrome });
}
const lookup = { locale: 'en', defaultLocale: 'en', locales: ['en'], media: () => undefined };

describe('section settings', () => {
  afterAll(() => vi.unstubAllGlobals());

  it('settings never become facts; a list under a setting key is content', () => {
    const defs = [
      { key: 'columns', type: 'short_text' },
      { key: 'layout', type: 'dropdown' },
      { key: 'show_map', type: 'boolean' },
      { key: 'name', type: 'short_text' },
    ] as any;
    expect(describeFields({ columns: '3', layout: 'grid', show_map: true, name: 'Kept' }, defs, lookup).map((v) => v.key)).toEqual(['name']);
    expect(describeFields({ columns: ['Free', 'Team'] }, [{ key: 'columns', type: 'short_text', multiple: true }] as any, lookup).map((v) => v.key)).toEqual(['columns']);
  });

  it('Relay: layout and frame set data attributes, captions sit under the screenshot, icons are not cropped', async () => {
    const body = await page('relay', '/');
    expect(body).not.toMatch(/<dt>(Layout|Frame|Caption)<\/dt>/);
    expect(body).toMatch(/class="section section-feature-list"[^>]* data-layout="grid"/);
    expect(body).toMatch(/<figure class="field field-image">[\s\S]*?<figcaption>Shifts, swaps, open shifts/);
    expect(body).toContain('card-image card-image--icon');
  });

  it('Harbor Table: the announcement is a banner, not a fact', async () => {
    const body = await page('harbor-table', '/');
    expect(body).not.toContain('<dt>Announcement</dt>');
    expect(body).toMatch(/<p class="announcement"[^>]*>Clambake tickets go on sale/);
  });

  it('Northlight: the eyebrow sits above the title, the logos are a grid with their caption', async () => {
    const body = await page('northlight-studio', '/');
    expect(body).not.toMatch(/<dt>(Hero eyebrow|Caption|Layout)<\/dt>/);
    expect(body).toMatch(/<p class="eyebrow">Independent design studio since 2015<\/p>(<!--[^>]*-->|\s)*<h1>/);
    expect(body).toMatch(/<div class="field gallery-grid logo-grid"/);
  });

  it('Wayfarer: columns set the grid, never a fact', async () => {
    const body = await page('wayfarer-journal', '/');
    expect(body).not.toContain('<dt>Columns</dt>');
    expect(body).toMatch(/section-destination-grid"[^>]* data-columns="3"/);
  });
});

describe('map sections', () => {
  it('the centre (latitude and longitude beside a zoom) is a setting, not facts; elsewhere coordinates are content', async () => {
    const { sectionSettings, mapCentreKeys } = await import('../shared/loomwork/content');
    expect(sectionSettings({ latitude: 20, longitude: 20.5, zoom: 2 })).toMatchObject({ latitude: '20', longitude: '20.5', zoom: '2' });
    expect(mapCentreKeys({ latitude: 68.2, longitude: 13.6 })).toEqual([]);
  });
});

describe('repeater rows', () => {
  it('a row title is the row heading, not a "Title" fact', async () => {
    const { describeFields } = await import('../shared/loomwork/content');
    const defs = [{ key: 'steps', name: 'Steps', type: 'repeater', fields: [{ key: 'title', name: 'Title', type: 'short_text' }, { key: 'text', name: 'Text', type: 'long_text' }] }];
    const [list] = describeFields({ steps: [{ title: 'Add your people', text: 'Upload a sheet.' }] }, defs as never, { locale: 'en', defaultLocale: 'en', locales: ['en'], media: [] } as never) as any[];
    expect(list.titles).toEqual(['Add your people']);
    expect(list.items[0].map((v: { key: string }) => v.key)).toEqual(['text']);
  });
});

describe('tidy facts', () => {
  it('no internal flags, one location, units in the value', async () => {
    const { describeFields } = await import('../shared/loomwork/content');
    const defs = [
      { key: 'featured', name: 'Featured', type: 'boolean' },
      { key: 'latitude', name: 'Latitude', type: 'number' },
      { key: 'longitude', name: 'Longitude', type: 'number' },
      { key: 'ideal_length_days', name: 'Ideal length days', type: 'number' },
    ];
    const views = describeFields({ featured: true, latitude: 46.54, longitude: 12.1, ideal_length_days: 8 }, defs as never, { locale: 'en', defaultLocale: 'en', locales: ['en'], media: [] } as never) as any[];
    expect(views.map((v) => v.key)).toEqual(['location', 'ideal_length_days']);
    expect(views[0]).toMatchObject({ type: 'link', label: 'Location', text: '46.54° N, 12.10° E' });
    expect(views[0].href).toMatch(/^https:\/\/www\.openstreetmap\.org\/\?mlat=46\.54&mlon=12\.1/);
    expect(views[1]).toMatchObject({ label: 'Ideal length', text: '8 days' });
  });
});
