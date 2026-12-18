import { afterEach, describe, expect, it, vi } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import { TenantProvider, useTenant } from '@/lib/tenant-context';

/**
 * The dashboard layout owns the active tenant and environment (the header's pickers change them) and hands them
 * to TenantProvider. Pages read them with useTenant(): the Backups page for its texts and for the environment
 * whose nightly backups it lists and restores.
 */
function Show() {
  const { currentTenant, currentEnvironment } = useTenant();
  return <p data-testid="where">{`${currentTenant?.name ?? '-'} / ${currentEnvironment?.name ?? '-'} / ${currentEnvironment?.id ?? '-'}`}</p>;
}

const tenant = (id: string, name: string) => ({ id, name, slug: id });
const env = (id: string, name: string) => ({ id, name, slug: id, type: name.toUpperCase() as never, color: null, isDefault: false });

describe('TenantProvider follows the layout', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('shows the new environment after a switch, and the new tenant after a tenant switch', async () => {
    // The provider's own background reads must not decide the outcome
    vi.stubGlobal('fetch', vi.fn(async () => new Response('{}', { status: 404 })));

    const view = render(
      <TenantProvider initialTenant={tenant('t1', 'Ember & Oak')} initialEnvironment={env('prod', 'Production')}>
        <Show />
      </TenantProvider>
    );
    expect(screen.getByTestId('where').textContent).toBe('Ember & Oak / Production / prod');

    view.rerender(
      <TenantProvider initialTenant={tenant('t1', 'Ember & Oak')} initialEnvironment={env('dev', 'Development')}>
        <Show />
      </TenantProvider>
    );
    await waitFor(() => expect(screen.getByTestId('where').textContent).toBe('Ember & Oak / Development / dev'));

    view.rerender(
      <TenantProvider initialTenant={tenant('t2', 'Harbor Table')} initialEnvironment={env('prod2', 'Production')}>
        <Show />
      </TenantProvider>
    );
    await waitFor(() => expect(screen.getByTestId('where').textContent).toBe('Harbor Table / Production / prod2'));
  });

  it('never shows the previous environment for even one render after a switch', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response('{}', { status: 404 })));
    const seen: string[] = [];
    function Record() {
      const { currentEnvironment } = useTenant();
      seen.push(currentEnvironment?.id ?? '-');
      return null;
    }
    const view = render(
      <TenantProvider initialTenant={tenant('t1', 'Ember & Oak')} initialEnvironment={env('prod', 'Production')}>
        <Record />
      </TenantProvider>
    );
    seen.length = 0;
    // The layout remounts the page for the new environment: its first render must already be in it,
    // or the page starts loading the previous environment's data (and that answer can arrive last)
    view.rerender(
      <TenantProvider initialTenant={tenant('t1', 'Ember & Oak')} initialEnvironment={env('dev', 'Development')}>
        <Record key="remounted" />
      </TenantProvider>
    );
    await waitFor(() => expect(seen.length).toBeGreaterThan(0));
    expect(seen.every((id) => id === 'dev')).toBe(true);
  });
});
