'use client';

import { useState, useEffect } from 'react';
import { useRouter } from 'next/navigation';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { CreateEnvironmentDialog } from './create-environment-dialog';

interface Environment {
  id: string;
  name: string;
  slug: string;
  type: string;
  color: string | null;
  isDefault: boolean;
  createdAt: string;
  apiKeyCount: number;
}

interface EnvironmentListProps {
  tenantId: string;
  isOwner: boolean;
}

export function EnvironmentList({ tenantId, isOwner }: EnvironmentListProps) {
  const router = useRouter();
  const [environments, setEnvironments] = useState<Environment[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [createOpen, setCreateOpen] = useState(false);

  async function fetchEnvironments() {
    try {
      const response = await fetch(`/api/tenants/${tenantId}/environments`);
      if (!response.ok) {
        throw new Error('Failed to fetch environments');
      }
      const data = await response.json();
      setEnvironments(data.environments);
    } catch {
      setError('Failed to load environments');
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    fetchEnvironments();
  }, [tenantId]);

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
      <Card>
        <CardContent className="p-6">
          <div className="text-muted-foreground">Loading environments...</div>
        </CardContent>
      </Card>
    );
  }

  return (
    <>
      <Card>
        <CardHeader className="flex flex-row items-center justify-between">
          <CardTitle>Environments</CardTitle>
          {isOwner && (
            <Button onClick={() => setCreateOpen(true)}>
              Create Environment
            </Button>
          )}
        </CardHeader>
        <CardContent className="space-y-4">
          {error && (
            <div className="text-sm text-destructive bg-destructive/10 p-3 rounded-md">
              {error}
            </div>
          )}

          {environments.map((env) => (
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
                    {env.slug} · Created{' '}
                    {new Date(env.createdAt).toLocaleDateString()}
                  </div>
                  <div className="text-xs text-muted-foreground mt-1">
                    API Keys: {env.apiKeyCount}
                  </div>
                </div>
              </div>
              <div className="flex items-center gap-2">
                {env.isDefault && <Badge variant="secondary">Default</Badge>}
                <Badge
                  style={{
                    backgroundColor: getEnvironmentColor(env.type, env.color),
                    color: 'white',
                  }}
                >
                  {env.type}
                </Badge>
              </div>
            </div>
          ))}

          {environments.length === 0 && (
            <div className="text-center text-muted-foreground py-8">
              No environments found
            </div>
          )}
        </CardContent>
      </Card>

      <CreateEnvironmentDialog
        open={createOpen}
        onOpenChange={setCreateOpen}
        tenantId={tenantId}
        onEnvironmentCreated={fetchEnvironments}
      />
    </>
  );
}
