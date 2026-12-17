import { afterEach, describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import { ViewerAccessProvider, canChangeSiteSettings, canDeleteForms } from '@/lib/viewer-access';
import { TenantProvider } from '@/lib/tenant-context';
import SeoSettingsPage from '@/app/(dashboard)/settings/seo/page';
import { mockFetch } from '../forms/helpers';

/** Controls the proxies refuse are hidden or disabled, so people don't meet a 403 by clicking. */
describe('role helpers', () => {
  it('site SEO settings and the theme: admins, owners and super admins; never the demo visitor', () => {
    expect(canChangeSiteSettings({ role: 'VIEWER' })).toBe(false);
    expect(canChangeSiteSettings({ role: 'EDITOR' })).toBe(false);
    expect(canChangeSiteSettings({ role: 'ADMIN' })).toBe(true);
    expect(canChangeSiteSettings({ role: 'OWNER' })).toBe(true);
    expect(canChangeSiteSettings({ role: 'EDITOR', isSuperAdmin: true })).toBe(true);
    expect(canChangeSiteSettings({ role: 'OWNER', isDemoVisitor: true })).toBe(false);
  });

  it('deleting a form: admins, owners and super admins', () => {
    expect(canDeleteForms({ role: 'EDITOR' })).toBe(false);
    expect(canDeleteForms({ role: 'VIEWER' })).toBe(false);
    expect(canDeleteForms({ role: 'ADMIN' })).toBe(true);
    expect(canDeleteForms({ role: 'SUPER_ADMIN' })).toBe(true);
    expect(canDeleteForms({ role: 'ADMIN', isDemoVisitor: true })).toBe(false);
  });

  it('shows the control while the role is still loading (the server decides)', () => {
    expect(canChangeSiteSettings({})).toBe(true);
    expect(canDeleteForms({})).toBe(true);
  });
});

describe('Settings → SEO', () => {
  afterEach(() => vi.unstubAllGlobals());

  const renderAs = (role: string) => {
    mockFetch({
      'GET /api/cms/admin/seo/site/': { data: { name: 'Ember' } },
      'GET /api/cms/seo/robots.txt': new Response('User-agent: *', { status: 200 }),
      'GET /api/cms/seo/llms.txt': new Response('# Ember', { status: 200 }),
    });
    return render(
      <TenantProvider initialEnvironment={{ id: 'e1', name: 'Development', slug: 'development', type: 'DEVELOPMENT', color: null, isDefault: false }}>
        <ViewerAccessProvider value={{ role }}>
          <SeoSettingsPage />
        </ViewerAccessProvider>
      </TenantProvider>
    );
  };

  it('is read-only for editors', async () => {
    renderAs('EDITOR');
    const save = await screen.findByRole('button', { name: /save/i });
    expect((save as HTMLButtonElement).disabled).toBe(true);
    expect(screen.getByText(/only admins and owners can change/i)).toBeTruthy();
  });

  it('saves for admins', async () => {
    renderAs('ADMIN');
    const save = await screen.findByRole('button', { name: /save/i });
    expect((save as HTMLButtonElement).disabled).toBe(false);
    expect(screen.queryByText(/only admins and owners can change/i)).toBeNull();
  });
});
