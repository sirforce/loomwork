/**
 * The Admin's shell on phones and on wide screens: a menu button and a drawer, the section's name in the header,
 * breadcrumbs, a sidebar that folds to icons.
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, within } from '@testing-library/react';

let pathname = '/content/pages/brew-guide/batch-brewer';
vi.mock('next/navigation', () => ({ usePathname: () => pathname, useRouter: () => ({ push: vi.fn() }) }));
vi.mock('@/components/layout/environment-picker', () => ({ EnvironmentPicker: ({ currentEnvironment }: { currentEnvironment: { name: string } }) => <span data-testid="environment">{currentEnvironment.name}</span> }));
vi.mock('@/components/ui/theme-toggle', () => ({ ThemeToggle: () => <button type="button">Theme</button> }));

import { Header } from '@/components/layout/header';
import { MobileNav } from '@/components/layout/mobile-nav';
import { SectionTrail } from '@/components/layout/section-trail';

const session = {
  user: { id: 'u', name: 'Robin Vale', email: 'robin@example.com', image: null, isSuperAdmin: false },
  role: 'EDITOR',
  activeTenant: { id: 't', name: 'Ember & Oak', slug: 'ember' },
  activeEnvironment: { id: 'e', name: 'Production', slug: 'production', type: 'PRODUCTION', color: null },
} as never;

describe('Header', () => {
  afterEach(() => {
    pathname = '/content/pages/brew-guide/batch-brewer';
  });

  it('has a menu button for narrow screens and a collapse button for wide ones', () => {
    const onOpenMenu = vi.fn();
    const onToggleSidebar = vi.fn();
    render(<Header session={session} onOpenMenu={onOpenMenu} onToggleSidebar={onToggleSidebar} sidebarCollapsed={false} />);
    fireEvent.click(screen.getByRole('button', { name: 'Open menu' }));
    expect(onOpenMenu).toHaveBeenCalledTimes(1);
    const collapse = screen.getByRole('button', { name: 'Collapse the menu to icons' });
    expect(collapse.getAttribute('aria-pressed')).toBe('false');
    fireEvent.click(collapse);
    expect(onToggleSidebar).toHaveBeenCalledTimes(1);
  });

  it('says so when the menu is collapsed', () => {
    render(<Header session={session} sidebarCollapsed />);
    expect(screen.getByRole('button', { name: 'Expand the menu' }).getAttribute('aria-pressed')).toBe('true');
  });

  it('names the section you are in, and keeps the workspace and environment in view at every width', () => {
    render(<Header session={session} />);
    expect(screen.getByTestId('section-title').textContent).toBe('Pages');
    // Once in the header (wide) and once in the row under it (narrow); CSS shows one of the two
    expect(screen.getAllByText('Ember & Oak')).toHaveLength(2);
    expect(screen.getAllByTestId('environment')).toHaveLength(2);
    expect(within(screen.getByTestId('context-bar')).getByText('Ember & Oak')).toBeTruthy();
  });

  it('the account actions are reachable on a narrow screen from one button', () => {
    render(<Header session={session} />);
    expect(screen.getByRole('button', { name: 'Your account' })).toBeTruthy();
  });
});

describe('Breadcrumbs', () => {
  it('group, section and what is open in it; the section is a link when something is open', () => {
    render(<SectionTrail />);
    const trail = screen.getByRole('navigation', { name: 'Breadcrumb' });
    expect(trail.textContent).toBe('ContentPagesbatch-brewer');
    expect(within(trail).getByRole('link', { name: 'Pages' }).getAttribute('href')).toBe('/content/pages');
    expect(within(trail).getByText('batch-brewer').getAttribute('aria-current')).toBe('page');
  });

  it('on a section\'s own page the section is where you are', () => {
    pathname = '/settings/webhooks';
    render(<SectionTrail />);
    const trail = screen.getByRole('navigation', { name: 'Breadcrumb' });
    expect(trail.textContent).toBe('SettingsWebhooks');
    expect(within(trail).queryByRole('link')).toBeNull();
    pathname = '/content/pages/brew-guide/batch-brewer';
  });

  it('nothing on a page that is in no section', () => {
    pathname = '/profile';
    const { container } = render(<SectionTrail />);
    expect(container.innerHTML).toBe('');
    pathname = '/content/pages/brew-guide/batch-brewer';
  });
});

describe('The menu drawer', () => {
  it('holds the whole menu with names, and closes when a link is followed or it is dismissed', () => {
    const onOpenChange = vi.fn();
    render(<MobileNav open onOpenChange={onOpenChange} role="EDITOR" />);
    const drawer = screen.getByRole('dialog', { name: 'Menu' });
    const pages = within(drawer).getByRole('link', { name: 'Pages' });
    expect(pages.getAttribute('aria-current')).toBe('page');
    expect(within(drawer).getByRole('heading', { name: 'Settings' })).toBeTruthy();
    pages.addEventListener('click', (e) => e.preventDefault());
    fireEvent.click(pages);
    expect(onOpenChange).toHaveBeenCalledWith(false);
    fireEvent.click(within(drawer).getByRole('button', { name: 'Close menu' }));
    expect(onOpenChange).toHaveBeenCalledTimes(2);
  });

  it('is not there when closed', () => {
    render(<MobileNav open={false} onOpenChange={vi.fn()} role="EDITOR" />);
    expect(screen.queryByRole('dialog')).toBeNull();
  });
});
