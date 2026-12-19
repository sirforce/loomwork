'use client';

import { useState, useEffect, useCallback } from 'react';
import { useRouter, useParams } from 'next/navigation';
import Link from 'next/link';
import {
  ArrowLeft,
  Building2,
  Shield,
  Plus,
  Pencil,
  Trash2,
  Mail,
  Calendar,
  CheckCircle2,
  XCircle,
} from 'lucide-react';
import { Avatar, AvatarFallback, AvatarImage } from '@/components/ui/avatar';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { AddToTenantDialog } from '@/components/admin/add-to-tenant-dialog';
import { EditMembershipDialog } from '@/components/admin/edit-membership-dialog';
import { EnvironmentBadge } from '@/components/layout/environment-badge';
import type { TenantRole, EnvironmentType } from '@/types';
import { ResetTwoFactor } from '@/components/auth/reset-two-factor';

interface EnvironmentAccess {
  id: string;
  environmentId: string;
  role: TenantRole;
  environment: {
    id: string;
    name: string;
    slug: string;
    type: EnvironmentType;
    color: string | null;
  };
}

interface Membership {
  id: string;
  role: TenantRole;
  createdAt: string;
  tenant: {
    id: string;
    name: string;
    slug: string;
  };
  environmentAccess: EnvironmentAccess[];
}

interface User {
  id: string;
  email: string;
  name: string | null;
  image: string | null;
  isSuperAdmin: boolean;
  isActive: boolean;
  emailVerified: boolean;
  createdAt: string;
  updatedAt: string;
  memberships: Membership[];
}

