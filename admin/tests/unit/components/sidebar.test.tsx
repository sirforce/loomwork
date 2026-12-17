import { describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';

vi.mock('next/navigation', () => ({ usePathname: () => '/dashboard' }));

import { Sidebar } from '@/components/layout/sidebar';

describe('Sidebar', () => {
  it('links to the source code and the license (AGPL section 13)', () => {
    render(<Sidebar />);
    const source = screen.getByRole('link', { name: /source code/i });
    expect(source.getAttribute('href')).toBe('https://github.com/sirforce/loomwork');
    expect(screen.getByText(/AGPL-3\.0/)).toBeTruthy();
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
