'use client';

import { useState, useEffect } from 'react';
import { Plus, Key } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { ApiKeyCard } from '@/components/api-keys/api-key-card';
import { CreateKeyDialog } from '@/components/api-keys/create-key-dialog';

interface ApiKeyInfo {
  id: string;
  name: string;
  keyPrefix: string;
  type: string;
  lastUsedAt: string | null;
  expiresAt: string | null;
  createdAt: string;
  createdBy?: {
    name: string | null;
    email: string;
  } | null;
}

interface Environment {
  id: string;
  name: string;
  slug: string;
  type: string;
  color: string | null;
}

interface Tenant {
  id: string;
  name: string;
  slug: string;
}

export default function ApiKeysPage() {
  const [keys, setKeys] = useState<ApiKeyInfo[]>([]);
  const [tenant, setTenant] = useState<Tenant | null>(null);
  const [environment, setEnvironment] = useState<Environment | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [createOpen, setCreateOpen] = useState(false);

  useEffect(() => {
    fetchSessionContext();
  }, []);

  async function fetchSessionContext() {
    try {
      // Get session context to find active tenant and environment
      const sessionRes = await fetch('/api/session/tenants');
      if (!sessionRes.ok) {
        throw new Error('Failed to fetch session');
      }
      const sessionData = await sessionRes.json();
      const tenants = sessionData.tenants || [];

      if (tenants.length === 0) {
        setError('No tenants available');
        setLoading(false);
        return;
      }

      // For now, use the first tenant (in production, this would come from session)
      const activeTenant = tenants[0];
      setTenant(activeTenant);

      // Fetch environments for this tenant
      const envRes = await fetch(`/api/tenants/${activeTenant.id}/environments`);
      if (!envRes.ok) {
        throw new Error('Failed to fetch environments');
      }
      const envData = await envRes.json();
      const environments = envData.environments || [];

      if (environments.length === 0) {
        setError('No environments available');
        setLoading(false);
        return;
      }

      // Use the first (default) environment
      const activeEnv = environments.find((e: Environment) => e.type === 'DEVELOPMENT') || environments[0];
      setEnvironment(activeEnv);

      // Fetch API keys for this environment
      await fetchKeys(activeTenant.id, activeEnv.id);
    } catch (err) {
      console.error('Error fetching session context:', err);
      setError('Failed to load API keys');
      setLoading(false);
    }
  }

  async function fetchKeys(tenantId: string, environmentId: string) {
    setLoading(true);
    try {
      const response = await fetch(
        `/api/tenants/${tenantId}/environments/${environmentId}/api-keys`
      );
      if (!response.ok) {
        throw new Error('Failed to fetch API keys');
      }
      const data = await response.json();
      setKeys(data.keys || []);
    } catch (err) {
      console.error('Error fetching API keys:', err);
      setError('Failed to load API keys');
    } finally {
      setLoading(false);
    }
  }

  function handleKeyCreated() {
    if (tenant && environment) {
      fetchKeys(tenant.id, environment.id);
    }
  }

  function handleKeyRevoked() {
    if (tenant && environment) {
      fetchKeys(tenant.id, environment.id);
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

  const readKeys = keys.filter((k) => k.type === 'READ');
  const writeKeys = keys.filter((k) => k.type === 'WRITE');

  return (
    <div className="container mx-auto py-8">
      <div className="flex items-center justify-between mb-6">
        <div>
          <h1 className="text-2xl font-bold">API Keys</h1>
          {environment && (
            <div className="flex items-center gap-2 mt-1">
              <span className="text-muted-foreground">Keys for:</span>
              <div className="flex items-center gap-1.5">
                <span
                  className="w-2 h-2 rounded-full"
                  style={{
                    backgroundColor: getEnvironmentColor(
                      environment.type,
                      environment.color
                    ),
                  }}
                />
                <span className="font-medium">{environment.name}</span>
              </div>
            </div>
          )}
        </div>
        <Button onClick={() => setCreateOpen(true)} disabled={!environment}>
          <Plus className="h-4 w-4 mr-2" />
          Create Key
        </Button>
      </div>

      {error ? (
        <Card>
          <CardContent className="py-8">
            <div className="text-center text-destructive">{error}</div>
          </CardContent>
        </Card>
      ) : loading ? (
        <Card>
          <CardContent className="py-8">
            <div className="text-center text-muted-foreground">
              Loading API keys...
            </div>
          </CardContent>
        </Card>
      ) : (
        <div className="space-y-6">
          {/* Read Keys */}
          <Card>
            <CardHeader>
              <CardTitle className="text-lg">Read Keys</CardTitle>
            </CardHeader>
            <CardContent className="space-y-3">
              {readKeys.length === 0 ? (
                <div className="text-center py-4 text-muted-foreground">
                  <Key className="h-8 w-8 mx-auto mb-2 opacity-50" />
                  <p>No read keys</p>
                </div>
              ) : (
                readKeys.map((key) => (
                  <ApiKeyCard
                    key={key.id}
                    apiKey={key}
                    tenantId={tenant?.id || ''}
                    environmentId={environment?.id || ''}
                    onKeyRevoked={handleKeyRevoked}
                  />
                ))
              )}
            </CardContent>
          </Card>

          {/* Write Keys */}
          <Card>
            <CardHeader>
              <CardTitle className="text-lg">Write Keys</CardTitle>
            </CardHeader>
            <CardContent className="space-y-3">
              {writeKeys.length === 0 ? (
                <div className="text-center py-4 text-muted-foreground">
                  <Key className="h-8 w-8 mx-auto mb-2 opacity-50" />
                  <p>No write keys</p>
                </div>
              ) : (
                writeKeys.map((key) => (
                  <ApiKeyCard
                    key={key.id}
                    apiKey={key}
                    tenantId={tenant?.id || ''}
                    environmentId={environment?.id || ''}
                    onKeyRevoked={handleKeyRevoked}
                  />
                ))
              )}
            </CardContent>
          </Card>
        </div>
      )}

      {tenant && environment && (
        <CreateKeyDialog
          open={createOpen}
          onOpenChange={setCreateOpen}
          tenantId={tenant.id}
          environmentId={environment.id}
          environmentName={environment.name}
          onKeyCreated={handleKeyCreated}
        />
      )}
    </div>
  );
}
