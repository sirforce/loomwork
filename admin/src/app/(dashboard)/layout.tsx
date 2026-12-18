'use client';

import { useCallback, useEffect, useState, useRef } from 'react';
import { usePathname, useRouter } from 'next/navigation';
import { useSession, signOut } from '@/lib/auth-client';
import { Sidebar } from '@/components/layout/sidebar';
import { Header } from '@/components/layout/header';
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
      <div className="flex h-screen">
        <Sidebar
          role={sessionContext?.role}
          isSuperAdmin={sessionContext?.user?.isSuperAdmin}
        />
        <div className="flex flex-1 flex-col overflow-hidden">
          <DemoBanner visible={(session.user as { isDemoVisitor?: boolean }).isDemoVisitor === true} />
          <Header
            session={sessionContext}
            onTenantSwitch={handleTenantSwitch}
            onEnvironmentChange={handleEnvironmentChange}
            onSignOut={handleSignOut}
          />
          <main className="flex-1 overflow-y-auto bg-muted/30 p-6">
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
          </main>
        </div>
      </div>
    </TenantProvider>
  );
}
