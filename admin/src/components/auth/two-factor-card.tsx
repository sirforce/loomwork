'use client';

/** Spec 069, Profile → Security: one's own two-factor sign-in */
import { useCallback, useEffect, useState } from 'react';
import { ShieldCheck, ShieldOff } from 'lucide-react';
import { toast } from '@/components/ui/toaster';
import { authClient } from '@/lib/auth-client';
import { hardNavigate } from '@/lib/hard-navigate';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { BackupCodes } from './backup-codes';

interface Status {
  enabled: boolean;
  available: boolean;
  backupCodesLeft: number;
  hasPassword: boolean;
  required: { superAdmin: boolean; tenants: string[] };
}

export function TwoFactorCard() {
  const [status, setStatus] = useState<Status | null>(null);
  const [panel, setPanel] = useState<'none' | 'off' | 'codes'>('none');
  const [value, setValue] = useState('');
  const [fresh, setFresh] = useState<string[]>([]);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const load = useCallback(() => {
    fetch('/api/two-factor', { credentials: 'include' })
      .then(async (res) => (res.ok ? ((await res.json()) as Status) : null))
      .then(setStatus)
      .catch(() => setStatus(null));
  }, []);
  useEffect(load, [load]);

  if (!status || !status.available) return null;
  const mustKeep = status.required.superAdmin || status.required.tenants.length > 0;
  const open = (next: typeof panel) => {
    setPanel(next);
    setValue('');
    setError('');
    setFresh([]);
  };

  const turnOff = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError('');
    const res = await fetch('/api/two-factor/disable', { method: 'POST', credentials: 'include', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ code: value }) }).catch(() => null);
    setBusy(false);
    if (!res?.ok) return setError(res?.status === 429 ? 'Too many wrong codes. Try again in 15 minutes.' : res?.status === 401 ? 'That code is not right.' : 'Two-factor sign-in could not be turned off.');
    toast.success('Two-factor sign-in is off', { description: 'Your other sessions were signed out.' });
    open('none');
    load();
  };

  const newCodes = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError('');
    const result = await authClient.twoFactor.generateBackupCodes(status.hasPassword ? { password: value } : ({} as { password: string })).catch(() => null);
    setBusy(false);
    if (!result || result.error || !result.data?.backupCodes) return setError(result?.error?.status === 429 ? 'Too many attempts. Wait a few minutes and try again.' : 'That password is not right.');
    setValue('');
    setFresh(result.data.backupCodes);
    load();
  };

  return (
    <Card className="mt-6">
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          {status.enabled ? <ShieldCheck className="h-5 w-5 text-emerald-600" aria-hidden /> : <ShieldOff className="h-5 w-5 text-muted-foreground" aria-hidden />}
          Two-factor sign-in
        </CardTitle>
        <CardDescription>
          {status.enabled
            ? `On. After your password, Google or a sign-in link, you are asked for a code from your authenticator app. ${status.backupCodesLeft} backup ${status.backupCodesLeft === 1 ? 'code' : 'codes'} left.`
            : 'Off. Turn it on to be asked for a code from an authenticator app on your phone whenever you sign in.'}
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        {!status.enabled && (
          <Button className="h-11" onClick={() => hardNavigate('/two-factor/setup?callbackUrl=%2Fprofile')}>
            Turn on two-factor sign-in
          </Button>
        )}
        {status.enabled && panel === 'none' && (
          <div className="flex flex-wrap gap-2">
            <Button variant="outline" className="h-11" onClick={() => open('codes')}>
              Make new backup codes
            </Button>
            <Button variant="outline" className="h-11" onClick={() => open('off')}>
              Turn off
            </Button>
          </div>
        )}
        {error && (
          <p role="alert" className="text-sm text-destructive">
            {error}
          </p>
        )}
        {panel === 'off' && (
          <form method="post" onSubmit={turnOff} className="space-y-3">
            {mustKeep && (
              <p className="text-sm text-muted-foreground">
                {status.required.superAdmin ? 'Super admins must use two-factor sign-in' : `${status.required.tenants.join(', ')} requires it`}: you will be asked to set it up again.
              </p>
            )}
            <div className="space-y-2">
              <Label htmlFor="two-factor-off-code">A current code from your app, or a backup code</Label>
              <Input id="two-factor-off-code" autoComplete="one-time-code" maxLength={40} className="h-11 font-mono" value={value} onChange={(e) => setValue(e.target.value)} disabled={busy} required />
            </div>
            <p className="text-sm text-muted-foreground">Every other session of yours is signed out.</p>
            <div className="flex gap-2">
              <Button type="submit" variant="destructive" className="h-11" disabled={busy || !value.trim()}>
                {busy ? 'Turning off...' : 'Turn off two-factor sign-in'}
              </Button>
              <Button type="button" variant="ghost" className="h-11" onClick={() => open('none')}>
                Cancel
              </Button>
            </div>
          </form>
        )}
        {panel === 'codes' && fresh.length === 0 && (
          <form method="post" onSubmit={newCodes} className="space-y-3">
            <p className="text-sm text-muted-foreground">The codes you have now stop working.</p>
            {status.hasPassword && (
              <div className="space-y-2">
                <Label htmlFor="two-factor-codes-password">Your password</Label>
                <Input id="two-factor-codes-password" type="password" autoComplete="current-password" className="h-11" value={value} onChange={(e) => setValue(e.target.value)} disabled={busy} required />
              </div>
            )}
            <div className="flex gap-2">
              <Button type="submit" className="h-11" disabled={busy || (status.hasPassword && !value)}>
                {busy ? 'Making...' : 'Make new backup codes'}
              </Button>
              <Button type="button" variant="ghost" className="h-11" onClick={() => open('none')}>
                Cancel
              </Button>
            </div>
          </form>
        )}
        {panel === 'codes' && fresh.length > 0 && (
          <div className="space-y-3">
            <BackupCodes codes={fresh} />
            <Button className="h-11" onClick={() => open('none')}>
              I have saved them
            </Button>
          </div>
        )}
      </CardContent>
    </Card>
  );
}
