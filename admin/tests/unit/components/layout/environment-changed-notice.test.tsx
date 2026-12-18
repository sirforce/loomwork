/**
 * When another tab switches the session's environment, this tab says so (it never reloads by itself, so unsaved
 * input survives): after a proxy refuses a request with 409 ENVIRONMENT_CHANGED, and when the tab comes back into
 * focus or view and the session's environment is no longer the one on screen.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, waitFor, act } from '@testing-library/react';
import { EnvironmentChangedNotice } from '@/components/layout/environment-changed-notice';
import { ENVIRONMENT_CHANGED_EVENT } from '@/lib/proxy-fetch';

const shown = { environmentId: 'e-way', label: 'Wayfarer Journal / Production' };
const context = (tenant: string, env: { id: string; name: string } | null) => ({
  tenant: { id: `t-${tenant}`, name: tenant, slug: tenant.toLowerCase() },
  environment: env && { ...env, slug: env.name.toLowerCase(), type: 'PRODUCTION', color: null },
  role: 'OWNER',
});

describe('EnvironmentChangedNotice', () => {
  const fetchMock = vi.fn();
  const reload = vi.fn();

  beforeEach(() => {
    fetchMock.mockReset();
    vi.stubGlobal('fetch', fetchMock);
    reload.mockReset();
  });
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('shows nothing until something happens', () => {
    render(<EnvironmentChangedNotice displayed={shown} onReload={reload} />);
    expect(screen.queryByRole('alertdialog')).toBeNull();
  });

  it('shows the message of a refused request, with a Reload button', async () => {
    render(<EnvironmentChangedNotice displayed={shown} onReload={reload} />);
    act(() => {
      window.dispatchEvent(
        new CustomEvent(ENVIRONMENT_CHANGED_EVENT, {
          detail: {
            message: 'You switched to Volta / Production in another tab. Reload to continue.',
            active: { tenant: { id: 't-v', name: 'Volta' }, environment: { id: 'e-v', name: 'Production' } },
          },
        })
      );
    });
    const dialog = await screen.findByRole('alertdialog');
    expect(dialog.textContent).toContain('You switched to Volta / Production in another tab. Reload to continue.');
    expect(dialog.textContent).toContain('Wayfarer Journal / Production');
    const button = screen.getByRole('button', { name: 'Reload' });
    expect(button.className).toContain('min-h-[44px]');
    fireEvent.click(button);
    expect(reload).toHaveBeenCalledTimes(1);
  });

  it('checks the session when the window gets focus, and says so when the environment changed', async () => {
    fetchMock.mockResolvedValue(new Response(JSON.stringify(context('Volta', { id: 'e-volta', name: 'Production' })), { status: 200 }));
    render(<EnvironmentChangedNotice displayed={shown} onReload={reload} />);
    act(() => {
      window.dispatchEvent(new Event('focus'));
    });
    const dialog = await screen.findByRole('alertdialog');
    expect(fetchMock).toHaveBeenCalledWith('/api/session/context', expect.objectContaining({ cache: 'no-store' }));
    expect(dialog.textContent).toContain('You switched to Volta / Production in another tab. Reload to continue.');
    expect(reload).not.toHaveBeenCalled();
  });

  it('checks again when the tab becomes visible', async () => {
    fetchMock.mockResolvedValue(new Response(JSON.stringify(context('Volta', { id: 'e-volta', name: 'Staging' })), { status: 200 }));
    render(<EnvironmentChangedNotice displayed={shown} onReload={reload} />);
    Object.defineProperty(document, 'visibilityState', { value: 'visible', configurable: true });
    act(() => {
      document.dispatchEvent(new Event('visibilitychange'));
    });
    expect((await screen.findByRole('alertdialog')).textContent).toContain('Volta / Staging');
  });

  it('stays quiet when the session still has the environment on screen', async () => {
    fetchMock.mockResolvedValue(new Response(JSON.stringify(context('Wayfarer Journal', { id: 'e-way', name: 'Production' })), { status: 200 }));
    render(<EnvironmentChangedNotice displayed={shown} onReload={reload} />);
    act(() => {
      window.dispatchEvent(new Event('focus'));
    });
    await waitFor(() => expect(fetchMock).toHaveBeenCalled());
    await act(async () => {});
    expect(screen.queryByRole('alertdialog')).toBeNull();
  });

  it('stays quiet while no environment is on screen, or when the check fails', async () => {
    fetchMock.mockRejectedValue(new Error('offline'));
    const { rerender } = render(<EnvironmentChangedNotice displayed={null} onReload={reload} />);
    act(() => {
      window.dispatchEvent(new Event('focus'));
    });
    expect(fetchMock).not.toHaveBeenCalled();
    rerender(<EnvironmentChangedNotice displayed={shown} onReload={reload} />);
    act(() => {
      window.dispatchEvent(new Event('focus'));
    });
    await waitFor(() => expect(fetchMock).toHaveBeenCalled());
    await act(async () => {});
    expect(screen.queryByRole('alertdialog')).toBeNull();
  });

  it('can be put aside to copy unsaved input, and comes back on the next refusal', async () => {
    render(<EnvironmentChangedNotice displayed={shown} onReload={reload} />);
    const fire = () =>
      act(() => {
        window.dispatchEvent(new CustomEvent(ENVIRONMENT_CHANGED_EVENT, { detail: { message: 'You switched to Volta / Production in another tab. Reload to continue.', active: null } }));
      });
    fire();
    await screen.findByRole('alertdialog');
    fireEvent.click(screen.getByRole('button', { name: 'Not now' }));
    await waitFor(() => expect(screen.queryByRole('alertdialog')).toBeNull());
    fire();
    expect(await screen.findByRole('alertdialog')).toBeTruthy();
  });
});
