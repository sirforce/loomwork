'use client';

import { useState, useEffect } from 'react';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { Label } from '@/components/ui/label';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { EnvironmentBadge } from '@/components/layout/environment-badge';
import type { TenantRole } from '@prisma/client';

interface Environment {
  id: string;
  name: string;
  slug: string;
  type: string;
  color: string | null;
}

interface Member {
  id: string;
  role: TenantRole;
  user: {
    id: string;
    email: string;
    name: string | null;
    image: string | null;
  };
  environmentAccess: {
    environmentId: string;
    role: TenantRole;
  }[];
}

interface EditMemberDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  tenantId: string;
  member: Member | null;
  environments: Environment[];
  currentUserId: string;
  onMemberUpdated?: () => void;
  onMemberRemoved?: () => void;
}

type EnvironmentRole = TenantRole | 'NONE';

export function EditMemberDialog({
  open,
  onOpenChange,
  tenantId,
  member,
  environments,
  currentUserId,
  onMemberUpdated,
  onMemberRemoved,
}: EditMemberDialogProps) {
  const [role, setRole] = useState<TenantRole>('EDITOR');
  const [envRoles, setEnvRoles] = useState<Record<string, EnvironmentRole>>({});
  const [saving, setSaving] = useState(false);
  const [removing, setRemoving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Reset form when member changes
  useEffect(() => {
    if (member) {
      setRole(member.role);
      const envAccess: Record<string, EnvironmentRole> = {};
      member.environmentAccess.forEach((ea) => {
        envAccess[ea.environmentId] = ea.role;
      });
      setEnvRoles(envAccess);
    }
  }, [member]);

  if (!member) return null;

  const isOwner = member.role === 'OWNER';
  const isSelf = member.user.id === currentUserId;

  async function handleSave() {
    if (!member) return;

    setSaving(true);
    setError(null);

    try {
      // Build environment access array
      const environmentAccess = Object.entries(envRoles)
        .filter(([, envRole]) => envRole !== 'NONE')
        .map(([environmentId, envRole]) => ({
          environmentId,
          role: envRole as TenantRole,
        }));

      const response = await fetch(
        `/api/tenants/${tenantId}/members/${member.id}`,
        {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            role,
            environmentAccess,
          }),
        }
      );

      if (!response.ok) {
        const data = await response.json();
        setError(data.error || 'Failed to update member');
        return;
      }

      onOpenChange(false);
      onMemberUpdated?.();
    } catch {
      setError('Failed to update member');
    } finally {
      setSaving(false);
    }
  }

  async function handleRemove() {
    if (!member) return;

    if (!confirm('Are you sure you want to remove this member from the team?')) {
      return;
    }

    setRemoving(true);
    setError(null);

    try {
      const response = await fetch(
        `/api/tenants/${tenantId}/members/${member.id}`,
        {
          method: 'DELETE',
        }
      );

      if (!response.ok) {
        const data = await response.json();
        setError(data.error || 'Failed to remove member');
        return;
      }

      onOpenChange(false);
      onMemberRemoved?.();
    } catch {
      setError('Failed to remove member');
    } finally {
      setRemoving(false);
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Edit Member</DialogTitle>
          <DialogDescription>
            {member.user.name || member.user.email}
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-4">
          {error && (
            <div className="text-sm text-destructive bg-destructive/10 p-3 rounded-md">
              {error}
            </div>
          )}

          <div className="space-y-2">
            <Label>Role</Label>
            <Select
              value={role}
              onValueChange={(v) => setRole(v as TenantRole)}
              disabled={isOwner}
            >
              <SelectTrigger>
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="OWNER" disabled>
                  Owner
                </SelectItem>
                <SelectItem value="ADMIN">Admin</SelectItem>
                <SelectItem value="EDITOR">Editor</SelectItem>
                <SelectItem value="VIEWER">Viewer</SelectItem>
              </SelectContent>
            </Select>
            {isOwner && (
              <p className="text-sm text-muted-foreground">
                Owner role cannot be changed
              </p>
            )}
          </div>

          {environments.length > 0 && !isOwner && (
            <div className="space-y-2">
              <Label>Environment Permissions</Label>
              <div className="mt-2 space-y-2">
                {environments.map((env) => (
                  <div
                    key={env.id}
                    className="flex items-center justify-between"
                  >
                    <div className="flex items-center gap-2">
                      <EnvironmentBadge
                        type={env.type as 'DEVELOPMENT' | 'STAGING' | 'PRODUCTION'}
                        name={env.name}
                      />
                    </div>
                    <Select
                      value={envRoles[env.id] || role}
                      onValueChange={(v) =>
                        setEnvRoles({ ...envRoles, [env.id]: v as EnvironmentRole })
                      }
                    >
                      <SelectTrigger className="w-32">
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="ADMIN">Admin</SelectItem>
                        <SelectItem value="EDITOR">Editor</SelectItem>
                        <SelectItem value="VIEWER">Viewer</SelectItem>
                        <SelectItem value="NONE">No Access</SelectItem>
                      </SelectContent>
                    </Select>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>

        <DialogFooter>
          {!isOwner && !isSelf && (
            <Button
              variant="destructive"
              onClick={handleRemove}
              disabled={removing}
              className="mr-auto"
            >
              {removing ? 'Removing...' : 'Remove from Team'}
            </Button>
          )}
          <Button variant="outline" onClick={() => onOpenChange(false)}>
            Cancel
          </Button>
          <Button onClick={handleSave} disabled={saving || isOwner}>
            {saving ? 'Saving...' : 'Save Changes'}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
