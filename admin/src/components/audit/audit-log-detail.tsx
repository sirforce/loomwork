'use client';

import {
  User,
  Key,
  Bot,
  HelpCircle,
  CheckCircle,
  XCircle,
  ShieldOff,
  Globe,
  Monitor,
  Hash,
} from 'lucide-react';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';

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

interface AuditLogDetailProps {
  log: AuditLogEntry;
  tenantName?: string;
  environmentName?: string;
}

export function AuditLogDetail({
  log,
  tenantName,
  environmentName,
}: AuditLogDetailProps) {
  function getActorIcon(actorType: string) {
    switch (actorType) {
      case 'USER':
        return <User className="h-5 w-5" />;
      case 'API_KEY':
        return <Key className="h-5 w-5" />;
      case 'SYSTEM':
        return <Bot className="h-5 w-5" />;
      default:
        return <HelpCircle className="h-5 w-5" />;
    }
  }

  function getOutcomeDisplay(outcome: string) {
    switch (outcome) {
      case 'SUCCESS':
        return (
          <div className="flex items-center gap-2 text-green-600">
            <CheckCircle className="h-5 w-5" />
            <span>Success</span>
          </div>
        );
      case 'FAILURE':
        return (
          <div className="flex items-center gap-2 text-red-600">
            <XCircle className="h-5 w-5" />
            <span>Failure</span>
          </div>
        );
      case 'DENIED':
        return (
          <div className="flex items-center gap-2 text-amber-600">
            <ShieldOff className="h-5 w-5" />
            <span>Denied</span>
          </div>
        );
      default:
        return <span>{outcome}</span>;
    }
  }

  function getCategoryColor(category: string) {
    switch (category) {
      case 'AUTH':
        return 'bg-blue-100 text-blue-800 dark:bg-blue-900 dark:text-blue-200';
      case 'CONTENT':
        return 'bg-green-100 text-green-800 dark:bg-green-900 dark:text-green-200';
      case 'ADMIN':
        return 'bg-purple-100 text-purple-800 dark:bg-purple-900 dark:text-purple-200';
      case 'API_KEY':
        return 'bg-amber-100 text-amber-800 dark:bg-amber-900 dark:text-amber-200';
      case 'MEDIA':
        return 'bg-pink-100 text-pink-800 dark:bg-pink-900 dark:text-pink-200';
      case 'WEBHOOK':
        return 'bg-cyan-100 text-cyan-800 dark:bg-cyan-900 dark:text-cyan-200';
      case 'SYSTEM':
        return 'bg-gray-100 text-gray-800 dark:bg-gray-800 dark:text-gray-200';
      default:
        return 'bg-gray-100 text-gray-800 dark:bg-gray-800 dark:text-gray-200';
    }
  }

  function formatTimestamp(timestamp: string) {
    const date = new Date(timestamp);
    return date.toLocaleString('en-US', {
      year: 'numeric',
      month: 'long',
      day: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
      timeZoneName: 'short',
    });
  }

  return (
    <div className="space-y-6">
      {/* Header */}
      <Card>
        <CardHeader>
          <div className="flex items-center justify-between">
            <div>
              <CardTitle className="text-lg">{log.action}</CardTitle>
              <p className="text-sm text-muted-foreground mt-1">
                {formatTimestamp(log.timestamp)}
              </p>
            </div>
            <div className="flex items-center gap-2">
              <Badge
                variant="secondary"
                className={getCategoryColor(log.category)}
              >
                {log.category}
              </Badge>
              {getOutcomeDisplay(log.outcome)}
            </div>
          </div>
        </CardHeader>
      </Card>

      {/* Actor */}
      <Card>
        <CardHeader>
          <CardTitle className="text-base">Actor</CardTitle>
        </CardHeader>
        <CardContent>
          <div className="space-y-3">
            <div className="flex items-center gap-3">
              {getActorIcon(log.actorType)}
              <div>
                <p className="font-medium">{log.actorType}</p>
                {log.actorEmail && (
                  <p className="text-sm text-muted-foreground">
                    {log.actorEmail}
                  </p>
                )}
              </div>
            </div>
            {log.actorId && (
              <div className="text-sm">
                <span className="text-muted-foreground">ID: </span>
                <span className="font-mono">{log.actorId}</span>
              </div>
            )}
          </div>
        </CardContent>
      </Card>

      {/* Resource */}
      {(log.resourceType || log.resourceId || log.resourceName) && (
        <Card>
          <CardHeader>
            <CardTitle className="text-base">Resource</CardTitle>
          </CardHeader>
          <CardContent>
            <div className="space-y-2">
              {log.resourceType && (
                <div className="text-sm">
                  <span className="text-muted-foreground">Type: </span>
                  <span>{log.resourceType}</span>
                </div>
              )}
              {log.resourceId && (
                <div className="text-sm">
                  <span className="text-muted-foreground">ID: </span>
                  <span className="font-mono">{log.resourceId}</span>
                </div>
              )}
              {log.resourceName && (
                <div className="text-sm">
                  <span className="text-muted-foreground">Name: </span>
                  <span>{log.resourceName}</span>
                </div>
              )}
            </div>
          </CardContent>
        </Card>
      )}

      {/* Context */}
      <Card>
        <CardHeader>
          <CardTitle className="text-base">Context</CardTitle>
        </CardHeader>
        <CardContent>
          <div className="space-y-3">
            {(log.tenantId || tenantName) && (
              <div className="text-sm">
                <span className="text-muted-foreground">Tenant: </span>
                <span>{tenantName || log.tenantId}</span>
              </div>
            )}
            {(log.environmentId || environmentName) && (
              <div className="text-sm">
                <span className="text-muted-foreground">Environment: </span>
                <span>{environmentName || log.environmentId}</span>
              </div>
            )}
            {log.ipAddress && (
              <div className="flex items-center gap-2 text-sm">
                <Globe className="h-4 w-4 text-muted-foreground" />
                <span className="text-muted-foreground">IP: </span>
                <span className="font-mono">{log.ipAddress}</span>
              </div>
            )}
            {log.userAgent && (
              <div className="flex items-start gap-2 text-sm">
                <Monitor className="h-4 w-4 text-muted-foreground mt-0.5" />
                <div>
                  <span className="text-muted-foreground">User Agent: </span>
                  <span className="text-xs break-all">{log.userAgent}</span>
                </div>
              </div>
            )}
            {log.requestId && (
              <div className="flex items-center gap-2 text-sm">
                <Hash className="h-4 w-4 text-muted-foreground" />
                <span className="text-muted-foreground">Request ID: </span>
                <span className="font-mono text-xs">{log.requestId}</span>
              </div>
            )}
          </div>
        </CardContent>
      </Card>

      {/* Metadata */}
      {log.metadata !== null &&
        log.metadata !== undefined &&
        typeof log.metadata === 'object' &&
        Object.keys(log.metadata).length > 0 && (
          <Card>
          <CardHeader>
            <CardTitle className="text-base">Metadata</CardTitle>
          </CardHeader>
          <CardContent>
            <pre className="text-sm bg-muted p-4 rounded-lg overflow-x-auto">
              {JSON.stringify(log.metadata, null, 2)}
            </pre>
          </CardContent>
        </Card>
      )}
    </div>
  );
}
