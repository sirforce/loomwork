'use client';

import { useCallback, useEffect, useState, useRef } from 'react';
import { usePathname, useRouter } from 'next/navigation';
import { useSession, signOut } from '@/lib/auth-client';
import { Sidebar } from '@/components/layout/sidebar';
import { Header } from '@/components/layout/header';
import { confirmLeave } from '@/lib/theme/use-unsaved-guard';
import { MobileNav } from '@/components/layout/mobile-nav';
import { SectionTrail } from '@/components/layout/section-trail';
import { AppFooter } from '@/components/layout/app-footer';
import { DemoBanner } from '@/components/layout/demo-banner';
import { TenantProvider } from '@/lib/tenant-context';
import { ScopeRemount } from '@/components/layout/scope-remount';
import { DocumentTitle } from '@/components/layout/document-title';
import { ThemeSync } from '@/components/providers';
import { ViewerAccessProvider } from '@/lib/viewer-access';
import { environmentLoading, setDisplayedEnvironment } from '@/lib/proxy-fetch';
import { EnvironmentChangedNotice } from '@/components/layout/environment-changed-notice';
import type { SessionContext, TenantRole, EnvironmentType } from '@/types';

interface ActiveContext {
  tenant: { id: string; name: string; slug: string } | null;
  environment: { id: string; name: string; slug: string; type: EnvironmentType; color: string | null } | null;
  role: TenantRole | null;
}

const SIDEBAR_KEY = 'loomwork:sidebar';

