'use client';

/**
 * Settings, Audit log (spec 056): retention, and one timeline of the tenant's
 * Admin entries and its environments' API events.
 */
import { Loader2, Shield } from 'lucide-react';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { RetentionSettings } from '@/components/audit/retention-settings';
import { UnifiedAuditLog } from '@/components/audit/unified-audit-log';
import { useTenant } from '@/lib/tenant-context';

export default function AuditLogPage() {
  const { currentTenant, environments, loading } = useTenant();

  if (loading) {
    return (
      <div className="flex h-64 items-center justify-center">
        <Loader2 className="h-8 w-8 animate-spin text-muted-foreground" />
      </div>
    );
  }

  if (!currentTenant) {
    return (
      <div className="flex h-64 items-center justify-center">
        <p className="text-muted-foreground">Please select a tenant</p>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <div className="flex items-center gap-3">
        <Shield className="h-8 w-8 text-primary" />
        <div>
          <h1 className="text-2xl font-bold">Audit Log</h1>
          <p className="text-muted-foreground">
            Who changed what, when and from where: in the Admin and through the API, in every environment.
          </p>
        </div>
      </div>

      <RetentionSettings tenantId={currentTenant.id} />

      <Card>
        <CardHeader>
          <CardTitle>Activity</CardTitle>
          <CardDescription>
            Entries record names, ids and counts, never content, passwords or keys. Rows marked API come from the
            environment&apos;s CMS API, including changes made in the Admin content editor and by API keys.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <UnifiedAuditLog
            key={currentTenant.id}
            tenantId={currentTenant.id}
            environments={environments.map((e) => ({ id: e.id, name: e.name }))}
          />
        </CardContent>
      </Card>
    </div>
  );
}
