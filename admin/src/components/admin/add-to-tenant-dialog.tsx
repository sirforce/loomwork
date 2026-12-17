'use client';

import { useState, useEffect } from 'react';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Label } from '@/components/ui/label';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { EnvironmentBadge } from '@/components/layout/environment-badge';
import type { TenantRole, EnvironmentType } from '@/types';

interface Tenant {
  id: string;
  name: string;
  slug: string;
}

interface Environment {
  id: string;
  name: string;
  slug: string;
  type: EnvironmentType;
  color: string | null;
}

interface AddToTenantDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  userId: string;
  existingTenantIds: string[];
  onSuccess: () => void;
}

const ROLES: TenantRole[] = ['VIEWER', 'EDITOR', 'ADMIN', 'OWNER'];

export function AddToTenantDialog({
  open,
  onOpenChange,
  userId,
  existingTenantIds,
  onSuccess,
}: AddToTenantDialogProps) {
  const [tenants, setTenants] = useState<Tenant[]>([]);
  const [environments, setEnvironments] = useState<Environment[]>([]);
  const [selectedTenantId, setSelectedTenantId] = useState<string>('');
  const [selectedRole, setSelectedRole] = useState<TenantRole>('EDITOR');
  const [environmentAccess, setEnvironmentAccess] = useState<
    Record<string, TenantRole | 'inherit'>
  >({});
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Fetch all tenants
  useEffect(() => {
    if (!open) return;

    async function fetchTenants() {
      try {
        const response = await fetch('/api/admin/tenants');
        if (response.ok) {
          const data = await response.json();
          // Filter out tenants the user is already a member of
          const available = (data.tenants || []).filter(
            (t: Tenant) => !existingTenantIds.includes(t.id)
          );
          setTenants(available);
        }
      } catch (error) {
        console.error('Failed to fetch tenants:', error);
      }
    }

    fetchTenants();
  }, [open, existingTenantIds]);

  // Fetch environments when tenant is selected
  useEffect(() => {
    if (!selectedTenantId) {
      setEnvironments([]);
      setEnvironmentAccess({});
      return;
    }

    async function fetchEnvironments() {
      try {
        const response = await fetch(
          `/api/tenants/${selectedTenantId}/environments`
        );
        if (response.ok) {
          const data = await response.json();
          setEnvironments(data.environments || []);
          // Initialize all to 'inherit'
          const initial: Record<string, TenantRole | 'inherit'> = {};
          (data.environments || []).forEach((env: Environment) => {
            initial[env.id] = 'inherit';
          });
          setEnvironmentAccess(initial);
        }
      } catch (error) {
        console.error('Failed to fetch environments:', error);
      }
    }

    fetchEnvironments();
  }, [selectedTenantId]);

  async function handleSubmit() {
    if (!selectedTenantId || !selectedRole) return;

    setLoading(true);
    setError(null);

    try {
      // Build environment access array (only non-inherit values)
      const envAccess = Object.entries(environmentAccess)
        .filter(([, role]) => role !== 'inherit')
        .map(([environmentId, role]) => ({
          environmentId,
          role: role as TenantRole,
        }));

      const response = await fetch(`/api/admin/users/${userId}/memberships`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          tenantId: selectedTenantId,
          role: selectedRole,
          environmentAccess: envAccess.length > 0 ? envAccess : undefined,
        }),
      });

      if (!response.ok) {
        const data = await response.json();
        throw new Error(data.error || 'Failed to add user to tenant');
      }

      onSuccess();
      onOpenChange(false);
      resetForm();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'An error occurred');
    } finally {
      setLoading(false);
    }
  }

  function resetForm() {
    setSelectedTenantId('');
    setSelectedRole('EDITOR');
    setEnvironments([]);
    setEnvironmentAccess({});
    setError(null);
  }

  function handleOpenChange(newOpen: boolean) {
    if (!newOpen) {
      resetForm();
    }
    onOpenChange(newOpen);
  }

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogContent className="max-w-lg">
        <DialogHeader>
          <DialogTitle>Add User to Tenant</DialogTitle>
          <DialogDescription>
            Select a tenant and role for this user
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-4 py-4">
          {error && (
            <div className="text-sm text-destructive bg-destructive/10 p-3 rounded-md">
              {error}
            </div>
          )}

          {/* Tenant Selection */}
          <div className="space-y-2">
            <Label>Tenant</Label>
            {tenants.length === 0 ? (
              <p className="text-sm text-muted-foreground">
                No available tenants. User is already a member of all tenants.
              </p>
            ) : (
              <Select
                value={selectedTenantId}
                onValueChange={setSelectedTenantId}
              >
                <SelectTrigger>
                  <SelectValue placeholder="Select a tenant" />
                </SelectTrigger>
                <SelectContent>
                  {tenants.map((tenant) => (
                    <SelectItem key={tenant.id} value={tenant.id}>
                      {tenant.name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            )}
          </div>

          {/* Role Selection */}
          <div className="space-y-2">
            <Label>Default Role</Label>
            <Select
              value={selectedRole}
              onValueChange={(v) => setSelectedRole(v as TenantRole)}
            >
              <SelectTrigger>
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {ROLES.map((role) => (
                  <SelectItem key={role} value={role}>
                    {role}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            <p className="text-xs text-muted-foreground">
              This is the default role across all environments
            </p>
          </div>

          {/* Per-Environment Access */}
          {environments.length > 0 && (
            <div className="space-y-2">
              <Label>Environment-Specific Roles (Optional)</Label>
              <p className="text-xs text-muted-foreground mb-2">
                Override the default role for specific environments
              </p>
              <div className="space-y-2 max-h-48 overflow-y-auto border rounded-md p-3">
                {environments.map((env) => (
                  <div
                    key={env.id}
                    className="flex items-center justify-between gap-4"
                  >
                    <EnvironmentBadge
                      name={env.name}
                      type={env.type}
                      color={env.color}
                    />
                    <Select
                      value={environmentAccess[env.id] || 'inherit'}
                      onValueChange={(value) =>
                        setEnvironmentAccess((prev) => ({
                          ...prev,
                          [env.id]: value as TenantRole | 'inherit',
                        }))
                      }
                    >
                      <SelectTrigger className="w-32">
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="inherit">Inherit</SelectItem>
                        {ROLES.map((role) => (
                          <SelectItem key={role} value={role}>
                            {role}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>

        <DialogFooter>
          <Button variant="outline" onClick={() => handleOpenChange(false)}>
            Cancel
          </Button>
          <Button
            onClick={handleSubmit}
            disabled={loading || !selectedTenantId}
          >
            {loading ? 'Adding...' : 'Add to Tenant'}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
