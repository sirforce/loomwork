'use client';

import { leaveEnvironment } from '@/lib/editing-presence';
import { useState, useEffect } from 'react';
import { Check, ChevronDown } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { confirmLeave } from '@/lib/theme/use-unsaved-guard';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { EnvironmentBadge } from './environment-badge';
import type { EnvironmentType } from '@/types';

interface Environment {
  id: string;
  name: string;
  slug: string;
  type: EnvironmentType;
  color: string | null;
}

interface EnvironmentPickerProps {
  currentEnvironment: Environment | null;
  tenantId: string | null;
  onEnvironmentChange: (environment: Environment) => void;
}

export function EnvironmentPicker({
  currentEnvironment,
  tenantId,
  onEnvironmentChange,
}: EnvironmentPickerProps) {
  const [environments, setEnvironments] = useState<Environment[]>([]);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    if (!tenantId) return;

    async function fetchEnvironments() {
      setLoading(true);
      try {
        const response = await fetch(`/api/tenants/${tenantId}/environments`);
        if (response.ok) {
          const data = await response.json();
          setEnvironments(data.environments || []);
        }
      } catch (error) {
        console.error('Failed to fetch environments:', error);
      } finally {
        setLoading(false);
      }
    }

    fetchEnvironments();
  }, [tenantId]);

  async function handleSelect(environment: Environment) {
    if (environment.id === currentEnvironment?.id) return;
    // A screen with unsaved changes starts over in the other environment
    if (!confirmLeave()) return;

    try {
      // Whoever is present in an editor leaves while this environment can still be reached (spec 076)
      await leaveEnvironment();
      const response = await fetch('/api/session/switch', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          tenantId,
          environmentId: environment.id,
        }),
      });

      if (response.ok) {
        onEnvironmentChange(environment);
      }
    } catch (error) {
      console.error('Failed to switch environment:', error);
    }
  }

  if (!currentEnvironment) {
    return null;
  }

  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button variant="ghost" className="flex items-center gap-2">
          <EnvironmentBadge
            name={currentEnvironment.name}
            type={currentEnvironment.type}
            color={currentEnvironment.color}
          />
          <ChevronDown className="h-4 w-4 text-muted-foreground" />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start" className="w-48">
        {loading ? (
          <div className="px-2 py-4 text-center text-sm text-muted-foreground">
            Loading...
          </div>
        ) : environments.length === 0 ? (
          <div className="px-2 py-4 text-center text-sm text-muted-foreground">
            No environments
          </div>
        ) : (
          environments.map((env) => (
            <DropdownMenuItem
              key={env.id}
              onClick={() => handleSelect(env)}
              className="flex items-center justify-between"
            >
              <EnvironmentBadge
                name={env.name}
                type={env.type}
                color={env.color}
              />
              {env.id === currentEnvironment.id && (
                <Check className="h-4 w-4" />
              )}
            </DropdownMenuItem>
          ))
        )}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
