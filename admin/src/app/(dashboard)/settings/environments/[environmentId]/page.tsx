'use client';

import { useState, useEffect } from 'react';
import { useParams, useRouter } from 'next/navigation';
import { ArrowLeft, Key, Trash2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Badge } from '@/components/ui/badge';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { DeleteConfirmDialog } from '@/components/shared/delete-confirm-dialog';
import { ProductionConfirmDialog } from '@/components/shared/production-confirm-dialog';

interface ApiKey {
  id: string;
  name: string;
  keyPrefix: string;
  type: string;
  lastUsedAt: string | null;
  createdAt: string;
}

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
  createdAt: string;
  tenant: Tenant;
  apiKeys: ApiKey[];
}

export default function EnvironmentSettingsPage() {
  const params = useParams();
  const router = useRouter();
  const [environment, setEnvironment] = useState<Environment | null>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [deleteOpen, setDeleteOpen] = useState(false);
  const [productionDeleteOpen, setProductionDeleteOpen] = useState(false);

  // Edit state
  const [name, setName] = useState('');
  const [type, setType] = useState('');

  async function fetchEnvironment() {
    try {
      // We need to get the tenant ID from the session first
      const sessionRes = await fetch('/api/session/tenants');
      if (!sessionRes.ok) {
        throw new Error('Failed to fetch session');
      }
      const sessionData = await sessionRes.json();
      const tenants = sessionData.tenants || [];

      // Try to find the environment across all tenants the user has access to
      for (const tenant of tenants) {
        const response = await fetch(
          `/api/tenants/${tenant.id}/environments/${params.environmentId}`
        );

        if (response.ok) {
          const data = await response.json();
          setEnvironment(data.environment);
          setName(data.environment.name);
          setType(data.environment.type);
          return;
        }
      }

      throw new Error('Environment not found');
    } catch {
      setError('Failed to load environment');
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    fetchEnvironment();
  }, [params.environmentId]);

  async function handleSave() {
    if (!environment) return;

    setSaving(true);
    setError(null);

    try {
      const response = await fetch(
        `/api/tenants/${environment.tenant.id}/environments/${environment.id}`,
        {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            name,
            type,
          }),
        }
      );

      if (!response.ok) {
        const data = await response.json();
        setError(data.error || 'Failed to update environment');
        return;
      }

      fetchEnvironment();
    } catch {
      setError('Failed to update environment');
    } finally {
      setSaving(false);
    }
  }

  async function handleDelete() {
    if (!environment) return;

    try {
      const response = await fetch(
        `/api/tenants/${environment.tenant.id}/environments/${environment.id}`,
        {
          method: 'DELETE',
        }
      );

      if (!response.ok) {
        const data = await response.json();
        setError(data.error || 'Failed to delete environment');
        return;
      }

      router.push('/settings/environments');
    } catch {
      setError('Failed to delete environment');
    }
  }

  async function handleSetDefault() {
    if (!environment) return;

    try {
      const response = await fetch(
        `/api/tenants/${environment.tenant.id}/environments/${environment.id}/default`,
        {
          method: 'POST',
        }
      );

      if (!response.ok) {
        const data = await response.json();
        setError(data.error || 'Failed to set default environment');
        return;
      }

      fetchEnvironment();
    } catch {
      setError('Failed to set default environment');
    }
  }

  function getEnvironmentColor(envType: string, color: string | null) {
    if (color) return color;
    switch (envType) {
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

  function formatLastUsed(date: string | null) {
    if (!date) return 'Never';
    const d = new Date(date);
    const now = new Date();
    const diff = now.getTime() - d.getTime();
    const hours = Math.floor(diff / (1000 * 60 * 60));
    const days = Math.floor(hours / 24);

    if (hours < 1) return 'Less than an hour ago';
    if (hours < 24) return `${hours} hours ago`;
    if (days === 1) return 'Yesterday';
    return `${days} days ago`;
  }

  function handleDeleteClick() {
    if (environment?.type === 'PRODUCTION') {
      setProductionDeleteOpen(true);
    } else {
      setDeleteOpen(true);
    }
  }

  if (loading) {
    return (
      <div className="container mx-auto py-8">
        <div className="text-muted-foreground">Loading environment...</div>
      </div>
    );
  }

  if (!environment) {
    return (
      <div className="container mx-auto py-8">
        <div className="text-destructive">Environment not found</div>
      </div>
    );
  }

  return (
    <div className="container mx-auto py-8">
      <div className="mb-6">
        <Button
          variant="ghost"
          size="sm"
          onClick={() => router.push('/settings/environments')}
          className="mb-4"
        >
          <ArrowLeft className="h-4 w-4 mr-2" />
          Back to Environments
        </Button>

        <div className="flex items-center justify-between">
          <div className="flex items-center gap-3">
            <div
              className="w-4 h-4 rounded-full"
              style={{
                backgroundColor: getEnvironmentColor(
                  environment.type,
                  environment.color
                ),
              }}
            />
            <div>
              <h1 className="text-2xl font-bold">{environment.name}</h1>
              <p className="text-muted-foreground">{environment.slug}</p>
            </div>
          </div>
          <div className="flex gap-2">
            <Button onClick={handleSave} disabled={saving}>
              {saving ? 'Saving...' : 'Save'}
            </Button>
            {!environment.isDefault && (
              <Button
                variant="destructive"
                onClick={handleDeleteClick}
              >
                <Trash2 className="h-4 w-4 mr-2" />
                Delete
              </Button>
            )}
          </div>
        </div>
      </div>

      {error && (
        <div className="text-sm text-destructive bg-destructive/10 p-3 rounded-md mb-6">
          {error}
        </div>
      )}

      <div className="space-y-6">
        <Card>
          <CardHeader>
            <CardTitle>Settings</CardTitle>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="space-y-2">
              <Label htmlFor="env-name">Name</Label>
              <Input
                id="env-name"
                value={name}
                onChange={(e) => setName(e.target.value)}
              />
            </div>

            <div className="space-y-2">
              <Label htmlFor="env-slug">Slug (read-only)</Label>
              <Input id="env-slug" value={environment.slug} disabled />
            </div>

            <div className="space-y-2">
              <Label>Type</Label>
              <Select value={type} onValueChange={setType}>
                <SelectTrigger>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="DEVELOPMENT">
                    <span className="flex items-center gap-2">
                      <span className="w-2 h-2 rounded-full bg-green-500" />
                      Development
                    </span>
                  </SelectItem>
                  <SelectItem value="STAGING">
                    <span className="flex items-center gap-2">
                      <span className="w-2 h-2 rounded-full bg-amber-500" />
                      Staging
                    </span>
                  </SelectItem>
                  <SelectItem value="PRODUCTION">
                    <span className="flex items-center gap-2">
                      <span className="w-2 h-2 rounded-full bg-red-500" />
                      Production
                    </span>
                  </SelectItem>
                </SelectContent>
              </Select>
            </div>

            {!environment.isDefault && (
              <div className="pt-4">
                <Button variant="outline" onClick={handleSetDefault}>
                  Set as Default Environment
                </Button>
              </div>
            )}
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="flex flex-row items-center justify-between">
            <CardTitle>API Keys</CardTitle>
          </CardHeader>
          <CardContent className="space-y-4">
            {environment.apiKeys.map((key) => (
              <div
                key={key.id}
                className="flex items-center justify-between p-4 border rounded-lg"
              >
                <div className="flex items-center gap-3">
                  <Key className="h-4 w-4 text-muted-foreground" />
                  <div>
                    <div className="font-medium">{key.name}</div>
                    <div className="text-sm text-muted-foreground font-mono">
                      {key.keyPrefix}...
                    </div>
                    <div className="text-xs text-muted-foreground mt-1">
                      Last used: {formatLastUsed(key.lastUsedAt)}
                    </div>
                  </div>
                </div>
                <Badge>{key.type}</Badge>
              </div>
            ))}
            {environment.apiKeys.length === 0 && (
              <div className="text-center text-muted-foreground py-4">
                No API keys
              </div>
            )}
          </CardContent>
        </Card>

        {!environment.isDefault && (
          <Card className="border-red-200 dark:border-red-900">
            <CardHeader>
              <CardTitle className="text-red-600">Danger Zone</CardTitle>
            </CardHeader>
            <CardContent>
              <p className="text-sm text-muted-foreground mb-4">
                Deleting this environment will permanently delete all content
                associated with it. This action cannot be undone.
              </p>
              <Button variant="destructive" onClick={handleDeleteClick}>
                Delete Environment
              </Button>
            </CardContent>
          </Card>
        )}
      </div>

      <DeleteConfirmDialog
        open={deleteOpen}
        onOpenChange={setDeleteOpen}
        onConfirm={handleDelete}
        title="Delete Environment"
        description="This will permanently delete this environment and all its API keys. Content in the CMS associated with this environment will also be deleted."
        confirmText={environment.slug}
      />

      <ProductionConfirmDialog
        open={productionDeleteOpen}
        onOpenChange={setProductionDeleteOpen}
        onConfirm={handleDelete}
        action="delete this environment"
        title="Delete Production Environment"
      />
    </div>
  );
}
