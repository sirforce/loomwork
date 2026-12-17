'use client';

import { useState } from 'react';
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog';

interface ApiKeyInfo {
  id: string;
  name: string;
  keyPrefix: string;
  type: string;
}

interface RevokeKeyDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  apiKey: ApiKeyInfo;
  tenantId: string;
  environmentId: string;
  onKeyRevoked?: () => void;
}

export function RevokeKeyDialog({
  open,
  onOpenChange,
  apiKey,
  tenantId,
  environmentId,
  onKeyRevoked,
}: RevokeKeyDialogProps) {
  const [isRevoking, setIsRevoking] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function handleRevoke() {
    setIsRevoking(true);
    setError(null);

    try {
      const response = await fetch(
        `/api/tenants/${tenantId}/environments/${environmentId}/api-keys/${apiKey.id}`,
        {
          method: 'DELETE',
        }
      );

      if (!response.ok) {
        const data = await response.json();
        setError(data.error || 'Failed to revoke API key');
        return;
      }

      onKeyRevoked?.();
      onOpenChange(false);
    } catch {
      setError('Failed to revoke API key');
    } finally {
      setIsRevoking(false);
    }
  }

  return (
    <AlertDialog open={open} onOpenChange={onOpenChange}>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>Revoke API Key</AlertDialogTitle>
          <AlertDialogDescription>
            Are you sure you want to revoke &quot;{apiKey.name}&quot;? Any applications
            using this key will immediately lose access.
          </AlertDialogDescription>
        </AlertDialogHeader>

        {error && (
          <div className="text-sm text-destructive bg-destructive/10 p-3 rounded-md">
            {error}
          </div>
        )}

        <div className="bg-muted p-3 rounded-md">
          <div className="text-sm font-medium">{apiKey.name}</div>
          <div className="text-xs text-muted-foreground font-mono">
            {apiKey.keyPrefix}...
          </div>
        </div>

        <AlertDialogFooter>
          <AlertDialogCancel disabled={isRevoking}>Cancel</AlertDialogCancel>
          <AlertDialogAction
            onClick={handleRevoke}
            disabled={isRevoking}
            className="bg-red-600 hover:bg-red-700 focus:ring-red-600"
          >
            {isRevoking ? 'Revoking...' : 'Revoke Key'}
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
