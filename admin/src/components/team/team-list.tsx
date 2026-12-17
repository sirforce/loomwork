'use client';

import { useState, useEffect } from 'react';
import { Avatar, AvatarFallback, AvatarImage } from '@/components/ui/avatar';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { InviteDialog } from './invite-dialog';
import { EditMemberDialog } from './edit-member-dialog';
import { announceInviteDelivery } from './invite-delivery';
import { Toaster } from '@/components/ui/toaster';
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

interface Invite {
  id: string;
  email: string;
  role: TenantRole;
  expiresAt: string;
  sender: {
    name: string | null;
    email: string;
  };
}

interface TeamListProps {
  tenantId: string;
  currentUserId: string;
  environments: Environment[];
  isAdmin: boolean;
}

export function TeamList({
  tenantId,
  currentUserId,
  environments,
  isAdmin,
}: TeamListProps) {
  const [members, setMembers] = useState<Member[]>([]);
  const [invites, setInvites] = useState<Invite[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [inviteOpen, setInviteOpen] = useState(false);
  const [editMember, setEditMember] = useState<Member | null>(null);

  async function fetchTeam() {
    try {
      const response = await fetch(`/api/tenants/${tenantId}/members`);
      if (!response.ok) {
        throw new Error('Failed to fetch team');
      }
      const data = await response.json();
      setMembers(data.members);
      setInvites(data.invites);
    } catch {
      setError('Failed to load team members');
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    fetchTeam();
  }, [tenantId]);

  async function handleResendInvite(inviteId: string) {
    try {
      const response = await fetch(
        `/api/tenants/${tenantId}/invites/${inviteId}/resend`,
        { method: 'POST' }
      );
      if (!response.ok) {
        throw new Error('Failed to resend invite');
      }
      const { invite } = await response.json();
      if (invite) announceInviteDelivery(invite);
      fetchTeam();
    } catch {
      setError('Failed to resend invite');
    }
  }

  async function handleCancelInvite(inviteId: string) {
    if (!confirm('Are you sure you want to cancel this invite?')) {
      return;
    }

    try {
      const response = await fetch(
        `/api/tenants/${tenantId}/invites/${inviteId}`,
        { method: 'DELETE' }
      );
      if (!response.ok) {
        throw new Error('Failed to cancel invite');
      }
      fetchTeam();
    } catch {
      setError('Failed to cancel invite');
    }
  }

  function getRoleColor(role: TenantRole) {
    switch (role) {
      case 'OWNER':
        return 'bg-purple-100 text-purple-800 dark:bg-purple-900 dark:text-purple-100';
      case 'ADMIN':
        return 'bg-blue-100 text-blue-800 dark:bg-blue-900 dark:text-blue-100';
      case 'EDITOR':
        return 'bg-green-100 text-green-800 dark:bg-green-900 dark:text-green-100';
      case 'VIEWER':
        return 'bg-gray-100 text-gray-800 dark:bg-gray-800 dark:text-gray-100';
      default:
        return '';
    }
  }

  function getInitials(name: string | null, email: string) {
    if (name) {
      return name
        .split(' ')
        .map((n) => n[0])
        .join('')
        .toUpperCase()
        .slice(0, 2);
    }
    return email[0].toUpperCase();
  }

  function formatEnvAccess(
    member: Member,
    environments: Environment[]
  ): string {
    if (member.role === 'OWNER') {
      return 'All environments: Owner';
    }

    const parts = environments.map((env) => {
      const override = member.environmentAccess.find(
        (ea) => ea.environmentId === env.id
      );
      const role = override ? override.role : member.role;
      return `${env.name}: ${role.charAt(0) + role.slice(1).toLowerCase()}`;
    });

    return parts.join(' | ');
  }

  function getDaysUntilExpiry(expiresAt: string): number {
    const now = new Date();
    const expiry = new Date(expiresAt);
    const diff = expiry.getTime() - now.getTime();
    return Math.ceil(diff / (1000 * 60 * 60 * 24));
  }

  if (loading) {
    return (
      <Card>
        <CardContent className="p-6">
          <div className="text-muted-foreground">Loading team...</div>
        </CardContent>
      </Card>
    );
  }

  return (
    <>
      <Toaster />
      <Card>
        <CardHeader className="flex flex-row items-center justify-between">
          <CardTitle>Team Members</CardTitle>
          {isAdmin && (
            <Button onClick={() => setInviteOpen(true)}>Invite Member</Button>
          )}
        </CardHeader>
        <CardContent className="space-y-4">
          {error && (
            <div className="text-sm text-destructive bg-destructive/10 p-3 rounded-md">
              {error}
            </div>
          )}

          {/* Active Members */}
          {members.map((member) => (
            <div
              key={member.id}
              className="flex items-center justify-between p-4 border rounded-lg"
            >
              <div className="flex items-center gap-4">
                <Avatar>
                  <AvatarImage src={member.user.image || undefined} />
                  <AvatarFallback>
                    {getInitials(member.user.name, member.user.email)}
                  </AvatarFallback>
                </Avatar>
                <div>
                  <div className="flex items-center gap-2">
                    <span className="font-medium">
                      {member.user.name || member.user.email}
                    </span>
                    {member.user.id === currentUserId && (
                      <span className="text-sm text-muted-foreground">
                        (you)
                      </span>
                    )}
                  </div>
                  <div className="text-sm text-muted-foreground">
                    {member.user.email}
                  </div>
                  <div className="text-xs text-muted-foreground mt-1">
                    {formatEnvAccess(member, environments)}
                  </div>
                </div>
              </div>
              <div className="flex items-center gap-2">
                <Badge className={getRoleColor(member.role)}>
                  {member.role}
                </Badge>
                {isAdmin && member.role !== 'OWNER' && (
                  <Button
                    variant="ghost"
                    size="sm"
                    onClick={() => setEditMember(member)}
                  >
                    Edit
                  </Button>
                )}
              </div>
            </div>
          ))}

          {/* Pending Invites */}
          {invites.map((invite) => (
            <div
              key={invite.id}
              className="flex items-center justify-between p-4 border rounded-lg border-dashed bg-muted/30"
            >
              <div className="flex items-center gap-4">
                <Avatar>
                  <AvatarFallback>{invite.email[0].toUpperCase()}</AvatarFallback>
                </Avatar>
                <div>
                  <div className="font-medium">{invite.email}</div>
                  <div className="text-sm text-muted-foreground">
                    Pending invite · Expires in {getDaysUntilExpiry(invite.expiresAt)}{' '}
                    days
                  </div>
                </div>
              </div>
              <div className="flex items-center gap-2">
                <Badge className={getRoleColor(invite.role)}>{invite.role}</Badge>
                {isAdmin && (
                  <>
                    <Button
                      variant="ghost"
                      size="sm"
                      onClick={() => handleResendInvite(invite.id)}
                    >
                      Resend
                    </Button>
                    <Button
                      variant="ghost"
                      size="sm"
                      onClick={() => handleCancelInvite(invite.id)}
                    >
                      Cancel
                    </Button>
                  </>
                )}
              </div>
            </div>
          ))}

          {members.length === 0 && invites.length === 0 && (
            <div className="text-center text-muted-foreground py-8">
              No team members yet
            </div>
          )}
        </CardContent>
      </Card>

      <InviteDialog
        open={inviteOpen}
        onOpenChange={setInviteOpen}
        tenantId={tenantId}
        environments={environments}
        onInviteSent={fetchTeam}
      />

      <EditMemberDialog
        open={!!editMember}
        onOpenChange={(open) => !open && setEditMember(null)}
        tenantId={tenantId}
        member={editMember}
        environments={environments}
        currentUserId={currentUserId}
        onMemberUpdated={fetchTeam}
        onMemberRemoved={fetchTeam}
      />
    </>
  );
}
