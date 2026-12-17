'use client';

import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { Building2 } from 'lucide-react';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';

interface TenantMembership {
  id: string;
  name: string;
  slug: string;
  role: string;
}

export default function SelectTenantPage() {
  const router = useRouter();
  const [tenants, setTenants] = useState<TenantMembership[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState('');

  useEffect(() => {
    async function fetchTenants() {
      try {
        const response = await fetch('/api/session/tenants');
        if (!response.ok) {
          throw new Error('Failed to fetch tenants');
        }
        const data = await response.json();
        setTenants(data.tenants || []);
      } catch {
        setError('Failed to load tenants');
      } finally {
        setIsLoading(false);
      }
    }

    fetchTenants();
  }, []);

  const handleSelectTenant = async (tenantId: string) => {
    try {
      const response = await fetch('/api/session/tenant', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ tenantId }),
      });

      if (!response.ok) {
        throw new Error('Failed to switch tenant');
      }

      router.push('/dashboard');
    } catch {
      setError('Failed to switch tenant');
    }
  };

  if (isLoading) {
    return (
      <div className="min-h-screen flex items-center justify-center">
        <div className="animate-pulse text-muted-foreground">Loading...</div>
      </div>
    );
  }

  return (
    <div className="min-h-screen flex flex-col items-center justify-center bg-muted/50 p-4">
      <div className="w-full max-w-md">
        <div className="text-center mb-8">
          <h1 className="text-2xl font-bold">Select a workspace</h1>
          <p className="text-muted-foreground mt-2">
            Choose which organization to work in
          </p>
        </div>

        {error && (
          <div className="rounded-md bg-destructive/10 p-3 text-sm text-destructive mb-4">
            {error}
          </div>
        )}

        <div className="space-y-3">
          {tenants.length === 0 ? (
            <Card>
              <CardContent className="p-6 text-center">
                <Building2 className="h-12 w-12 mx-auto text-muted-foreground mb-4" />
                <p className="text-muted-foreground">
                  You don&apos;t have access to any workspaces yet.
                </p>
                <p className="text-sm text-muted-foreground mt-2">
                  Contact an administrator to get invited to a workspace.
                </p>
              </CardContent>
            </Card>
          ) : (
            tenants.map((tenant) => (
              <Card
                key={tenant.id}
                className="cursor-pointer hover:border-primary transition-colors"
                onClick={() => handleSelectTenant(tenant.id)}
              >
                <CardHeader className="pb-2">
                  <CardTitle className="text-lg flex items-center gap-2">
                    <Building2 className="h-5 w-5" />
                    {tenant.name}
                  </CardTitle>
                  <CardDescription>
                    {tenant.slug} · {tenant.role.toLowerCase()}
                  </CardDescription>
                </CardHeader>
              </Card>
            ))
          )}
        </div>
      </div>
    </div>
  );
}
