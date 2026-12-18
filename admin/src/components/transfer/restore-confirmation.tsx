'use client';

/**
 * The last step before a Replace restore (spec 064 §7.1): a plain warning, and the environment's name typed by
 * hand. For Production the tenant's name as well, so the wrong tenant's Production is not replaced by habit.
 */
import { useEffect, useState } from 'react';
import { AlertTriangle } from 'lucide-react';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';

export const namesMatch = (typed: string, name: string) => typed.trim() === name.trim() && name.trim() !== '';

export function RestoreConfirmation({
  envName,
  tenantName,
  production,
  deleted,
  onReadyChange,
}: {
  envName: string;
  tenantName: string;
  /** Production asks for the tenant's name too */
  production: boolean;
  /** How many items the preview says will be deleted */
  deleted: number;
  onReadyChange: (ready: boolean) => void;
}) {
  const [env, setEnv] = useState('');
  const [tenant, setTenant] = useState('');
  const ready = namesMatch(env, envName) && (!production || namesMatch(tenant, tenantName));
  useEffect(() => onReadyChange(ready), [ready, onReadyChange]);

  return (
    <div className="space-y-3 rounded-md border border-destructive/50 bg-destructive/10 p-3 text-sm" data-testid="restore-confirmation">
      <p className="flex items-start gap-2 font-medium text-destructive">
        <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
        <span>
          This replaces what is in {envName} now{deleted > 0 ? `, and deletes ${deleted} ${deleted === 1 ? 'item' : 'items'} that ${deleted === 1 ? 'is' : 'are'} not in the package` : ''}.
        </span>
      </p>
      <p>
        {envName} is backed up first, and that backup is kept for seven days, so this can be reversed from the list of
        backups. After seven days it cannot.
      </p>
      <div className="space-y-1">
        <Label htmlFor="confirm-env">
          Type the environment&apos;s name, <strong>{envName}</strong>, to go on
        </Label>
        <Input id="confirm-env" value={env} onChange={(e) => setEnv(e.target.value)} autoComplete="off" spellCheck={false} className="h-11" />
      </div>
      {production && (
        <div className="space-y-1">
          <Label htmlFor="confirm-tenant">
            This is Production. Type the tenant&apos;s name too: <strong>{tenantName}</strong>
          </Label>
          <Input id="confirm-tenant" value={tenant} onChange={(e) => setTenant(e.target.value)} autoComplete="off" spellCheck={false} className="h-11" />
        </div>
      )}
    </div>
  );
}

/** Everything a report says will be deleted, added up. */
export const deletedTotal = (report: { deleted: Record<string, number> } | null) =>
  report ? Object.values(report.deleted).reduce((n, v) => n + (v ?? 0), 0) : 0;
