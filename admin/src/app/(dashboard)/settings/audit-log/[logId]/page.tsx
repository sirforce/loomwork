'use client';

import { useState, useEffect, use } from 'react';
import { useRouter } from 'next/navigation';
import { ArrowLeft, AlertCircle, Loader2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { AuditLogDetail } from '@/components/audit/audit-log-detail';
import { useTenant } from '@/lib/tenant-context';

interface AuditLogEntry {
  id: string;
  timestamp: string;
  actorType: string;
  actorId: string | null;
  actorEmail: string | null;
  action: string;
  category: string;
  outcome: string;
  resourceType: string | null;
  resourceId: string | null;
  resourceName: string | null;
  tenantId: string | null;
  environmentId: string | null;
  ipAddress: string | null;
  userAgent: string | null;
  requestId: string | null;
  metadata: unknown;
}

export default function AuditLogDetailPage({
  params,
}: {
  params: Promise<{ logId: string }>;
}) {
  const { logId } = use(params);
  const { currentTenant, environments } = useTenant();
  const router = useRouter();

  const [log, setLog] = useState<AuditLogEntry | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    async function fetchLog() {
      if (!currentTenant) return;

      setLoading(true);
      setError(null);

      try {
        const response = await fetch(
          `/api/tenants/${currentTenant.id}/audit-logs/${logId}`
        );

        if (!response.ok) {
          const data = await response.json();
          throw new Error(data.error || 'Failed to fetch audit log');
        }

        const data = await response.json();
        setLog(data.log);
      } catch (err) {
        setError(err instanceof Error ? err.message : 'An error occurred');
      } finally {
        setLoading(false);
      }
    }

    fetchLog();
  }, [currentTenant, logId]);

  const environmentName = log?.environmentId
    ? environments.find((env) => env.id === log.environmentId)?.name
    : undefined;

  if (!currentTenant) {
    return (
      <div className="flex items-center justify-center h-64">
        <p className="text-muted-foreground">Please select a tenant</p>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <div className="flex items-center gap-4">
        <Button variant="ghost" size="sm" onClick={() => router.back()}>
          <ArrowLeft className="h-4 w-4 mr-2" />
          Back
        </Button>
        <div>
          <h1 className="text-2xl font-bold">Audit Log Details</h1>
          <p className="text-muted-foreground text-sm">
            Detailed information about this activity
          </p>
        </div>
      </div>

      {error && (
        <Alert variant="destructive">
          <AlertCircle className="h-4 w-4" />
          <AlertDescription>{error}</AlertDescription>
        </Alert>
      )}

      {loading ? (
        <div className="flex items-center justify-center py-16">
          <Loader2 className="h-8 w-8 animate-spin text-muted-foreground" />
        </div>
      ) : log ? (
        <AuditLogDetail
          log={log}
          tenantName={currentTenant.name}
          environmentName={environmentName}
        />
      ) : (
        <div className="text-center py-8 text-muted-foreground">
          Audit log not found
        </div>
      )}
    </div>
  );
}
