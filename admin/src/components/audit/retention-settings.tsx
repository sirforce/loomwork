'use client';

/**
 * Settings, Audit log: retention (spec 056). Shortening retention asks for the
 * tenant name and shows how many entries the next prune would delete.
 */
import { useCallback, useEffect, useState } from 'react';
import { AlertTriangle, Loader2 } from 'lucide-react';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { AUDIT_RETENTION_OPTIONS, RETENTION_WARNING, isShorterRetention, retentionLabel } from '@/lib/audit/retention';

interface Preview {
  admin: number;
  api: Array<{ environmentId: string; name: string; count: number | null }>;
  total: number;
  cutoff: string | null;
}

interface RetentionState {
  retention: string;
  tenantName: string;
  canEdit: boolean;
}

export function RetentionSettings({ tenantId }: { tenantId: string }) {
  const [state, setState] = useState<RetentionState | null>(null);
  const [selected, setSelected] = useState('forever');
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [confirming, setConfirming] = useState<Preview | null>(null);
  const [typedName, setTypedName] = useState('');

  const load = useCallback(async () => {
    const res = await fetch(`/api/tenants/${tenantId}/audit-retention`);
    if (!res.ok) {
      setError((await res.json().catch(() => ({}))).error ?? 'Could not load the retention setting');
      return;
    }
    const data = (await res.json()) as RetentionState;
    setState(data);
    setSelected(data.retention);
  }, [tenantId]);

  useEffect(() => {
    void load();
  }, [load]);

  async function save(confirmName?: string) {
    setSaving(true);
    setError(null);
    setNotice(null);
    try {
      const res = await fetch(`/api/tenants/${tenantId}/audit-retention`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ retention: selected, ...(confirmName && { confirmName }) }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error ?? 'Could not save the retention setting');
      setConfirming(null);
      setTypedName('');
      setNotice(
        data.failed?.length
          ? `Saved. ${data.failed.length} environment(s) could not be updated in the API; save again to retry.`
          : `Saved: audit entries are kept ${selected === 'forever' ? 'forever' : `for ${retentionLabel(selected)}`}.`
      );
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not save the retention setting');
    } finally {
      setSaving(false);
    }
  }

  async function onSave() {
    if (!state) return;
    if (!isShorterRetention(state.retention, selected)) return save();
    setSaving(true);
    try {
      const res = await fetch(`/api/tenants/${tenantId}/audit-retention?preview=${encodeURIComponent(selected)}`);
      const data = await res.json();
      if (!res.ok) throw new Error(data.error ?? 'Could not count the entries to prune');
      setConfirming(data.preview as Preview);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not count the entries to prune');
    } finally {
      setSaving(false);
    }
  }

  if (!state) {
    return (
      <Card>
        <CardContent className="py-6">
          {error ? <p className="text-sm text-destructive">{error}</p> : <Loader2 className="h-5 w-5 animate-spin text-muted-foreground" />}
        </CardContent>
      </Card>
    );
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle>Retention</CardTitle>
        <CardDescription>
          How long audit entries are kept, in the Admin and in each environment&apos;s API log. A daily job deletes older
          entries.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        <Alert variant="destructive">
          <AlertTriangle className="h-4 w-4" />
          <AlertDescription>{RETENTION_WARNING}</AlertDescription>
        </Alert>

        <div className="flex flex-col gap-3 sm:flex-row sm:items-end">
          <div className="space-y-2">
            <Label htmlFor="audit-retention">Keep audit entries for</Label>
            <select
              id="audit-retention"
              className="flex min-h-[44px] w-full rounded-md border border-input bg-background px-3 py-2 text-sm sm:w-64 disabled:opacity-60"
              value={selected}
              disabled={!state.canEdit || saving}
              onChange={(e) => setSelected(e.target.value)}
            >
              {AUDIT_RETENTION_OPTIONS.map((o) => (
                <option key={o.value} value={o.value}>
                  {o.label}
                </option>
              ))}
            </select>
          </div>
          {state.canEdit && (
            <Button className="min-h-[44px]" onClick={onSave} disabled={saving || selected === state.retention}>
              {saving && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
              Save
            </Button>
          )}
        </div>
        {!state.canEdit && <p className="text-sm text-muted-foreground">Only owners and super admins can change retention.</p>}
        {notice && <p className="text-sm text-muted-foreground">{notice}</p>}
        {error && <p className="text-sm text-destructive">{error}</p>}
      </CardContent>

      <Dialog open={!!confirming} onOpenChange={(open) => !open && (setConfirming(null), setTypedName(''))}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Shorten retention to {retentionLabel(selected)}?</DialogTitle>
            <DialogDescription>{RETENTION_WARNING}</DialogDescription>
          </DialogHeader>
          {confirming && (
            <div className="space-y-3 text-sm">
              <p data-testid="prune-count">
                The next run deletes <strong>{confirming.total.toLocaleString()}</strong>{' '}
                {confirming.total === 1 ? 'entry' : 'entries'}
                {confirming.cutoff && <> older than {new Date(confirming.cutoff).toLocaleDateString()}</>}.
              </p>
              <ul className="list-disc pl-5 text-muted-foreground">
                <li>Admin: {confirming.admin.toLocaleString()}</li>
                {confirming.api.map((env) => (
                  <li key={env.environmentId}>
                    API, {env.name}: {env.count === null ? 'could not be counted' : env.count.toLocaleString()}
                  </li>
                ))}
              </ul>
              <div className="space-y-2">
                <Label htmlFor="confirm-tenant-name">
                  Type <strong>{state.tenantName}</strong> to confirm
                </Label>
                <Input
                  id="confirm-tenant-name"
                  className="min-h-[44px]"
                  value={typedName}
                  autoComplete="off"
                  onChange={(e) => setTypedName(e.target.value)}
                />
              </div>
            </div>
          )}
          <DialogFooter>
            <Button variant="outline" className="min-h-[44px]" onClick={() => (setConfirming(null), setTypedName(''))}>
              Cancel
            </Button>
            <Button
              variant="destructive"
              className="min-h-[44px]"
              disabled={saving || typedName.trim() !== state.tenantName}
              onClick={() => save(typedName.trim())}
            >
              Shorten retention
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </Card>
  );
}
