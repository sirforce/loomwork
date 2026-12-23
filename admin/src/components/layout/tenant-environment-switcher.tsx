'use client';

import { leaveEnvironment } from '@/lib/editing-presence';
import { useState, useEffect } from 'react';
import { Building2, ChevronDown, Check } from 'lucide-react';
import { cn } from '@/lib/utils';
import { Button } from '@/components/ui/button';
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from '@/components/ui/popover';
import {
  Command,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
} from '@/components/ui/command';

interface Tenant {
  id: string;
  name: string;
  slug: string;
  role: string;
}

interface Environment {
  id: string;
  name: string;
  slug: string;
  type: string;
  color: string | null;
  isDefault: boolean;
}

interface TenantEnvironmentSwitcherProps {
  activeTenantId?: string;
  activeTenantName?: string;
  activeEnvironmentId?: string;
  activeEnvironmentName?: string;
  activeEnvironmentType?: string;
  activeEnvironmentColor?: string | null;
}

export function TenantEnvironmentSwitcher({
  activeTenantId,
  activeTenantName,
  activeEnvironmentId,
  activeEnvironmentName,
  activeEnvironmentType,
  activeEnvironmentColor,
}: TenantEnvironmentSwitcherProps) {
  const [tenants, setTenants] = useState<Tenant[]>([]);
  const [environments, setEnvironments] = useState<Environment[]>([]);
  const [tenantOpen, setTenantOpen] = useState(false);
  const [envOpen, setEnvOpen] = useState(false);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    fetchTenants();
  }, []);

  useEffect(() => {
    if (activeTenantId) {
      fetchEnvironments(activeTenantId);
    }
  }, [activeTenantId]);

  async function fetchTenants() {
    try {
      const response = await fetch('/api/session/tenants');
      if (response.ok) {
        const data = await response.json();
        setTenants(data.tenants || []);
      }
    } catch (error) {
      console.error('Failed to fetch tenants:', error);
    } finally {
      setLoading(false);
    }
  }

  async function fetchEnvironments(tenantId: string) {
    try {
      const response = await fetch(`/api/tenants/${tenantId}/environments`);
      if (response.ok) {
        const data = await response.json();
        setEnvironments(data.environments || []);
      }
    } catch (error) {
      console.error('Failed to fetch environments:', error);
    }
  }

  async function switchTenant(tenantId: string) {
    try {
      // Whoever is present in an editor leaves while this environment can still be reached (spec 076)
      await leaveEnvironment();
      const response = await fetch('/api/session/switch', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ tenantId }),
      });

      if (response.ok) {
        window.location.reload();
      }
    } catch (error) {
      console.error('Failed to switch tenant:', error);
    }
  }

  async function switchEnvironment(environmentId: string) {
    try {
      // Whoever is present in an editor leaves while this environment can still be reached (spec 076)
      await leaveEnvironment();
      const response = await fetch('/api/session/switch', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          tenantId: activeTenantId,
          environmentId,
        }),
      });

      if (response.ok) {
        window.location.reload();
      }
    } catch (error) {
      console.error('Failed to switch environment:', error);
    }
  }

  function getEnvironmentColor(type: string, color: string | null) {
    if (color) return color;
    switch (type) {
      case 'DEVELOPMENT':
        return '#22c55e';
      case 'STAGING':
        return '#f59e0b';
      case 'PRODUCTION':
        return '#ef4444';
      default:
        return '#6b7280';
    }
  }

  if (loading) {
    return (
      <div className="flex items-center gap-2">
        <Button variant="outline" disabled className="gap-2">
          <Building2 className="h-4 w-4" />
          Loading...
        </Button>
      </div>
    );
  }

  return (
    <div className="flex items-center gap-2">
      {/* Tenant Switcher */}
      <Popover open={tenantOpen} onOpenChange={setTenantOpen}>
        <PopoverTrigger asChild>
          <Button variant="outline" className="gap-2">
            <Building2 className="h-4 w-4" />
            <span className="max-w-[150px] truncate">
              {activeTenantName || 'Select Tenant'}
            </span>
            <ChevronDown className="h-4 w-4" />
          </Button>
        </PopoverTrigger>
        <PopoverContent className="w-64 p-0" align="start">
          <Command>
            <CommandInput placeholder="Search tenants..." />
            <CommandList>
              <CommandEmpty>No tenants found.</CommandEmpty>
              <CommandGroup>
                {tenants.map((tenant) => (
                  <CommandItem
                    key={tenant.id}
                    value={tenant.name}
                    onSelect={() => {
                      switchTenant(tenant.id);
                      setTenantOpen(false);
                    }}
                    className="gap-2"
                  >
                    <Building2 className="h-4 w-4" />
                    <span className="flex-1 truncate">{tenant.name}</span>
                    {tenant.id === activeTenantId && (
                      <Check className="ml-auto h-4 w-4" />
                    )}
                  </CommandItem>
                ))}
              </CommandGroup>
            </CommandList>
          </Command>
        </PopoverContent>
      </Popover>

      {/* Environment Switcher */}
      {activeTenantId && (
        <Popover open={envOpen} onOpenChange={setEnvOpen}>
          <PopoverTrigger asChild>
            <Button
              variant="outline"
              className={cn(
                'gap-2',
                activeEnvironmentType === 'PRODUCTION' &&
                  'border-red-300 bg-red-50 dark:border-red-900 dark:bg-red-950'
              )}
            >
              <span
                className="w-2 h-2 rounded-full"
                style={{
                  backgroundColor: getEnvironmentColor(
                    activeEnvironmentType || 'DEVELOPMENT',
                    activeEnvironmentColor || null
                  ),
                }}
              />
              <span className="max-w-[120px] truncate">
                {activeEnvironmentName || 'Select Environment'}
              </span>
              <ChevronDown className="h-4 w-4" />
            </Button>
          </PopoverTrigger>
          <PopoverContent className="w-56 p-0" align="start">
            <Command>
              <CommandList>
                <CommandGroup>
                  {environments.map((env) => (
                    <CommandItem
                      key={env.id}
                      value={env.name}
                      onSelect={() => {
                        switchEnvironment(env.id);
                        setEnvOpen(false);
                      }}
                      className="gap-2"
                    >
                      <span
                        className="w-2 h-2 rounded-full"
                        style={{
                          backgroundColor: getEnvironmentColor(
                            env.type,
                            env.color
                          ),
                        }}
                      />
                      <span className="flex-1 truncate">{env.name}</span>
                      {env.id === activeEnvironmentId && (
                        <Check className="ml-auto h-4 w-4" />
                      )}
                    </CommandItem>
                  ))}
                </CommandGroup>
              </CommandList>
            </Command>
          </PopoverContent>
        </Popover>
      )}
    </div>
  );
}
