'use client';

import { leaveEnvironment } from '@/lib/editing-presence';
import {
  createContext,
  useContext,
  useState,
  useEffect,
  useMemo,
  useCallback,
  type ReactNode,
} from 'react';

interface Tenant {
  id: string;
  name: string;
  slug: string;
}

interface Environment {
  id: string;
  name: string;
  slug: string;
  type: string;
  color: string | null;
  isDefault: boolean;
}

interface TenantContextValue {
  currentTenant: Tenant | null;
  currentEnvironment: Environment | null;
  tenants: Tenant[];
  environments: Environment[];
  loading: boolean;
  switchTenant: (tenantId: string) => Promise<void>;
  switchEnvironment: (environmentId: string) => Promise<void>;
  refresh: () => Promise<void>;
}

const TenantContext = createContext<TenantContextValue | null>(null);

interface TenantProviderProps {
  children: ReactNode;
  initialTenant?: Tenant | null;
  initialEnvironment?: Environment | null;
}

export function TenantProvider({
  children,
  initialTenant = null,
  initialEnvironment = null,
}: TenantProviderProps) {
  const [currentTenant, setCurrentTenant] = useState<Tenant | null>(initialTenant);
  const [currentEnvironment, setCurrentEnvironment] = useState<Environment | null>(
    initialEnvironment
  );
  const [tenants, setTenants] = useState<Tenant[]>([]);
  const [environments, setEnvironments] = useState<Environment[]>([]);
  const [loading, setLoading] = useState(true);

  const fetchTenants = useCallback(async () => {
    try {
      const response = await fetch('/api/session/tenants');
      if (response.ok) {
        const data = await response.json();
        setTenants(data.tenants || []);
      }
    } catch (error) {
      console.error('Failed to fetch tenants:', error);
    }
  }, []);

  const fetchEnvironments = useCallback(async (tenantId: string) => {
    try {
      const response = await fetch(`/api/tenants/${tenantId}/environments`);
      if (response.ok) {
        const data = await response.json();
        setEnvironments(data.environments || []);
      }
    } catch (error) {
      console.error('Failed to fetch environments:', error);
    }
  }, []);

  const fetchActiveSession = useCallback(async () => {
    try {
      const response = await fetch('/api/session/context');
      if (response.ok) {
        const data = await response.json();
        if (data.tenant) {
          setCurrentTenant(data.tenant);
        }
        if (data.environment) {
          setCurrentEnvironment({
            ...data.environment,
            isDefault: false,
          });
        }
      }
    } catch (error) {
      console.error('Failed to fetch active session:', error);
    }
  }, []);

  const refresh = useCallback(async () => {
    setLoading(true);
    await fetchActiveSession();
    await fetchTenants();
    if (currentTenant) {
      await fetchEnvironments(currentTenant.id);
    }
    setLoading(false);
  }, [fetchActiveSession, fetchTenants, fetchEnvironments, currentTenant]);

  // The layout owns the active tenant and environment (the header's pickers change them). What it passes is what
  // pages see, in the same render: these used to be copied once only, and then with one render's delay, so after a
  // switch pages kept the previous environment (the Backups page listed, and would have restored, its nightly
  // backups) or started loading its data. Keyed by value, because the layout builds a new object each render.
  const tenantKey = initialTenant ? `${initialTenant.id}:${initialTenant.name}:${initialTenant.slug}` : null;
  const environmentKey = initialEnvironment
    ? `${initialEnvironment.id}:${initialEnvironment.name}:${initialEnvironment.type}:${initialEnvironment.color ?? ''}`
    : null;
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const fromLayoutTenant = useMemo(() => initialTenant, [tenantKey]);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const fromLayoutEnvironment = useMemo(() => initialEnvironment, [environmentKey]);
  const activeTenant = fromLayoutTenant ?? currentTenant;
  const activeEnvironment = fromLayoutEnvironment ?? currentEnvironment;

  // Keep the state in step too, for the provider's own reads (the environment list of the tenant)
  useEffect(() => {
    if (fromLayoutTenant) setCurrentTenant(fromLayoutTenant);
  }, [fromLayoutTenant]);
  useEffect(() => {
    if (fromLayoutEnvironment) setCurrentEnvironment(fromLayoutEnvironment);
  }, [fromLayoutEnvironment]);

  useEffect(() => {
    async function initialize() {
      setLoading(true);
      await fetchActiveSession();
      await fetchTenants();
      setLoading(false);
    }
    initialize();
  }, [fetchActiveSession, fetchTenants]);

  useEffect(() => {
    if (currentTenant) {
      fetchEnvironments(currentTenant.id);
    }
  }, [currentTenant, fetchEnvironments]);

  const switchTenant = useCallback(async (tenantId: string) => {
    try {
      await leaveEnvironment();
      const response = await fetch('/api/session/switch', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ tenantId }),
      });

      if (response.ok) {
        const data = await response.json();
        setCurrentTenant(data.tenant);
        setCurrentEnvironment(data.environment);
        setEnvironments([]);
        // Environments will be fetched by the useEffect above
      }
    } catch (error) {
      console.error('Failed to switch tenant:', error);
    }
  }, []);

  const switchEnvironment = useCallback(
    async (environmentId: string) => {
      if (!currentTenant) return;

      try {
        await leaveEnvironment();
        const response = await fetch('/api/session/switch', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            tenantId: currentTenant.id,
            environmentId,
          }),
        });

        if (response.ok) {
          const data = await response.json();
          setCurrentEnvironment(data.environment);
        }
      } catch (error) {
        console.error('Failed to switch environment:', error);
      }
    },
    [currentTenant]
  );

  return (
    <TenantContext.Provider
      value={{
        currentTenant: activeTenant,
        currentEnvironment: activeEnvironment,
        tenants,
        environments,
        loading,
        switchTenant,
        switchEnvironment,
        refresh,
      }}
    >
      {children}
    </TenantContext.Provider>
  );
}

export function useTenant(): TenantContextValue {
  const context = useContext(TenantContext);
  if (!context) {
    throw new Error('useTenant must be used within a TenantProvider');
  }
  return context;
}

/** The tenant context, or null outside a TenantProvider (components that also render standalone). */
export function useOptionalTenant(): TenantContextValue | null {
  return useContext(TenantContext);
}
