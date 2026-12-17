'use client';

import { useState, useEffect } from 'react';
import { useParams, useRouter } from 'next/navigation';
import { ArrowLeft, Building2, Trash2, Plus } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Badge } from '@/components/ui/badge';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { DeleteConfirmDialog } from '@/components/shared/delete-confirm-dialog';
import { CreateEnvironmentDialog } from '@/components/environment/create-environment-dialog';

interface Environment {
  id: string;
  name: string;
  slug: string;
  type: string;
  color: string | null;
  isDefault: boolean;
}

interface Owner {
  id: string;
  email: string;
  name: string | null;
}

interface Tenant {
  id: string;
  name: string;
  slug: string;
  description: string | null;
  logo: string | null;
  createdAt: string;
  environments: Environment[];
  memberCount: number;
  owner: Owner | null;
}

interface Stats {
  members: number;
  environments: number;
  apiKeys: number;
  pendingInvites: number;
}

export default function TenantDetailPage() {
  const params = useParams();
  const router = useRouter();
  const [tenant, setTenant] = useState<Tenant | null>(null);
  const [stats, setStats] = useState<Stats | null>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [deleteOpen, setDeleteOpen] = useState(false);
  const [createEnvOpen, setCreateEnvOpen] = useState(false);

  // Edit state
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');

  async function fetchTenant() {
    try {
      const [tenantRes, statsRes] = await Promise.all([
        fetch(`/api/admin/tenants/${params.id}`),
        fetch(`/api/admin/tenants/${params.id}/stats`),
      ]);

      if (tenantRes.status === 403) {
        router.push('/dashboard');
        return;
      }

      if (!tenantRes.ok) {
        throw new Error('Failed to fetch tenant');
      }

      const tenantData = await tenantRes.json();
      setTenant(tenantData.tenant);
      setName(tenantData.tenant.name);
      setDescription(tenantData.tenant.description || '');

      if (statsRes.ok) {
        const statsData = await statsRes.json();
        setStats(statsData.stats);
      }
    } catch {
      setError('Failed to load tenant');
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    fetchTenant();
  }, [params.id]);

  async function handleSave() {
    if (!tenant) return;

    setSaving(true);
    setError(null);

    try {
      const response = await fetch(`/api/admin/tenants/${tenant.id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name,
          description: description || null,
        }),
      });

      if (!response.ok) {
        const data = await response.json();
        setError(data.error || 'Failed to update tenant');
        return;
      }

      fetchTenant();
    } catch {
      setError('Failed to update tenant');
    } finally {
      setSaving(false);
    }
  }

  async function handleDelete() {
    if (!tenant) return;

    try {
      const response = await fetch(`/api/admin/tenants/${tenant.id}`, {
        method: 'DELETE',
      });

      if (!response.ok) {
        const data = await response.json();
        setError(data.error || 'Failed to delete tenant');
        return;
      }

      router.push('/admin/tenants');
    } catch {
      setError('Failed to delete tenant');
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
      <div className="container mx-auto py-8">
        <div className="text-muted-foreground">Loading tenant...</div>
      </div>
    );
  }

  if (!tenant) {
    return (
      <div className="container mx-auto py-8">
        <div className="text-destructive">Tenant not found</div>
      </div>
    );
  }

  return (
    <div className="container mx-auto py-8">
      <div className="mb-6">
        <Button
          variant="ghost"
          size="sm"
          onClick={() => router.push('/admin/tenants')}
          className="mb-4"
        >
          <ArrowLeft className="h-4 w-4 mr-2" />
          Back to Tenants
        </Button>

        <div className="flex items-center justify-between">
          <div className="flex items-center gap-3">
            <Building2 className="h-8 w-8 text-muted-foreground" />
            <div>
              <h1 className="text-2xl font-bold">{tenant.name}</h1>
              <p className="text-muted-foreground">
                {tenant.slug} · Created{' '}
                {new Date(tenant.createdAt).toLocaleDateString()}
              </p>
            </div>
          </div>
          <Button
            variant="destructive"
            onClick={() => setDeleteOpen(true)}
          >
            <Trash2 className="h-4 w-4 mr-2" />
            Delete
          </Button>
        </div>
      </div>

      {error && (
        <div className="text-sm text-destructive bg-destructive/10 p-3 rounded-md mb-6">
          {error}
        </div>
      )}

      <Tabs defaultValue="overview" className="space-y-4">
        <TabsList>
          <TabsTrigger value="overview">Overview</TabsTrigger>
          <TabsTrigger value="environments">Environments</TabsTrigger>
          <TabsTrigger value="settings">Settings</TabsTrigger>
        </TabsList>

        <TabsContent value="overview">
          <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-4">
            <Card>
              <CardHeader className="pb-2">
                <CardTitle className="text-sm font-medium text-muted-foreground">
                  Members
                </CardTitle>
              </CardHeader>
              <CardContent>
                <div className="text-2xl font-bold">{stats?.members || 0}</div>
              </CardContent>
            </Card>
            <Card>
              <CardHeader className="pb-2">
                <CardTitle className="text-sm font-medium text-muted-foreground">
                  Environments
                </CardTitle>
              </CardHeader>
              <CardContent>
                <div className="text-2xl font-bold">
                  {stats?.environments || 0}
                </div>
              </CardContent>
            </Card>
            <Card>
              <CardHeader className="pb-2">
                <CardTitle className="text-sm font-medium text-muted-foreground">
                  API Keys
                </CardTitle>
              </CardHeader>
              <CardContent>
                <div className="text-2xl font-bold">{stats?.apiKeys || 0}</div>
              </CardContent>
            </Card>
            <Card>
              <CardHeader className="pb-2">
                <CardTitle className="text-sm font-medium text-muted-foreground">
                  Pending Invites
                </CardTitle>
              </CardHeader>
              <CardContent>
                <div className="text-2xl font-bold">
                  {stats?.pendingInvites || 0}
                </div>
              </CardContent>
            </Card>
          </div>

          {tenant.owner && (
            <Card className="mt-4">
              <CardHeader>
                <CardTitle>Owner</CardTitle>
              </CardHeader>
              <CardContent>
                <div>
                  <span className="font-medium">
                    {tenant.owner.name || 'Unnamed'}
                  </span>
                  <span className="text-muted-foreground ml-2">
                    ({tenant.owner.email})
                  </span>
                </div>
              </CardContent>
            </Card>
          )}
        </TabsContent>

        <TabsContent value="environments">
          <Card>
            <CardHeader className="flex flex-row items-center justify-between">
              <CardTitle>Environments</CardTitle>
              <Button onClick={() => setCreateEnvOpen(true)}>
                <Plus className="h-4 w-4 mr-2" />
                Create Environment
              </Button>
            </CardHeader>
            <CardContent className="space-y-4">
              {tenant.environments.map((env) => (
                <div
                  key={env.id}
                  className="flex items-center justify-between p-4 border rounded-lg hover:bg-muted/50 cursor-pointer"
                  onClick={() => router.push(`/settings/environments/${env.id}`)}
                >
                  <div className="flex items-center gap-3">
                    <div
                      className="w-3 h-3 rounded-full"
                      style={{
                        backgroundColor: getEnvironmentColor(env.type, env.color),
                      }}
                    />
                    <div>
                      <div className="font-medium">{env.name}</div>
                      <div className="text-sm text-muted-foreground">
                        {env.slug}
                      </div>
                    </div>
                  </div>
                  <div className="flex items-center gap-2">
                    {env.isDefault && (
                      <Badge variant="secondary">Default</Badge>
                    )}
                    <Badge>{env.type}</Badge>
                  </div>
                </div>
              ))}
              {tenant.environments.length === 0 && (
                <div className="text-center text-muted-foreground py-8">
                  No environments
                </div>
              )}
            </CardContent>
          </Card>
        </TabsContent>

        <TabsContent value="settings">
          <Card>
            <CardHeader>
              <CardTitle>Tenant Settings</CardTitle>
            </CardHeader>
            <CardContent className="space-y-4">
              <div className="space-y-2">
                <Label htmlFor="edit-name">Name</Label>
                <Input
                  id="edit-name"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                />
              </div>

              <div className="space-y-2">
                <Label htmlFor="edit-slug">Slug (read-only)</Label>
                <Input id="edit-slug" value={tenant.slug} disabled />
              </div>

              <div className="space-y-2">
                <Label htmlFor="edit-description">Description</Label>
                <Input
                  id="edit-description"
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                  placeholder="Optional description"
                />
              </div>

              <Button onClick={handleSave} disabled={saving}>
                {saving ? 'Saving...' : 'Save Changes'}
              </Button>
            </CardContent>
          </Card>
        </TabsContent>
      </Tabs>

      <DeleteConfirmDialog
        open={deleteOpen}
        onOpenChange={setDeleteOpen}
        onConfirm={handleDelete}
        title="Delete Tenant"
        description="This will permanently delete this tenant, all its environments, API keys, and remove all members. This action cannot be undone."
        confirmText={tenant.slug}
      />

      <CreateEnvironmentDialog
        open={createEnvOpen}
        onOpenChange={setCreateEnvOpen}
        tenantId={tenant.id}
        onEnvironmentCreated={fetchTenant}
      />
    </div>
  );
}