export default function DashboardLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const router = useRouter();
  const pathname = usePathname();
  const { data: session, isPending } = useSession();
  const [activeContext, setActiveContext] = useState<ActiveContext>({
    tenant: null,
    environment: null,
    role: null,
  });

  // The menu: a drawer on phones and narrow windows; on wide screens a sidebar that folds down to its icons,
  // and stays the way the person left it
  const [menuOpen, setMenuOpen] = useState(false);
  const [sidebarCollapsed, setSidebarCollapsed] = useState(() => typeof window !== 'undefined' && window.localStorage.getItem(SIDEBAR_KEY) === 'collapsed');
  const toggleSidebar = useCallback(() => {
    setSidebarCollapsed((was) => {
      try {
        window.localStorage.setItem(SIDEBAR_KEY, was ? 'open' : 'collapsed');
      } catch {
        // Private browsing: it is not remembered, and that is all
      }
      return !was;
    });
  }, []);

  // Redirect to login if not authenticated (must be in useEffect, not during render)
  useEffect(() => {
    if (!isPending && !session) {
      router.push('/login');
    }
  }, [isPending, session, router]);

  /**
   * Show the session's tenant and environment. Requests through the proxies name the environment shown here
   * (lib/proxy-fetch), so it is set before the page re-renders with it.
   */
  const showContext = useCallback((data: ActiveContext) => {
    setDisplayedEnvironment(data.environment?.id ?? null);
    setActiveContext({ tenant: data.tenant, environment: data.environment, role: data.role });
  }, []);

  // Fetch active tenant/environment context
  const userId = session?.user?.id;
  // Pages inside this layout start their own requests as they mount, before the effect below has run. Mark the
  // environment as being looked up as soon as there is a signed-in user, so those requests wait for it too.
  const lookedUp = useRef(false);
  if (userId && !lookedUp.current) {
    lookedUp.current = true;
    environmentLoading();
  }
  useEffect(() => {
    if (userId) {
      // Requests made before the answer arrives wait for it (lib/proxy-fetch)
      fetch('/api/session/context', { cache: 'no-store' })
        .then((res) => res.ok ? res.json() : null)
        .then((data) => {
          if (data) showContext(data);
          else setDisplayedEnvironment(null);
        })
        .catch(() => {
          // Context not available - user needs to select tenant
          setDisplayedEnvironment(null);
        });
    }
  }, [userId, showContext]);

  // A /t/<tenant>/e/<environment> link selects its environment on the server; this tab then shows that one
  const deepLink = pathname?.match(/^\/t\/[^/]+\/e\/[^/]+/)?.[0] ?? null;
  useEffect(() => {
    if (!userId || !deepLink) return;
    fetch('/api/session/context', { cache: 'no-store' })
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (data) showContext(data);
      })
      .catch(() => {});
  }, [userId, deepLink, showContext]);

  // Pages outside this layout show no environment: their requests name none
  useEffect(() => () => setDisplayedEnvironment(null), []);

  // Build session context from auth session + active context
  const sessionContext: SessionContext | null = session?.user ? {
    user: {
      id: session.user.id,
      email: session.user.email,
      name: session.user.name,
      image: session.user.image || null,
      isSuperAdmin: (session.user as { isSuperAdmin?: boolean }).isSuperAdmin || false,
    },
    activeTenant: activeContext.tenant,
    activeEnvironment: activeContext.environment,
    role: activeContext.role,
  } : null;

  const handleSignOut = async () => {
    await signOut();
    router.push('/login');
  };

  const handleTenantSwitch = () => {
    if (!confirmLeave()) return;
    router.push('/select-tenant');
  };

  const handleEnvironmentChange = async (environment: { id: string; name: string; slug: string; type: EnvironmentType; color: string | null }) => {
    setDisplayedEnvironment(environment.id);
    setActiveContext((prev) => ({
      ...prev,
      environment,
    }));
    // The role can differ per environment: reload the whole context from the server.
    try {
      const res = await fetch('/api/session/context', { cache: 'no-store' });
      const data = res.ok ? await res.json() : null;
      if (data) showContext(data);
    } catch {
      // Keep the optimistic environment; the next navigation reloads the context.
    }
    // Server components read the active selection from the session.
    router.refresh();
  };

  // Show loading while checking auth or if no session (will redirect)
  if (isPending || !session) {
    return (
      <div className="flex h-screen items-center justify-center">
        <div className="animate-pulse text-muted-foreground">Loading...</div>
      </div>
    );
  }

  return (
    <TenantProvider
      initialTenant={activeContext.tenant ? {
        id: activeContext.tenant.id,
        name: activeContext.tenant.name,
        slug: activeContext.tenant.slug,
      } : null}
      initialEnvironment={activeContext.environment ? {
        id: activeContext.environment.id,
        name: activeContext.environment.name,
        slug: activeContext.environment.slug,
        type: activeContext.environment.type,
        color: activeContext.environment.color,
        isDefault: false,
      } : null}
    >
      <DocumentTitle />
      <ThemeSync />
      <EnvironmentChangedNotice
        displayed={
          activeContext.environment
            ? {
                environmentId: activeContext.environment.id,
                label: [activeContext.tenant?.name, activeContext.environment.name].filter(Boolean).join(' / '),
              }
            : null
        }
      />
      <div className="flex h-dvh">
        <a href="#main" className="sr-only focus:not-sr-only focus:fixed focus:left-2 focus:top-2 focus:z-[60] focus:rounded-md focus:bg-background focus:px-3 focus:py-2 focus:shadow">
          Skip to content
        </a>
        <Sidebar
          role={sessionContext?.role}
          isSuperAdmin={sessionContext?.user?.isSuperAdmin}
          collapsed={sidebarCollapsed}
          className="hidden lg:flex"
        />
        <MobileNav open={menuOpen} onOpenChange={setMenuOpen} role={sessionContext?.role ?? null} isSuperAdmin={sessionContext?.user?.isSuperAdmin === true} />
        <div className="flex min-w-0 flex-1 flex-col overflow-hidden">
          <DemoBanner visible={(session.user as { isDemoVisitor?: boolean }).isDemoVisitor === true} />
          <Header
            session={sessionContext}
            onTenantSwitch={handleTenantSwitch}
            onEnvironmentChange={handleEnvironmentChange}
            onSignOut={handleSignOut}
            onOpenMenu={() => setMenuOpen(true)}
            sidebarCollapsed={sidebarCollapsed}
            onToggleSidebar={toggleSidebar}
          />
          <SectionTrail />
          <main id="main" className="flex flex-1 flex-col overflow-y-auto overflow-x-hidden bg-muted/30 p-3 sm:p-4 lg:p-6">
            {/* The page takes the room there is, so that the footer is at the bottom of a short page too */}
            <div className="flex-1">
            <ViewerAccessProvider
              value={{
                role: activeContext.role,
                isSuperAdmin: sessionContext?.user?.isSuperAdmin === true,
                isDemoVisitor: (session.user as { isDemoVisitor?: boolean }).isDemoVisitor === true,
              }}
            >
              <ScopeRemount tenantId={activeContext.tenant?.id} environmentId={activeContext.environment?.id}>
                {children}
              </ScopeRemount>
            </ViewerAccessProvider>
            </div>
            <AppFooter />
          </main>
        </div>
      </div>
    </TenantProvider>
  );
}
