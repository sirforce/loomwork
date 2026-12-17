import { describe, it, expect, vi, afterEach, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor, within } from '@testing-library/react';
import { BannerSettings } from '@/components/banners/banner-settings';
import { bannerAccess, BANNER_ROLE_READ_ONLY, BANNER_VISITOR_READ_ONLY } from '@/lib/banners/access';
import { contrastRatio } from '@/lib/theme/contrast';
import { mockFetch, bodyOf } from '../forms/helpers';

const SITE = '/api/cms/admin/seo/site/';
const LOCALES = '/api/cms/admin/locales/';
const SITEMAP = '/api/cms/seo/sitemap.xml';
const PAGES_XML = '/api/cms/seo/sitemaps/pages.xml';

const NOW = new Date('2026-12-17T12:00:00Z');

const stored = {
  name: 'Harbor Table',
  base_url: 'https://harbor.example',
  navigation: { main: [{ label: 'Menu', path: '/menu' }] },
  theme: { mode: 'light', colors: { primary: '#0F6E6E' } },
  banners: [
    {
      id: 'closed-mondays',
      title: 'Closed Mondays',
      message: 'We are **closed** on Mondays. [Book](/reservations) another day.',
      tone: 'info',
      scope: 'pages',
      paths: ['/reservations'],
      exclude_paths: [],
      dismissible: false,
      collapsible: true,
      starts_at: null,
      ends_at: null,
      timezone: 'America/New_York',
      locales: null,
      updated_at: '2026-12-01T10:00:00.000Z',
    },
    {
      id: 'maintenance',
      title: null,
      message: 'Scheduled maintenance Sunday 02:00–04:00 UTC',
      tone: 'warning',
      scope: 'site',
      paths: [],
      exclude_paths: [],
      dismissible: false,
      collapsible: false,
      starts_at: '2026-12-20T02:00:00.000Z',
      ends_at: '2026-12-20T04:00:00.000Z',
      timezone: 'UTC',
      locales: null,
      updated_at: '2026-12-02T10:00:00.000Z',
    },
    {
      id: 'sale',
      title: 'Autumn sale',
      message: 'Over now',
      tone: 'success',
      scope: 'site',
      paths: [],
      exclude_paths: [],
      dismissible: true,
      collapsible: false,
      starts_at: '2026-10-01T00:00:00.000Z',
      ends_at: '2026-11-01T00:00:00.000Z',
      timezone: null,
      locales: null,
      updated_at: '2026-10-02T10:00:00.000Z',
    },
  ],
};

const sitemapIndex = `<?xml version="1.0"?><sitemapindex><sitemap><loc>https://harbor.example/sitemaps/pages.xml</loc></sitemap></sitemapindex>`;
const pagesXml = `<?xml version="1.0"?><urlset><url><loc>https://harbor.example/</loc></url><url><loc>https://harbor.example/reservations</loc></url><url><loc>https://harbor.example/blog/first</loc></url></urlset>`;
const xml = (body: string) => () => new Response(body, { status: 200, headers: { 'Content-Type': 'application/xml' } });

