'use client';

import Link from 'next/link';
import { ChevronDown, LogOut, Menu, PanelLeftClose, PanelLeftOpen, User, Settings } from 'lucide-react';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuSeparator, DropdownMenuTrigger } from '@/components/ui/dropdown-menu';
import { useSection } from './section-trail';
import { Avatar, AvatarFallback, AvatarImage } from '@/components/ui/avatar';
import { Button } from '@/components/ui/button';
import { EnvironmentPicker } from './environment-picker';
import { ThemeToggle } from '@/components/ui/theme-toggle';
import type { SessionContext, EnvironmentType } from '@/types';

interface HeaderProps {
  session: SessionContext | null;
  onTenantSwitch?: () => void;
  onEnvironmentChange?: (environment: { id: string; name: string; slug: string; type: EnvironmentType; color: string | null }) => void;
  onSignOut?: () => void;
  /** Open the menu drawer (phones and narrow windows) */
  onOpenMenu?: () => void;
  /** The sidebar as icons only, and the way to change that (wide screens) */
  sidebarCollapsed?: boolean;
  onToggleSidebar?: () => void;
}

export function Header({
  session,
  onTenantSwitch,
  onEnvironmentChange,
  onSignOut,
  onOpenMenu,
  sidebarCollapsed,
  onToggleSidebar,
}: HeaderProps) {
  const section = useSection();
  const initials = session?.user?.name
    ?.split(' ')
    .map((n) => n[0])
    .join('')
    .toUpperCase() || session?.user?.email?.[0]?.toUpperCase() || '?';

  const tenantButton = session?.activeTenant ? (
    <Button variant="ghost" className="flex min-h-11 max-w-[12rem] items-center gap-2 px-2 md:min-h-10 md:max-w-none md:px-4" onClick={onTenantSwitch} data-tenant-switcher>
      <span className="truncate font-medium">{session.activeTenant.name}</span>
      <ChevronDown className="h-4 w-4 shrink-0 text-muted-foreground" />
    </Button>
  ) : (
    <Button variant="outline" className="flex min-h-11 items-center gap-2 md:min-h-10" onClick={onTenantSwitch} data-tenant-switcher>
      <span>Select Workspace</span>
      <ChevronDown className="h-4 w-4 text-muted-foreground" />
    </Button>
  );
  const environmentPicker =
    session?.activeEnvironment && session?.activeTenant ? (
      <EnvironmentPicker currentEnvironment={session.activeEnvironment} tenantId={session.activeTenant.id} onEnvironmentChange={onEnvironmentChange || (() => {})} />
    ) : null;

  return (
    <>
      <header className="flex h-14 shrink-0 items-center justify-between gap-2 border-b bg-background px-2 sm:px-4">
        <div className="flex min-w-0 items-center gap-1 sm:gap-2">
          {/* Phones and narrow windows: the menu is a drawer */}
          <Button variant="ghost" size="icon" className="h-11 w-11 lg:hidden" onClick={onOpenMenu} aria-label="Open menu">
            <Menu className="h-5 w-5" />
          </Button>
          {/* Wide screens: the sidebar folds down to its icons */}
          <Button variant="ghost" size="icon" className="hidden h-10 w-10 lg:inline-flex" onClick={onToggleSidebar} aria-label={sidebarCollapsed ? 'Expand the menu' : 'Collapse the menu to icons'} aria-pressed={sidebarCollapsed === true}>
            {sidebarCollapsed ? <PanelLeftOpen className="h-4 w-4" /> : <PanelLeftClose className="h-4 w-4" />}
          </Button>
          {/* Where you are. On a phone this is the page's label; wider, the breadcrumbs below say more. */}
          {section && (
            <p className="min-w-0 truncate text-base font-semibold md:hidden" data-testid="section-title">
              {section.title}
            </p>
          )}
          <div className="hidden items-center gap-2 md:flex lg:gap-4">
            {tenantButton}
            {environmentPicker}
          </div>
        </div>

        <div className="flex shrink-0 items-center gap-1 sm:gap-2">
          <ThemeToggle />
          {/* Wide: name, role and the three actions side by side */}
          <div className="hidden items-center gap-2 md:flex">
            <Avatar className="h-8 w-8">
              <AvatarImage src={session?.user?.image || undefined} alt={session?.user?.name || ''} />
              <AvatarFallback>{initials}</AvatarFallback>
            </Avatar>
            <div className="hidden lg:block">
              <p className="text-sm font-medium">{session?.user?.name || session?.user?.email}</p>
              {session?.role && <p className="text-xs capitalize text-muted-foreground">{session.role.toLowerCase()}</p>}
            </div>
            <div className="ml-1 flex items-center gap-1">
              <Button variant="ghost" size="icon" asChild>
                <Link href="/profile">
                  <User className="h-4 w-4" />
                  <span className="sr-only">Profile</span>
                </Link>
              </Button>
              <Button variant="ghost" size="icon" asChild>
                <Link href="/settings">
                  <Settings className="h-4 w-4" />
                  <span className="sr-only">Settings</span>
                </Link>
              </Button>
              <Button variant="ghost" size="icon" onClick={onSignOut}>
                <LogOut className="h-4 w-4" />
                <span className="sr-only">Sign out</span>
              </Button>
            </div>
          </div>
          {/* Narrow: the same behind the avatar */}
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button variant="ghost" size="icon" className="h-11 w-11 rounded-full md:hidden" aria-label="Your account">
                <Avatar className="h-8 w-8">
                  <AvatarImage src={session?.user?.image || undefined} alt="" />
                  <AvatarFallback>{initials}</AvatarFallback>
                </Avatar>
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="w-56">
              <DropdownMenuLabel>
                <span className="block truncate">{session?.user?.name || session?.user?.email}</span>
                {session?.role && <span className="block text-xs font-normal capitalize text-muted-foreground">{session.role.toLowerCase()}</span>}
              </DropdownMenuLabel>
              <DropdownMenuSeparator />
              <DropdownMenuItem asChild className="min-h-11">
                <Link href="/profile">
                  <User className="mr-2 h-4 w-4" /> Profile
                </Link>
              </DropdownMenuItem>
              <DropdownMenuItem asChild className="min-h-11">
                <Link href="/settings">
                  <Settings className="mr-2 h-4 w-4" /> Settings
                </Link>
              </DropdownMenuItem>
              <DropdownMenuSeparator />
              <DropdownMenuItem className="min-h-11" onSelect={() => onSignOut?.()}>
                <LogOut className="mr-2 h-4 w-4" /> Sign out
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        </div>
      </header>
      {/* Narrow: which workspace and environment this is gets a row of its own (it matters too much to hide) */}
      <div className="flex min-h-12 shrink-0 items-center gap-2 overflow-x-auto border-b bg-background px-2 md:hidden" data-testid="context-bar">
        {tenantButton}
        {environmentPicker}
      </div>
    </>
  );
}
