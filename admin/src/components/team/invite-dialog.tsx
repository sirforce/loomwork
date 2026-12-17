'use client';

import { useState } from 'react';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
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
import { announceInviteDelivery } from './invite-delivery';

interface Environment {
  id: string;
  name: string;
  slug: string;
  type: string;
  color: string | null;
}

interface InviteDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  tenantId: string;
  environments: Environment[];
  onInviteSent?: () => void;
}

type EnvironmentRole = TenantRole | 'NONE';

export function InviteDialog({
  open,
  onOpenChange,
  tenantId,
  environments,
  onInviteSent,
}: InviteDialogProps) {
  const [email, setEmail] = useState('');
  const [role, setRole] = useState<TenantRole>('EDITOR');
  const [envRoles, setEnvRoles] = useState<Record<string, EnvironmentRole>>({});
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function handleInvite() {
    if (!email) {
      setError('Email is required');
      return;
    }

    setSending(true);
    setError(null);

    try {
      // Build environment access array
      const environmentAccess = Object.entries(envRoles)
        .filter(([, envRole]) => envRole !== 'NONE' && envRole !== role)
        .map(([environmentId, envRole]) => ({
          environmentId,
          role: envRole as TenantRole,
        }));

      const response = await fetch(`/api/tenants/${tenantId}/invites`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          email,
          role,
          environmentAccess: environmentAccess.length > 0 ? environmentAccess : undefined,
        }),
      });

      if (!response.ok) {
        const data = await response.json();
        setError(data.error || 'Failed to send invite');
        return;
      }

      const { invite } = await response.json();
      if (invite) announceInviteDelivery(invite);

      // Reset form and close
      setEmail('');
      setRole('EDITOR');
      setEnvRoles({});
      onOpenChange(false);
      onInviteSent?.();
    } catch {
      setError('Failed to send invite');
    } finally {
      setSending(false);
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Invite Team Member</DialogTitle>
          <DialogDescription>
            Send an invitation to join your team
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-4">
          {error && (
            <div className="text-sm text-destructive bg-destructive/10 p-3 rounded-md">
              {error}
            </div>
          )}

          <div className="space-y-2">
            <Label htmlFor="email">Email Address</Label>
            <Input
              id="email"
              type="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="colleague@company.com"
            />
          </div>

          <div className="space-y-2">
            <Label>Default Role</Label>
            <Select value={role} onValueChange={(v) => setRole(v as TenantRole)}>
              <SelectTrigger>
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="ADMIN">Admin</SelectItem>
                <SelectItem value="EDITOR">Editor</SelectItem>
                <SelectItem value="VIEWER">Viewer</SelectItem>
              </SelectContent>
            </Select>
            <p className="text-sm text-muted-foreground">
              Applied to all environments unless overridden below
            </p>
          </div>

          {environments.length > 0 && (
            <div className="space-y-2">
              <Label>Environment Permissions (Optional)</Label>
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
          <Button variant="outline" onClick={() => onOpenChange(false)}>
            Cancel
          </Button>
          <Button onClick={handleInvite} disabled={sending}>
            {sending ? 'Sending...' : 'Send Invite'}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