export default function UserDetailPage() {
  const router = useRouter();
  const params = useParams();
  const userId = params.id as string;

  const [user, setUser] = useState<User | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [addDialogOpen, setAddDialogOpen] = useState(false);
  const [editMembership, setEditMembership] = useState<Membership | null>(null);

  const fetchUser = useCallback(async () => {
    try {
      const response = await fetch(`/api/admin/users/${userId}`);
      if (response.status === 403) {
        router.push('/dashboard');
        return;
      }
      if (response.status === 404) {
        setError('User not found');
        return;
      }
      if (!response.ok) {
        throw new Error('Failed to fetch user');
      }
      const data = await response.json();
      setUser(data.user);
    } catch {
      setError('Failed to load user');
    } finally {
      setLoading(false);
    }
  }, [userId, router]);

  useEffect(() => {
    fetchUser();
  }, [fetchUser]);

  async function handleRemoveMembership(membershipId: string) {
    if (!confirm('Are you sure you want to remove this user from the tenant?')) {
      return;
    }

    try {
      const response = await fetch(
        `/api/admin/users/${userId}/memberships/${membershipId}`,
        { method: 'DELETE' }
      );

      if (!response.ok) {
        const data = await response.json();
        setError(data.error || 'Failed to remove membership');
        return;
      }

      fetchUser();
    } catch {
      setError('Failed to remove membership');
    }
  }

  async function handleToggleSuperAdmin() {
    if (!user) return;

    const action = user.isSuperAdmin ? 'revoke' : 'grant';
    if (
      !confirm(
        `Are you sure you want to ${action} super admin status for this user?`
      )
    ) {
      return;
    }

    try {
      const response = await fetch(`/api/admin/users/${userId}/super-admin`, {
        method: user.isSuperAdmin ? 'DELETE' : 'POST',
      });

      if (!response.ok) {
        const data = await response.json();
        setError(data.error || `Failed to ${action} super admin`);
        return;
      }

      fetchUser();
    } catch {
      setError(`Failed to ${action} super admin`);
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

  function getRoleBadgeVariant(role: TenantRole) {
    switch (role) {
      case 'OWNER':
        return 'default';
      case 'ADMIN':
        return 'secondary';
      case 'EDITOR':
        return 'outline';
      default:
        return 'outline';
    }
  }

  if (loading) {
    return (
      <div className="container mx-auto py-8">
        <div className="text-muted-foreground">Loading user...</div>
      </div>
    );
  }

  if (error && !user) {
    return (
      <div className="container mx-auto py-8">
        <div className="text-destructive">{error}</div>
        <Button variant="outline" className="mt-4" onClick={() => router.back()}>
          Go Back
        </Button>
      </div>
    );
  }

  if (!user) {
    return null;
  }

  return (
    <div className="container mx-auto py-8">
      {/* Header */}
      <div className="mb-8">
        <Link
          href="/admin/users"
          className="inline-flex items-center gap-2 text-sm text-muted-foreground hover:text-foreground mb-4"
        >
          <ArrowLeft className="h-4 w-4" />
          Back to All Users
        </Link>

        <div className="flex items-start justify-between">
          <div className="flex items-center gap-4">
            <Avatar className="h-16 w-16">
              <AvatarImage src={user.image || undefined} />
              <AvatarFallback className="text-xl">
                {getInitials(user.name, user.email)}
              </AvatarFallback>
            </Avatar>
            <div>
              <h1 className="text-2xl font-bold">{user.name || 'Unnamed User'}</h1>
              <div className="flex items-center gap-2 text-muted-foreground">
                <Mail className="h-4 w-4" />
                {user.email}
              </div>
              <div className="flex items-center gap-2 mt-2">
                {user.isSuperAdmin && (
                  <Badge variant="default" className="gap-1">
                    <Shield className="h-3 w-3" />
                    Super Admin
                  </Badge>
                )}
                {user.emailVerified ? (
                  <Badge variant="outline" className="gap-1 text-green-600">
                    <CheckCircle2 className="h-3 w-3" />
                    Verified
                  </Badge>
                ) : (
                  <Badge variant="outline" className="gap-1 text-yellow-600">
                    <XCircle className="h-3 w-3" />
                    Unverified
                  </Badge>
                )}
                {!user.isActive && (
                  <Badge variant="destructive">Inactive</Badge>
                )}
              </div>
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-end gap-2">
            <ResetTwoFactor userId={userId} email={user.email} />
            <Button
              variant={user.isSuperAdmin ? 'outline' : 'default'}
              onClick={handleToggleSuperAdmin}
            >
              {user.isSuperAdmin ? 'Revoke Super Admin' : 'Grant Super Admin'}
            </Button>
          </div>
        </div>
      </div>

      {error && (
        <div className="text-sm text-destructive bg-destructive/10 p-3 rounded-md mb-6">
          {error}
          <Button
            variant="ghost"
            size="sm"
            className="ml-2"
            onClick={() => setError(null)}
          >
            Dismiss
          </Button>
        </div>
      )}

      {/* User Info Card */}
      <div className="grid gap-6 md:grid-cols-3 mb-8">
        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="text-sm font-medium text-muted-foreground">
              Member Since
            </CardTitle>
          </CardHeader>
          <CardContent>
            <div className="flex items-center gap-2">
              <Calendar className="h-4 w-4 text-muted-foreground" />
              {new Date(user.createdAt).toLocaleDateString()}
            </div>
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="text-sm font-medium text-muted-foreground">
              Tenant Memberships
            </CardTitle>
          </CardHeader>
          <CardContent>
            <div className="flex items-center gap-2">
              <Building2 className="h-4 w-4 text-muted-foreground" />
              {user.memberships.length} tenant{user.memberships.length !== 1 ? 's' : ''}
            </div>
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="text-sm font-medium text-muted-foreground">
              Last Updated
            </CardTitle>
          </CardHeader>
          <CardContent>
            <div className="text-sm">
              {new Date(user.updatedAt).toLocaleString()}
            </div>
          </CardContent>
        </Card>
      </div>

      {/* Tenant Memberships */}
      <Card>
        <CardHeader className="flex flex-row items-center justify-between">
          <div>
            <CardTitle>Tenant Memberships</CardTitle>
            <CardDescription>
              Manage which tenants this user has access to and their roles
            </CardDescription>
          </div>
          <Button onClick={() => setAddDialogOpen(true)}>
            <Plus className="h-4 w-4 mr-2" />
            Add to Tenant
          </Button>
        </CardHeader>
        <CardContent>
          {user.memberships.length === 0 ? (
            <div className="text-center text-muted-foreground py-8">
              This user is not a member of any tenants.
            </div>
          ) : (
            <div className="space-y-4">
              {user.memberships.map((membership) => (
                <div
                  key={membership.id}
                  className="border rounded-lg p-4"
                >
                  <div className="flex items-start justify-between">
                    <div>
                      <div className="flex items-center gap-3">
                        <h3 className="font-medium">{membership.tenant.name}</h3>
                        <Badge variant={getRoleBadgeVariant(membership.role)}>
                          {membership.role}
                        </Badge>
                      </div>
                      <p className="text-sm text-muted-foreground mt-1">
                        Slug: {membership.tenant.slug}
                      </p>

                      {/* Environment Access */}
                      {membership.environmentAccess.length > 0 && (
                        <div className="mt-3">
                          <p className="text-sm font-medium text-muted-foreground mb-2">
                            Environment Overrides:
                          </p>
                          <div className="flex flex-wrap gap-2">
                            {membership.environmentAccess.map((ea) => (
                              <div
                                key={ea.id}
                                className="flex items-center gap-2 text-sm bg-muted px-2 py-1 rounded"
                              >
                                <EnvironmentBadge
                                  name={ea.environment.name}
                                  type={ea.environment.type}
                                  color={ea.environment.color}
                                />
                                <span className="text-muted-foreground">→</span>
                                <Badge variant="outline" className="text-xs">
                                  {ea.role}
                                </Badge>
                              </div>
                            ))}
                          </div>
                        </div>
                      )}

                      <p className="text-xs text-muted-foreground mt-3">
                        Added {new Date(membership.createdAt).toLocaleDateString()}
                      </p>
                    </div>

                    <div className="flex items-center gap-2">
                      <Button
                        variant="ghost"
                        size="sm"
                        onClick={() => setEditMembership(membership)}
                      >
                        <Pencil className="h-4 w-4" />
                      </Button>
                      {membership.role !== 'OWNER' && (
                        <Button
                          variant="ghost"
                          size="sm"
                          onClick={() => handleRemoveMembership(membership.id)}
                        >
                          <Trash2 className="h-4 w-4 text-destructive" />
                        </Button>
                      )}
                    </div>
                  </div>
                </div>
              ))}
            </div>
          )}
        </CardContent>
      </Card>

      {/* Add to Tenant Dialog */}
      <AddToTenantDialog
        open={addDialogOpen}
        onOpenChange={setAddDialogOpen}
        userId={userId}
        existingTenantIds={user.memberships.map((m) => m.tenant.id)}
        onSuccess={fetchUser}
      />

      {/* Edit Membership Dialog */}
      {editMembership && (
        <EditMembershipDialog
          open={!!editMembership}
          onOpenChange={(open) => !open && setEditMembership(null)}
          userId={userId}
          membership={editMembership}
          onSuccess={fetchUser}
        />
      )}
    </div>
  );
}
