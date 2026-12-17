/** Notification banners (spec 061) in the page chrome: placement, scope and the head script route. */
import { describe, expect, it } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { Banners } from '@/components/Layout';
import { SiteShell } from '@/components/PageRenderer';
import { chrome, type Chrome } from '@/lib/loomwork/page-model';
import type { SiteIndex } from '@/lib/loomwork/site-index';
import { BANNER_SCRIPT } from '@/lib/loomwork/banners';
import { GET } from '@/app/lw-banners.js/route';

const base: Chrome = { name: 'Harbor Table', logo: null, summary: null, homeHref: '/', nav: [], collections: [], languages: [], locale: 'en', path: '/' };
const banner = { id: 'mondays', key: 'mondays@1', tone: 'info' as const, title: 'Closed Mondays', message: 'We rest on **Mondays**.', link: null, dismissible: false, collapsible: true };

describe('SiteShell banners', () => {
  it('renders the stack under the demo bar and above the header', () => {
    const html = renderToStaticMarkup(<SiteShell chrome={{ ...base, demo: true, banners: [banner] }}>x</SiteShell>);
    const demo = html.indexOf('class="demo-bar"');
    const banners = html.indexOf('<div class="lw-banners" data-lw-banners="" tabindex="-1"><section class="lw-banner lw-banner--info" role="region" aria-label="Notice: Closed Mondays"');
    const header = html.indexOf('<header');
    expect(demo).toBeGreaterThan(-1);
    expect(banners).toBeGreaterThan(demo);
    expect(header).toBeGreaterThan(banners);
    expect(html).toContain('We rest on <strong>Mondays</strong>.');
  });

  it('renders nothing without banners', () => {
    expect(renderToStaticMarkup(<SiteShell chrome={base}>x</SiteShell>)).not.toContain('lw-banners');
  });
});

describe('chrome', () => {
  const index = {
    name: 'Harbor Table', logo: null, site: { banners: [
      { id: 'mondays', message: 'Closed Mondays', tone: 'info', scope: 'pages', paths: ['/reservations'], updated_at: 'u' },
      { id: 'ended', message: 'Gone', tone: 'info', scope: 'site', ends_at: '2020-01-01T00:00:00Z' },
    ] },
    defaultLocale: 'en', locales: ['en'], pages: [], collections: [], posts: [], postsBase: '/blog', navigation: null,
  } as unknown as SiteIndex;
  it('carries the banners active on the page, scoped by path', () => {
    expect(chrome(index, { kind: 'page', locale: 'en', path: '/reservations' }, null).banners?.map((b) => b.key)).toEqual(['mondays@u']);
    expect(chrome(index, { kind: 'page', locale: 'en', path: '/' }, null).banners).toBeUndefined();
  });
});

describe('/lw-banners.js', () => {
  it('serves the shared script as JavaScript', async () => {
    const res = GET();
    expect(res.headers.get('content-type')).toContain('text/javascript');
    expect(await res.text()).toBe(BANNER_SCRIPT);
  });
});

describe('Banners and hydration', () => {
  // /lw-banners.js runs in the head, before React hydrates, and rewrites the banners' inner HTML (dismissed ones
  // hidden, collapsed state, toggle labels). React must keep its hands off that HTML and not report a mismatch.
  it('the container tells React to expect its HTML changed before hydration', () => {
    const el = Banners({ banners: [{ id: 'a', key: 'a@1', tone: 'info', message: 'Hi', dismissible: true, collapsible: false, link: null, name: 'A' } as never] }) as React.ReactElement<Record<string, unknown>>;
    expect(el.type).toBe('div');
    expect(el.props.suppressHydrationWarning).toBe(true);
    expect(el.props.dangerouslySetInnerHTML).toBeTruthy();
  });
});

