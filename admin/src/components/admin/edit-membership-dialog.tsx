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

interface Environment {
  id: string;
  name: string;
  slug: string;
  type: EnvironmentType;
  color: string | null;
}

interface EnvironmentAccess {
  id: string;
  environmentId: string;
  role: TenantRole;
  environment: Environment;
}

interface Membership {
  id: string;
  role: TenantRole;
  tenant: {
    id: string;
    name: string;
    slug: string;
  };
  environmentAccess: EnvironmentAccess[];
}

interface EditMembershipDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  userId: string;
  membership: Membership;
  onSuccess: () => void;
}

const ROLES: TenantRole[] = ['VIEWER', 'EDITOR', 'ADMIN', 'OWNER'];

export function EditMembershipDialog({
  open,
  onOpenChange,
  userId,
  membership,
  onSuccess,
}: EditMembershipDialogProps) {
  const [environments, setEnvironments] = useState<Environment[]>([]);
  const [selectedRole, setSelectedRole] = useState<TenantRole>(membership.role);
  const [environmentAccess, setEnvironmentAccess] = useState<
    Record<string, TenantRole | 'inherit'>
  >({});
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Fetch environments for this tenant
  useEffect(() => {
    if (!open) return;

    async function fetchEnvironments() {
      try {
        const response = await fetch(
          `/api/tenants/${membership.tenant.id}/environments`
        );
        if (response.ok) {
          const data = await response.json();
          setEnvironments(data.environments || []);

          // Initialize with current access
          const initial: Record<string, TenantRole | 'inherit'> = {};
          (data.environments || []).forEach((env: Environment) => {
            const existing = membership.environmentAccess.find(
              (ea) => ea.environmentId === env.id
            );
            initial[env.id] = existing ? existing.role : 'inherit';
          });
          setEnvironmentAccess(initial);
        }
      } catch (error) {
        console.error('Failed to fetch environments:', error);
      }
    }

    fetchEnvironments();
    setSelectedRole(membership.role);
  }, [open, membership]);

  async function handleSubmit() {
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

      const response = await fetch(
        `/api/admin/users/${userId}/memberships/${membership.id}`,
        {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            role: selectedRole,
            environmentAccess: envAccess,
          }),
        }
      );

      if (!response.ok) {
        const data = await response.json();
        throw new Error(data.error || 'Failed to update membership');
      }

      onSuccess();
      onOpenChange(false);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'An error occurred');
    } finally {
      setLoading(false);
    }
  }

  const isOwner = membership.role === 'OWNER';

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-lg">
        <DialogHeader>
          <DialogTitle>Edit Membership</DialogTitle>
          <DialogDescription>
            Update role and environment access for {membership.tenant.name}
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-4 py-4">
          {error && (
            <div className="text-sm text-destructive bg-destructive/10 p-3 rounded-md">
              {error}
            </div>
          )}

          {/* Role Selection */}
          <div className="space-y-2">
            <Label>Default Role</Label>
            <Select
              value={selectedRole}
              onValueChange={(v) => setSelectedRole(v as TenantRole)}
              disabled={isOwner}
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
            {isOwner && (
              <p className="text-xs text-muted-foreground">
                Cannot change the owner role. Transfer ownership first.
              </p>
            )}
          </div>

          {/* Per-Environment Access */}
          {environments.length > 0 && (
            <div className="space-y-2">
              <Label>Environment-Specific Roles</Label>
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
          <Button variant="outline" onClick={() => onOpenChange(false)}>
            Cancel
          </Button>
          <Button onClick={handleSubmit} disabled={loading}>
            {loading ? 'Saving...' : 'Save Changes'}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