function routes(extra: Record<string, unknown> = {}, site: unknown = stored) {
  return {
    [`GET ${SITE}`]: { data: site },
    [`GET ${LOCALES}`]: { data: { locales: ['en', 'fr'], default_locale: 'en' } },
    [`GET ${SITEMAP}`]: xml(sitemapIndex),
    [`GET ${PAGES_XML}`]: xml(pagesXml),
    ...extra,
  };
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(NOW);
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

async function renderLoaded(props: Partial<React.ComponentProps<typeof BannerSettings>> = {}) {
  render(<BannerSettings canEdit {...props} />);
  await screen.findByRole('heading', { name: 'Banners', level: 1 });
  await waitFor(() => expect(screen.queryByText(/loading/i)).toBeNull());
}

const list = () => screen.getByRole('list', { name: 'Banners in display order' });
const rows = () => within(list()).getAllByRole('listitem');
const rowFor = (name: string) => rows().find((r) => within(r).queryByText(name, { exact: false }))!;
const save = () => screen.getByRole('button', { name: /^save banners/i });
const putCall = (f: ReturnType<typeof mockFetch>) => f.mock.calls.find((c) => (c[1] as RequestInit | undefined)?.method === 'PUT');

describe('bannerAccess', () => {
  it('lets editors and above edit', () => {
    for (const role of ['EDITOR', 'ADMIN', 'OWNER', 'SUPER_ADMIN']) expect(bannerAccess({ role }).canEdit).toBe(true);
    expect(bannerAccess({ role: 'VIEWER', isSuperAdmin: true }).canEdit).toBe(true);
  });

  it('shows viewers and the demo visitor everything read-only', () => {
    expect(bannerAccess({ role: 'VIEWER' })).toEqual({ canEdit: false, reason: BANNER_ROLE_READ_ONLY });
    expect(bannerAccess({ role: null })).toEqual({ canEdit: false, reason: BANNER_ROLE_READ_ONLY });
    expect(bannerAccess({ role: 'OWNER', isDemoVisitor: true })).toEqual({ canEdit: false, reason: BANNER_VISITOR_READ_ONLY });
  });
});

describe('Settings → Banners', () => {
  it('lists the banners in order with status chips', async () => {
    mockFetch(routes());
    await renderLoaded();
    const r = rows();
    expect(r).toHaveLength(3);
    expect(within(r[0]).getByText('Closed Mondays')).toBeTruthy();
    expect(within(r[0]).getByText('No dates')).toBeTruthy();
    expect(within(r[1]).getByText('Scheduled')).toBeTruthy();
    expect(within(r[2]).getByText('Ended')).toBeTruthy();
    // The first banner is open in the editor
    expect((screen.getByLabelText('Id') as HTMLInputElement).value).toBe('closed-mondays');
  });

  it('reorders with Move up / Move down and saves the new order with updated_at kept', async () => {
    let current: Record<string, unknown> = { ...stored };
    const f = mockFetch(
      routes({
        [`GET ${SITE}`]: () => ({ data: current }),
        [`PUT ${SITE}`]: (_u: URL, init: RequestInit) => {
          current = JSON.parse(String(init.body));
          return { data: current };
        },
      })
    );
    await renderLoaded();
    fireEvent.click(within(rowFor('Autumn sale')).getByRole('button', { name: 'Move up: Autumn sale' }));
    expect(rows().map((r) => r.getAttribute('data-banner-id'))).toEqual(['closed-mondays', 'sale', 'maintenance']);
    expect((within(rows()[0]).getByRole('button', { name: /Move up/ }) as HTMLButtonElement).disabled).toBe(true);
    expect(screen.getByText(/unsaved changes/i)).toBeTruthy();

    // Someone changed the site name meanwhile: the save keeps it
    current = { ...current, name: 'Harbor Table & Bar' };
    fireEvent.click(save());
    expect(await screen.findByText(/banners saved/i)).toBeTruthy();
    const body = bodyOf(putCall(f)!);
    expect(body.name).toBe('Harbor Table & Bar');
    expect(body.theme).toEqual(stored.theme);
    expect(body.navigation).toEqual(stored.navigation);
    expect(body.banners.map((b: { id: string }) => b.id)).toEqual(['closed-mondays', 'sale', 'maintenance']);
    expect(body.banners[0].updated_at).toBe('2026-12-01T10:00:00.000Z');
    expect(screen.queryByText(/unsaved changes/i)).toBeNull();
  });

  it('reorders by drag and drop', async () => {
    mockFetch(routes());
    await renderLoaded();
    const [first, , third] = rows();
    fireEvent.dragStart(first, { dataTransfer: { setData: () => undefined, effectAllowed: 'move' } });
    fireEvent.dragOver(third, { dataTransfer: {} });
    fireEvent.drop(third, { dataTransfer: {} });
    expect(rows().map((r) => r.getAttribute('data-banner-id'))).toEqual(['maintenance', 'sale', 'closed-mondays']);
  });

  it('adds a banner whose id follows the title, duplicates and deletes with confirmation', async () => {
    mockFetch(routes());
    await renderLoaded();
    fireEvent.click(screen.getByRole('button', { name: 'Add banner' }));
    expect(rows()).toHaveLength(4);
    fireEvent.change(screen.getByLabelText('Title'), { target: { value: 'Free shipping weekend' } });
    expect((screen.getByLabelText('Id') as HTMLInputElement).value).toBe('free-shipping-weekend');
    // A saved banner's id is fixed (visitors' dismissals are keyed by it)
    fireEvent.click(within(rowFor('Closed Mondays')).getByRole('button', { name: /^Edit/ }));
    expect((screen.getByLabelText('Id') as HTMLInputElement).readOnly).toBe(true);

    fireEvent.click(within(rowFor('Closed Mondays')).getByRole('button', { name: 'Duplicate: Closed Mondays' }));
    expect(rows()).toHaveLength(5);
    expect((screen.getByLabelText('Id') as HTMLInputElement).value).toBe('closed-mondays-copy');

    const confirm = vi.spyOn(window, 'confirm').mockReturnValueOnce(false).mockReturnValueOnce(true);
    fireEvent.click(within(rowFor('Over now')).getByRole('button', { name: 'Delete: Autumn sale' }));
    expect(rows()).toHaveLength(5);
    fireEvent.click(within(rowFor('Over now')).getByRole('button', { name: 'Delete: Autumn sale' }));
    expect(rows()).toHaveLength(4);
    expect(confirm).toHaveBeenCalledTimes(2);
  });

  it('validates like the API and does not send an invalid list', async () => {
    const f = mockFetch(routes());
    await renderLoaded();
    fireEvent.change(screen.getByLabelText(/^Message/), { target: { value: 'x'.repeat(301) } });
    expect(screen.getByText('301 / 300')).toBeTruthy();
    fireEvent.change(screen.getByLabelText('Link URL'), { target: { value: 'javascript:alert(1)' } });
    fireEvent.click(save());
    expect(await screen.findByText('At most 300 characters (301 now)')).toBeTruthy();
    expect(screen.getByText('Add the link text')).toBeTruthy();
    expect(screen.getByLabelText(/^Message/).getAttribute('aria-invalid')).toBe('true');
    expect(putCall(f)).toBeUndefined();
  });

  it('shows the end-before-start error and the UTC time for the chosen zone', async () => {
    mockFetch(routes());
    await renderLoaded();
    expect((screen.getByLabelText('Time zone') as HTMLSelectElement).value).toBe('America/New_York');
    fireEvent.change(screen.getByLabelText('Starts'), { target: { value: '2026-12-24T09:00' } });
    expect(screen.getByText('Stored as 2026-12-24 14:00 UTC')).toBeTruthy();
    fireEvent.change(screen.getByLabelText('Ends'), { target: { value: '2026-12-24T08:00' } });
    fireEvent.click(save());
    expect(await screen.findByText('The end must be after the start')).toBeTruthy();
  });

  it('suggests the site pages and warns when a page path matches none', async () => {
    mockFetch(routes());
    await renderLoaded();
    await waitFor(() => expect(document.querySelectorAll('#banner-path-suggestions option').length).toBeGreaterThan(0));
    const options = [...document.querySelectorAll('#banner-path-suggestions option')].map((o) => o.getAttribute('value'));
    expect(options).toEqual(expect.arrayContaining(['/', '/reservations', '/blog/first', '/menu']));
    expect(screen.queryByText(/matches no page/i)).toBeNull();
    const input = screen.getByLabelText('Add a path');
    fireEvent.change(input, { target: { value: '/nope' } });
    fireEvent.click(screen.getByRole('button', { name: 'Add path' }));
    expect(screen.getByText(/"\/nope" matches no page/)).toBeTruthy();
    fireEvent.change(input, { target: { value: '/blog/*' } });
    fireEvent.click(screen.getByRole('button', { name: 'Add path' }));
    expect(screen.queryByText(/"\/blog\/\*" matches no page/)).toBeNull();
  });

  it('offers the environment locales', async () => {
    mockFetch(routes());
    await renderLoaded();
    const group = screen.getByRole('group', { name: 'Locales' });
    expect((within(group).getByLabelText('All locales') as HTMLInputElement).checked).toBe(true);
    fireEvent.click(within(group).getByLabelText('All locales'));
    expect((within(group).getByLabelText('en') as HTMLInputElement).checked).toBe(true);
    expect(within(group).getByLabelText('fr')).toBeTruthy();
  });

  it('shows API errors', async () => {
    mockFetch(
      routes({
        [`PUT ${SITE}`]: () => new Response(JSON.stringify({ details: { errors: { banners: ['Duplicate banner id "x"'] } } }), { status: 422 }),
      })
    );
    await renderLoaded();
    fireEvent.click(within(rowFor('Autumn sale')).getByRole('button', { name: 'Move up: Autumn sale' }));
    fireEvent.click(save());
    expect(await screen.findByText('Duplicate banner id "x"')).toBeTruthy();
  });

  it('is read-only for viewers and the demo visitor, with the reason', async () => {
    const f = mockFetch(routes());
    await renderLoaded({ canEdit: false, readOnlyReason: BANNER_VISITOR_READ_ONLY });
    expect(screen.getByText(BANNER_VISITOR_READ_ONLY)).toBeTruthy();
    expect(screen.queryByRole('button', { name: /^save banners/i })).toBeNull();
    expect((screen.getByRole('button', { name: 'Add banner' }) as HTMLButtonElement).disabled).toBe(true);
    expect((screen.getByLabelText(/^Message/) as HTMLTextAreaElement).disabled).toBe(true);
    expect((within(rows()[1]).getByRole('button', { name: /Move up/ }) as HTMLButtonElement).disabled).toBe(true);
    expect((within(rows()[1]).getByRole('button', { name: /^Delete/ }) as HTMLButtonElement).disabled).toBe(true);
    // Still possible to look at every banner
    fireEvent.click(within(rows()[1]).getByRole('button', { name: /^Edit/ }));
    expect((screen.getByLabelText('Id') as HTMLInputElement).value).toBe('maintenance');
    expect(putCall(f)).toBeUndefined();
  });
});

describe('Banner preview', () => {
  const preview = () => screen.getByRole('region', { name: 'Banner preview' });

  it('renders the message with limited Markdown and AA tone colours', async () => {
    mockFetch(routes());
    await renderLoaded();
    const p = preview();
    const banner = within(p).getByRole('region', { name: 'Notice: Closed Mondays' });
    expect(within(banner).getByText('closed').tagName).toBe('STRONG');
    expect(within(banner).getByRole('link', { name: 'Book' }).getAttribute('href')).toBe('/reservations');
    const fg = banner.getAttribute('data-fg')!;
    const bg = banner.getAttribute('data-bg')!;
    expect(contrastRatio(fg, bg)).toBeGreaterThanOrEqual(4.5);

    fireEvent.click(within(p).getByRole('button', { name: 'Preview dark' }));
    const dark = within(preview()).getByRole('region', { name: 'Notice: Closed Mondays' });
    expect(dark.getAttribute('data-bg')).not.toBe(bg);
    expect(contrastRatio(dark.getAttribute('data-fg')!, dark.getAttribute('data-bg')!)).toBeGreaterThanOrEqual(4.5);

    for (const tone of ['success', 'warning', 'critical']) {
      fireEvent.change(screen.getByLabelText('Tone'), { target: { value: tone } });
      const b = within(preview()).getByRole('region', { name: /Closed Mondays/ });
      expect(contrastRatio(b.getAttribute('data-fg')!, b.getAttribute('data-bg')!)).toBeGreaterThanOrEqual(4.5);
    }
    expect(within(preview()).getByRole('alert')).toBeTruthy();
  });

  it('collapses to the one-line bar and switches widths', async () => {
    mockFetch(routes());
    await renderLoaded();
    const toggle = within(preview()).getByRole('button', { name: 'Collapse: Closed Mondays' });
    expect(toggle.getAttribute('aria-expanded')).toBe('true');
    fireEvent.click(toggle);
    const expand = within(preview()).getByRole('button', { name: 'Expand: Closed Mondays' });
    expect(expand.getAttribute('aria-expanded')).toBe('false');
    expect(within(preview()).getByTestId('banner-collapsed-label').textContent).toBe('Closed Mondays');

    fireEvent.change(screen.getByLabelText('Title'), { target: { value: '' } });
    expect(within(preview()).getByTestId('banner-collapsed-label').textContent).toBe('We are closed on Mondays. Book another day.');
    fireEvent.change(screen.getByLabelText(/^Message/), { target: { value: 'one two three four five six seven eight nine' } });
    expect(within(preview()).getByTestId('banner-collapsed-label').textContent).toBe('one two three four five six seven eight…');

    fireEvent.click(within(preview()).getByRole('button', { name: 'Phone width' }));
    expect(within(preview()).getByTestId('banner-preview-frame').getAttribute('data-width')).toBe('phone');
  });

  it('shows the dismiss button only for dismissible banners and lets the preview restore it', async () => {
    mockFetch(routes());
    await renderLoaded();
    expect(within(preview()).queryByRole('button', { name: /^Dismiss/ })).toBeNull();
    fireEvent.click(screen.getByLabelText('Visitors can dismiss it'));
    fireEvent.click(within(preview()).getByRole('button', { name: 'Dismiss: Closed Mondays' }));
    expect(within(preview()).queryByRole('region', { name: /Closed Mondays/ })).toBeNull();
    fireEvent.click(within(preview()).getByRole('button', { name: 'Show it again' }));
    expect(within(preview()).getByRole('region', { name: /Closed Mondays/ })).toBeTruthy();
  });
});
