/**
 * The dashboard layout tells proxyFetch which environment the page shows, and shows the notice when another tab
 * switched the session.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, waitFor, act } from '@testing-library/react';

let pathname = '/content/pages';
vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: vi.fn(), refresh: vi.fn() }),
  usePathname: () => pathname,
}));
vi.mock('@/lib/auth-client', () => ({
  useSession: () => ({ data: { user: { id: 'u-1', email: 'ada@example.com', name: 'Ada' } }, isPending: false }),
  signOut: vi.fn(),
}));
vi.mock('@/components/layout/sidebar', () => ({ Sidebar: () => null }));
vi.mock('@/components/layout/mobile-nav', () => ({ MobileNav: () => null }));
vi.mock('@/components/layout/section-trail', () => ({ SectionTrail: () => null, useSection: () => null }));
// The tab title has its own tests; it reads the sidebar's navigation, which is mocked away here
vi.mock('@/components/layout/document-title', () => ({ DocumentTitle: () => null }));
vi.mock('@/components/layout/header', () => ({
  Header: ({ session }: { session: { activeTenant?: { name: string }; activeEnvironment?: { name: string } } | null }) => (
    <div data-testid="header">
      {session?.activeTenant?.name} / {session?.activeEnvironment?.name}
    </div>
  ),
}));
vi.mock('@/components/layout/demo-banner', () => ({ DemoBanner: () => null }));
vi.mock('@/components/providers', () => ({ ThemeSync: () => null }));

import DashboardLayout from '@/app/(dashboard)/layout';
import { ENVIRONMENT_CHANGED_EVENT, getDisplayedEnvironment, setDisplayedEnvironment } from '@/lib/proxy-fetch';

const context = (tenant: string, env: string, envName = 'Production') => ({
  tenant: { id: `t-${env}`, name: tenant, slug: tenant.toLowerCase() },
  environment: { id: env, name: envName, slug: envName.toLowerCase(), type: 'PRODUCTION', color: null },
  role: 'OWNER',
});

describe('dashboard layout: the environment on screen', () => {
  const fetchMock = vi.fn();
  let session = context('Wayfarer Journal', 'e-way');

  beforeEach(() => {
    pathname = '/content/pages';
    session = context('Wayfarer Journal', 'e-way');
    setDisplayedEnvironment(null);
    fetchMock.mockReset();
    fetchMock.mockImplementation(async (url: string) => {
      if (String(url).startsWith('/api/session/context')) return new Response(JSON.stringify(session), { status: 200 });
      return new Response('{}', { status: 200 });
    });
    vi.stubGlobal('fetch', fetchMock);
  });
  afterEach(() => vi.unstubAllGlobals());

  it('names the loaded environment for proxyFetch, and forgets it when the layout goes', async () => {
    const { unmount } = render(<DashboardLayout>page</DashboardLayout>);
    await waitFor(() => expect(getDisplayedEnvironment()).toBe('e-way'));
    expect(screen.getByTestId('header').textContent).toContain('Wayfarer Journal / Production');
    unmount();
    expect(getDisplayedEnvironment()).toBeNull();
  });

  it('shows the notice when a proxy refused a request', async () => {
    render(<DashboardLayout>page</DashboardLayout>);
    await waitFor(() => expect(getDisplayedEnvironment()).toBe('e-way'));
    act(() => {
      window.dispatchEvent(
        new CustomEvent(ENVIRONMENT_CHANGED_EVENT, {
          detail: { message: 'You switched to Volta / Production in another tab. Reload to continue.', active: null },
        })
      );
    });
    const dialog = await screen.findByRole('alertdialog');
    expect(dialog.textContent).toContain('Wayfarer Journal / Production');
  });

  it('shows the notice on focus after another tab switched, without changing what this tab names', async () => {
    render(<DashboardLayout>page</DashboardLayout>);
    await waitFor(() => expect(getDisplayedEnvironment()).toBe('e-way'));
    session = context('Volta', 'e-volta');
    act(() => {
      window.dispatchEvent(new Event('focus'));
    });
    expect((await screen.findByRole('alertdialog')).textContent).toContain('You switched to Volta / Production in another tab.');
    expect(getDisplayedEnvironment()).toBe('e-way');
  });

  it('adopts the environment a /t/<tenant>/e/<environment> link selected in this tab', async () => {
    const { rerender } = render(<DashboardLayout>page</DashboardLayout>);
    await waitFor(() => expect(getDisplayedEnvironment()).toBe('e-way'));
    session = context('Volta', 'e-volta');
    pathname = '/t/volta/e/production/content/pages';
    rerender(<DashboardLayout>page</DashboardLayout>);
    await waitFor(() => expect(getDisplayedEnvironment()).toBe('e-volta'));
    expect(screen.getByTestId('header').textContent).toContain('Volta / Production');
    expect(screen.queryByRole('alertdialog')).toBeNull();
  });
});
