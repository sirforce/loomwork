'use client';

import { useState } from 'react';
import { BookOpen, Pencil, Copy, Trash2, AlertTriangle } from 'lucide-react';
import { Card, CardContent } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { RevokeKeyDialog } from './revoke-key-dialog';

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

interface ApiKeyCardProps {
  apiKey: ApiKeyInfo;
  tenantId: string;
  environmentId: string;
  onKeyRevoked?: () => void;
}

export function ApiKeyCard({
  apiKey,
  tenantId,
  environmentId,
  onKeyRevoked,
}: ApiKeyCardProps) {
  const [revokeOpen, setRevokeOpen] = useState(false);
  const [copied, setCopied] = useState(false);

  const isExpiringSoon =
    apiKey.expiresAt &&
    new Date(apiKey.expiresAt).getTime() - Date.now() < 30 * 24 * 60 * 60 * 1000; // 30 days

  const isExpired =
    apiKey.expiresAt && new Date(apiKey.expiresAt) < new Date();

  function formatRelative(dateString: string): string {
    const date = new Date(dateString);
    const now = new Date();
    const diff = now.getTime() - date.getTime();
    const absDiff = Math.abs(diff);
    const isFuture = diff < 0;

    const seconds = Math.floor(absDiff / 1000);
    const minutes = Math.floor(seconds / 60);
    const hours = Math.floor(minutes / 60);
    const days = Math.floor(hours / 24);

    if (seconds < 60) return isFuture ? 'in a few seconds' : 'just now';
    if (minutes < 60)
      return isFuture ? `in ${minutes} minutes` : `${minutes} minutes ago`;
    if (hours < 24)
      return isFuture ? `in ${hours} hours` : `${hours} hours ago`;
    if (days < 7) return isFuture ? `in ${days} days` : `${days} days ago`;
    return date.toLocaleDateString();
  }

  async function handleCopyPrefix() {
    await navigator.clipboard.writeText(apiKey.keyPrefix + '...');
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  }

  return (
    <>
      <Card className={isExpired ? 'opacity-60' : ''}>
        <CardContent className="p-4">
          <div className="flex items-start justify-between">
            <div className="space-y-1 flex-1">
              <div className="flex items-center gap-2">
                {apiKey.type === 'READ' ? (
                  <BookOpen className="h-4 w-4 text-blue-500" />
                ) : (
                  <Pencil className="h-4 w-4 text-amber-500" />
                )}
                <span className="font-medium">{apiKey.name}</span>
                <Badge variant="outline" className="text-xs">
                  {apiKey.type}
                </Badge>
                {isExpired && (
                  <Badge variant="destructive" className="text-xs">
                    Expired
                  </Badge>
                )}
              </div>
              <p className="text-sm text-muted-foreground font-mono">
                {apiKey.keyPrefix}...
              </p>
              <div className="flex items-center gap-4 text-xs text-muted-foreground">
                <span>Created {formatRelative(apiKey.createdAt)}</span>
                <span>·</span>
                <span>
                  {apiKey.lastUsedAt
                    ? `Last used ${formatRelative(apiKey.lastUsedAt)}`
                    : 'Never used'}
                </span>
              </div>
              {isExpiringSoon && !isExpired && (
                <div className="flex items-center gap-1 mt-2">
                  <Badge
                    variant="outline"
                    className="text-amber-600 border-amber-300 bg-amber-50 dark:bg-amber-950"
                  >
                    <AlertTriangle className="h-3 w-3 mr-1" />
                    Expires {formatRelative(apiKey.expiresAt!)}
                  </Badge>
                </div>
              )}
            </div>
            <div className="flex gap-2">
              <Button
                size="sm"
                variant="ghost"
                onClick={handleCopyPrefix}
                title="Copy key prefix"
              >
                <Copy className="h-4 w-4" />
                {copied && <span className="ml-1 text-xs">Copied!</span>}
              </Button>
              <Button
                size="sm"
                variant="ghost"
                className="text-red-500 hover:text-red-600 hover:bg-red-50 dark:hover:bg-red-950"
                onClick={() => setRevokeOpen(true)}
                title="Revoke key"
              >
                <Trash2 className="h-4 w-4" />
              </Button>
            </div>
          </div>
        </CardContent>
      </Card>

      <RevokeKeyDialog
        open={revokeOpen}
        onOpenChange={setRevokeOpen}
        apiKey={apiKey}
        tenantId={tenantId}
        environmentId={environmentId}
        onKeyRevoked={onKeyRevoked}
      />
    </>
  );
}
