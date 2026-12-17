import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import { DashboardOverview } from '../../../src/components/dashboard/dashboard-overview';

const overview = {
  data: {
    counts: {
      pages: { total: 12, published: 9 },
      posts: { total: 30, published: 24 },
      collection_items: { total: 7, published: 7 },
      media: 58,
    },
    recent: [{ type: 'post', id: 'p1', slug: 'cold-brew-guide', status: 'published', updated: new Date().toISOString() }],
  },
};

describe('DashboardOverview', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('shows live counts and recent changes from the API', async () => {
    const fetchMock = vi.fn(async () => new Response(JSON.stringify(overview)));
    vi.stubGlobal('fetch', fetchMock);
    render(<DashboardOverview />);

    await waitFor(() => expect(screen.getByText('12')).toBeTruthy());
    expect(fetchMock).toHaveBeenCalledWith('/api/cms/admin/overview/');
    expect(screen.getByText('9 published')).toBeTruthy();
    expect(screen.getByText('58')).toBeTruthy();
    expect(screen.getByText('cold-brew-guide')).toBeTruthy();
  });

  it('explains when the overview cannot be loaded', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response('{"error":"The CMS API is unavailable"}', { status: 502 })));
    render(<DashboardOverview />);
    await waitFor(() => expect(screen.getByText(/The CMS API is unavailable/)).toBeTruthy());
  });

  it('retries once while the environment selection is being made, then shows the counts', async () => {
    const noEnv = () => new Response('{"error":"No active environment selected"}', { status: 400 });
    const fetchMock = vi.fn().mockResolvedValueOnce(noEnv()).mockResolvedValueOnce(new Response(JSON.stringify(overview)));
    vi.stubGlobal('fetch', fetchMock);
    const consoleError = vi.spyOn(console, 'error');
    render(<DashboardOverview retryDelayMs={1} />);

    await waitFor(() => expect(screen.getByText('12')).toBeTruthy());
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(screen.queryByText(/No active environment selected/)).toBeNull();
    expect(consoleError).not.toHaveBeenCalled();
    consoleError.mockRestore();
  });

  it('shows a calm empty state, not an error, when no environment can be selected', async () => {
    const fetchMock = vi.fn(async () => new Response('{"error":"No active environment selected"}', { status: 400 }));
    vi.stubGlobal('fetch', fetchMock);
    render(<DashboardOverview retryDelayMs={1} />);

    await waitFor(() => expect(screen.getByText(/Choose a tenant/)).toBeTruthy());
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(screen.queryByText(/No active environment selected/)).toBeNull();
    expect(screen.getByRole('link', { name: /Choose a tenant/ }).getAttribute('href')).toBe('/select-tenant');
  });
});
