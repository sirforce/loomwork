'use client';

/**
 * The tenant's backup password (spec 064 §8). With one set, nightly backups also hold orders, form submissions
 * and secrets, encrypted so that only the password opens them. It is kept nowhere: only a public key and the hint.
 */
import { useCallback, useEffect, useState } from 'react';
import { AlertTriangle, KeyRound, Loader2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { passwordProblem } from '@/components/transfer/backup-password';

export interface BackupKeyInfo {
  hint: string | null;
  fingerprint: string;
  set_at: string;
}

const url = (tenantId: string) => `/api/tenants/${encodeURIComponent(tenantId)}/backup-password`;

export function BackupPasswordSetting({ tenantId, tenantName }: { tenantId: string; tenantName: string }) {
  const [key, setKey] = useState<BackupKeyInfo | null | undefined>(undefined);
  const [editing, setEditing] = useState(false);
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [hint, setHint] = useState('');
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [note, setNote] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      const res = await fetch(url(tenantId));
      if (!res.ok) return setKey(undefined);
      const body = await res.json().catch(() => ({}));
      setKey(body.key ?? null);
    } catch {
      setKey(undefined);
    }
  }, [tenantId]);

  useEffect(() => {
    setEditing(false);
    setError(null);
    setNote(null);
    load();
  }, [load]);

  const problem = passwordProblem({ level: 'everything', password, confirm, hint });
  const forget = () => { setPassword(''); setConfirm(''); setHint(''); };

  async function send(method: 'PUT' | 'DELETE') {
    setBusy(method);
    setError(null);
    setNote(null);
    try {
      const res = await fetch(url(tenantId), {
        method,
        ...(method === 'PUT' && { headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ password, confirm, hint: hint.trim() }) }),
      });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(body.error || `Request failed (${res.status})`);
      setKey(body.key ?? null);
      setEditing(false);
      if (Array.isArray(body.failed) && body.failed.length) setNote(`${body.failed.length} environment(s) could not be reached and still have the previous setting. Try again.`);
      else setNote(method === 'PUT' ? 'Set. Nightly backups made from tonight on are encrypted to this password.' : 'Removed. Nightly backups made from tonight on hold no orders, form submissions or secrets.');
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Something went wrong');
    } finally {
      // The password is kept only until the request is sent
      forget();
      setBusy(null);
    }
  }

  // Not an owner, or the setting could not be read: nothing to show
  if (key === undefined) return null;

  return (
    <div className="space-y-3 rounded-md border p-3 text-sm" data-testid="backup-password-setting">
      <p className="flex items-start gap-2 font-medium">
        <KeyRound className="mt-0.5 h-4 w-4 shrink-0" />
        {key ? (
          <span>
            Backup password set on {new Date(key.set_at).toLocaleDateString()}
            {key.hint ? ` (hint: ${key.hint})` : ''}. Nightly backups since then also hold orders, form submissions and secrets, encrypted.
          </span>
        ) : (
          <span>No backup password. Nightly backups hold content and settings, and no orders, form submissions or secrets.</span>
        )}
      </p>
      {note && <p role="status" className="text-muted-foreground">{note}</p>}
      {error && <p role="alert" className="text-destructive">{error}</p>}

      {!editing ? (
        <div className="flex flex-wrap gap-2">
          <Button variant="outline" size="sm" className="h-11" onClick={() => { setEditing(true); setNote(null); }}>
            {key ? 'Change the backup password' : 'Set a backup password'}
          </Button>
          {key && (
            <Button variant="ghost" size="sm" className="h-11 text-destructive" disabled={busy !== null} onClick={() => send('DELETE')}>
              {busy === 'DELETE' && <Loader2 className="mr-1 h-4 w-4 animate-spin" />} Remove it
            </Button>
          )}
        </div>
      ) : (
        <div className="space-y-3">
          <p className="flex items-start gap-2 font-medium text-destructive">
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
            <span>
              If you lose this password, the encrypted parts of every nightly backup made with it cannot be recovered. Nobody, including the
              people who run this installation, can reset it. It is not stored anywhere.
            </span>
          </p>
          <p className="text-muted-foreground">
            One password for every environment of {tenantName}.{key ? ' A new password applies to backups made from now on: older nightly backups keep needing the password they were made with.' : ''}
          </p>
          <div className="grid gap-3 sm:grid-cols-2">
            <div className="space-y-1">
              <Label htmlFor="tenant-backup-password">Backup password</Label>
              <Input id="tenant-backup-password" type="password" autoComplete="new-password" value={password} onChange={(e) => setPassword(e.target.value)} className="h-11" />
            </div>
            <div className="space-y-1">
              <Label htmlFor="tenant-backup-password-confirm">Type it again</Label>
              <Input id="tenant-backup-password-confirm" type="password" autoComplete="new-password" value={confirm} onChange={(e) => setConfirm(e.target.value)} className="h-11" />
            </div>
          </div>
          <div className="space-y-1">
            <Label htmlFor="tenant-backup-hint">Hint (optional)</Label>
            <Input id="tenant-backup-hint" value={hint} maxLength={200} onChange={(e) => setHint(e.target.value)} className="h-11" />
            <p className="text-xs text-muted-foreground">Stored unencrypted with every backup and shown to anyone who can restore one. Do not put the password in it.</p>
          </div>
          {(password || confirm) && problem && <p role="alert" className="text-destructive">{problem}</p>}
          <div className="flex gap-2">
            <Button className="h-11" disabled={busy !== null || problem !== null} onClick={() => send('PUT')}>
              {busy === 'PUT' && <Loader2 className="mr-2 h-4 w-4 animate-spin" />} Save the backup password
            </Button>
            <Button variant="outline" className="h-11" onClick={() => { setEditing(false); forget(); }}>
              Cancel
            </Button>
          </div>
        </div>
      )}
    </div>
  );
}
