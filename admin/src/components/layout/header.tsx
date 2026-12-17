'use client';

import Link from 'next/link';
import { ChevronDown, LogOut, User, Settings } from 'lucide-react';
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
}

export function Header({
  session,
  onTenantSwitch,
  onEnvironmentChange,
  onSignOut,
}: HeaderProps) {
  const initials = session?.user?.name
    ?.split(' ')
    .map((n) => n[0])
    .join('')
    .toUpperCase() || session?.user?.email?.[0]?.toUpperCase() || '?';

  return (
    <header className="flex h-14 items-center justify-between border-b bg-background px-4">
      <div className="flex items-center gap-4">
        {/* Tenant Switcher */}
        {session?.activeTenant ? (
          <Button
            variant="ghost"
            className="flex items-center gap-2"
            onClick={onTenantSwitch}
            data-tenant-switcher
          >
            <span className="font-medium">{session.activeTenant.name}</span>
            <ChevronDown className="h-4 w-4 text-muted-foreground" />
          </Button>
        ) : (
          <Button
            variant="outline"
            className="flex items-center gap-2"
            onClick={onTenantSwitch}
            data-tenant-switcher
          >
            <span>Select Workspace</span>
            <ChevronDown className="h-4 w-4 text-muted-foreground" />
          </Button>
        )}

        {/* Environment Switcher */}
        {session?.activeEnvironment && session?.activeTenant && (
          <EnvironmentPicker
            currentEnvironment={session.activeEnvironment}
            tenantId={session.activeTenant.id}
            onEnvironmentChange={onEnvironmentChange || (() => {})}
          />
        )}
      </div>

      <div className="flex items-center gap-4">
        {/* User Menu */}
        <div className="flex items-center gap-2">
          <Avatar className="h-8 w-8">
            <AvatarImage src={session?.user?.image || undefined} alt={session?.user?.name || ''} />
            <AvatarFallback>{initials}</AvatarFallback>
          </Avatar>
          <div className="hidden md:block">
            <p className="text-sm font-medium">{session?.user?.name || session?.user?.email}</p>
            {session?.role && (
              <p className="text-xs text-muted-foreground capitalize">{session.role.toLowerCase()}</p>
            )}
          </div>
          <div className="flex items-center gap-1 ml-2">
            <ThemeToggle />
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
      </div>
    </header>
  );
}
