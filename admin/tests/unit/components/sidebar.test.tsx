import { describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';

vi.mock('next/navigation', () => ({ usePathname: () => '/dashboard' }));

import { Sidebar, activeNav, visibleNav } from '@/components/layout/sidebar';
import { AppFooter } from '@/components/layout/app-footer';

describe('The footer on every screen', () => {
  it('links to the source code and the license (AGPL section 13)', () => {
    render(<AppFooter />);
    const source = screen.getByRole('link', { name: /source code/i });
    expect(source.getAttribute('href')).toBe('https://github.com/sirforce/loomwork');
    expect(screen.getByText(/AGPL-3\.0/)).toBeTruthy();
  });
});

describe('Sidebar as a rail of icons', () => {
  it('keeps every link\'s name for screen readers and as a tooltip, and marks where you are', () => {
    render(<Sidebar role="ADMIN" collapsed />);
    const dashboard = screen.getByRole('link', { name: 'Dashboard' });
    expect(dashboard.getAttribute('title')).toBe('Dashboard');
    expect(dashboard.getAttribute('aria-current')).toBe('page');
    expect(screen.getByRole('link', { name: 'Pages' }).getAttribute('aria-current')).toBeNull();
    expect(screen.getByRole('navigation', { name: 'Main' })).toBeTruthy();
    // Group names are still there to be read out
    expect(screen.getByRole('heading', { name: 'Content' })).toBeTruthy();
  });

  it('expanded, shows names and no tooltips; a followed link reports itself (the drawer closes on it)', () => {
    const onNavigate = vi.fn();
    render(<Sidebar role="VIEWER" onNavigate={onNavigate} />);
    const pages = screen.getByRole('link', { name: 'Pages' });
    expect(pages.getAttribute('title')).toBeNull();
    pages.addEventListener('click', (e) => e.preventDefault());
    pages.click();
    expect(onNavigate).toHaveBeenCalledTimes(1);
  });
});

describe('Which section an address belongs to', () => {
  it('is the most specific link that matches, also inside a tenant-and-environment address', () => {
    expect(activeNav('/content/pages/brew-guide/batch-brewer')?.item.title).toBe('Pages');
    expect(activeNav('/settings/seo/audit')?.item.title).toBe('SEO Audit');
    expect(activeNav('/settings/seo')?.item.title).toBe('SEO');
    expect(activeNav('/t/ember/e/production/content/posts/hello')).toMatchObject({ group: 'Content', item: { title: 'Blog Posts' } });
    expect(activeNav('/admin/tenants/abc')?.group).toBe('Super Admin');
    expect(activeNav('/nowhere')).toBeNull();
    expect(activeNav(null)).toBeNull();
  });

  it('a person sees only the links of their role', () => {
    const titles = (role: 'VIEWER' | 'ADMIN') => visibleNav(role, false).flatMap((g) => g.items.map((i) => i.title));
    expect(titles('VIEWER')).not.toContain('API Keys');
    expect(titles('ADMIN')).toContain('API Keys');
    expect(visibleNav('VIEWER', true).at(-1)!.title).toBe('Super Admin');
    expect(visibleNav('OWNER', false).some((g) => g.title === 'Super Admin')).toBe(false);
  });
});

describe('Sidebar commerce links (spec 057)', () => {
  it('shows Orders and Products to every role, and Commerce settings to admins', () => {
    const { unmount } = render(<Sidebar role="VIEWER" />);
    expect(screen.getByRole('link', { name: 'Orders' }).getAttribute('href')).toBe('/commerce/orders');
    expect(screen.getByRole('link', { name: 'Products' }).getAttribute('href')).toBe('/content/collections/products');
    expect(screen.queryByRole('link', { name: 'Commerce' })).toBeNull();
    unmount();
    render(<Sidebar role="ADMIN" />);
    expect(screen.getByRole('link', { name: 'Commerce' }).getAttribute('href')).toBe('/settings/commerce');
  });
});

describe('Sidebar theme link (spec 060)', () => {
  it('shows Settings → Theme to every role (read-only below admin)', () => {
    render(<Sidebar role="VIEWER" />);
    expect(screen.getByRole('link', { name: 'Theme' }).getAttribute('href')).toBe('/settings/theme');
  });
});

describe('Sidebar banners link (spec 061)', () => {
  it('shows Settings → Banners next to Theme for every role (read-only for viewers)', () => {
    render(<Sidebar role="VIEWER" />);
    const banners = screen.getByRole('link', { name: 'Banners' });
    expect(banners.getAttribute('href')).toBe('/settings/banners');
    const links = screen.getAllByRole('link').map((l) => l.getAttribute('href'));
    expect(links.indexOf('/settings/banners')).toBe(links.indexOf('/settings/theme') + 1);
  });
});

describe('Sidebar social link (spec 062)', () => {
  it('shows Settings → Social next to Banners for every role (read-only for viewers)', () => {
    render(<Sidebar role="VIEWER" />);
    expect(screen.getByRole('link', { name: 'Social' }).getAttribute('href')).toBe('/settings/social');
    const links = screen.getAllByRole('link').map((l) => l.getAttribute('href'));
    expect(links.indexOf('/settings/social')).toBe(links.indexOf('/settings/banners') + 1);
  });
});
