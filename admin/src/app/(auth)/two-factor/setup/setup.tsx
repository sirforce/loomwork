'use client';

import { useEffect, useMemo, useState } from 'react';
import { renderSVG } from 'uqr';
import { authClient, signOut } from '@/lib/auth-client';
import { safeCallbackUrl } from '@/lib/safe-callback';
import { hardNavigate } from '@/lib/hard-navigate';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardFooter, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { CodeInput } from '@/components/auth/code-input';
import { BackupCodes } from '@/components/auth/backup-codes';
import { codeError } from '../challenge';

interface Status {
  enabled: boolean;
  available: boolean;
  sessionVerified: boolean;
  hasPassword: boolean;
  required: { superAdmin: boolean; tenants: string[] };
}
interface Tenant {
  id: string;
  name: string;
}

/** Why this person is here, in a sentence */
export function requiredReason(required: Status['required']): string | null {
  if (required.superAdmin) return 'Super admins must use two-factor sign-in.';
  if (required.tenants.length === 1) return `${required.tenants[0]} requires two-factor sign-in of its members.`;
  if (required.tenants.length > 1) return `${required.tenants.slice(0, -1).join(', ')} and ${required.tenants.at(-1)} require two-factor sign-in of their members.`;
  return null;
}

/** The secret in an authenticator address, in groups of four for typing */
export function secretForTyping(uri: string): string {
  try {
    return (new URL(uri).searchParams.get('secret') ?? '').replace(/(.{4})/g, '$1 ').trim();
  } catch {
    return '';
  }
}

export function TwoFactorSetup() {
  const [status, setStatus] = useState<Status | null>(null);
  const [step, setStep] = useState<'start' | 'scan' | 'codes'>('start');
  const [password, setPassword] = useState('');
  const [uri, setUri] = useState('');
  const [backupCodes, setBackupCodes] = useState<string[]>([]);
  const [code, setCode] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [others, setOthers] = useState<Tenant[]>([]);

  const next = () => safeCallbackUrl(new URLSearchParams(window.location.search).get('callbackUrl'));

  useEffect(() => {
    let alive = true;
    fetch('/api/two-factor', { credentials: 'include' })
      .then(async (res) => {
        if (res.status === 401) return hardNavigate('/login');
        const answer = (await res.json()) as Status;
        if (!alive) return;
        // Already on: this session may still owe its code
        if (answer.enabled) return hardNavigate(answer.sessionVerified ? next() : '/two-factor');
        setStatus(answer);
      })
      .catch(() => alive && setError('Your account could not be read. Reload the page.'));
    return () => {
      alive = false;
    };
  }, []);

  // Someone asked to set it up because of one tenant can go to another instead (not a super admin)
  useEffect(() => {
    if (!status || status.required.superAdmin || status.required.tenants.length === 0) return;
    fetch('/api/session/tenants', { credentials: 'include' })
      .then(async (res) => (res.ok ? ((await res.json()) as { tenants?: Array<Tenant & { requireTwoFactor?: boolean }> }) : { tenants: [] }))
      .then((answer) => setOthers((answer.tenants ?? []).filter((t) => !status.required.tenants.includes(t.name))))
      .catch(() => {});
  }, [status]);

  const qr = useMemo(() => (uri ? renderSVG(uri, { border: 2, ecc: 'M' }) : ''), [uri]);

  const start = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setBusy(true);
    try {
      const result = await authClient.twoFactor.enable(status?.hasPassword ? { password } : ({} as { password: string }));
      const started = result.data && result.data.method === 'totp' ? result.data : null;
      if (result.error || !started) {
        setError(result.error?.status === 429 ? 'Too many attempts. Wait a few minutes and try again.' : status?.hasPassword ? 'That password is not right.' : 'Two-factor sign-in could not be started. Try again.');
      } else {
        setUri(started.totpURI);
        setBackupCodes(started.backupCodes);
        setPassword('');
        setStep('scan');
      }
    } catch {
      setError('Something went wrong. Try again.');
    }
    setBusy(false);
  };

  const verify = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setBusy(true);
    try {
      const result = await authClient.twoFactor.verifyTotp({ code });
      if (result.error) {
        setError(codeError(result.error));
        setCode('');
      } else {
        setUri('');
        setStep('codes');
      }
    } catch {
      setError('Something went wrong. Try again.');
    }
    setBusy(false);
  };

  const switchTo = async (tenantId: string) => {
    setBusy(true);
    const res = await fetch('/api/session/switch', { method: 'POST', credentials: 'include', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ tenantId }) }).catch(() => null);
    if (res?.ok) return hardNavigate('/dashboard');
    setError('That tenant could not be opened.');
    setBusy(false);
  };

  const reason = status ? requiredReason(status.required) : null;

  if (status && !status.available) {
    return (
      <Card>
        <CardHeader>
          <CardTitle className="text-2xl">Two-factor sign-in</CardTitle>
          <CardDescription>This is a shared, read-only demo account. It has no two-factor sign-in.</CardDescription>
        </CardHeader>
        <CardFooter>
          <Button className="h-11 w-full" onClick={() => hardNavigate('/dashboard')}>
            Back to the dashboard
          </Button>
        </CardFooter>
      </Card>
    );
  }

  return (
    <Card>
      <CardHeader className="space-y-1">
        <CardTitle className="text-2xl">{step === 'codes' ? 'Save your backup codes' : 'Set up two-factor sign-in'}</CardTitle>
        <CardDescription>
          {step === 'start' && (reason ?? 'After your password, you will be asked for a code from an authenticator app on your phone.')}
          {step === 'scan' && 'Scan this with an authenticator app, then enter the code it shows.'}
          {step === 'codes' && 'Two-factor sign-in is on. Each of these codes signs you in once if you do not have your phone.'}
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        {error && (
          <div role="alert" className="rounded-md bg-destructive/10 p-3 text-sm text-destructive">
            {error}
          </div>
        )}

        {step === 'start' && (
          <form method="post" onSubmit={start} className="space-y-4">
            {reason && <p className="text-sm text-muted-foreground">You need an authenticator app on your phone. It takes a minute.</p>}
            {status?.hasPassword && (
              <div className="space-y-2">
                <Label htmlFor="current-password">Your password</Label>
                <Input id="current-password" type="password" autoComplete="current-password" className="h-11" value={password} onChange={(e) => setPassword(e.target.value)} disabled={busy} required />
              </div>
            )}
            <Button type="submit" className="h-11 w-full" disabled={busy || !status}>
              {busy ? 'Starting...' : 'Continue'}
            </Button>
          </form>
        )}

        {step === 'scan' && (
          <form method="post" onSubmit={verify} className="space-y-4">
            {/* A QR code is dark on light whatever the theme, or phones cannot read it */}
            <div className="mx-auto w-52 rounded-md bg-white p-2" role="img" aria-label="QR code for your authenticator app" dangerouslySetInnerHTML={{ __html: qr }} />
            <div className="space-y-1 text-center">
              <p className="text-xs text-muted-foreground">Cannot scan it? Enter this key in the app:</p>
              <p className="break-all font-mono text-sm" data-testid="totp-secret">
                {secretForTyping(uri)}
              </p>
            </div>
            <CodeInput id="code" value={code} onChange={setCode} disabled={busy} />
            <Button type="submit" className="h-11 w-full" disabled={busy || code.length !== 6}>
              {busy ? 'Checking...' : 'Turn on two-factor sign-in'}
            </Button>
          </form>
        )}

        {step === 'codes' && (
          <>
            <BackupCodes codes={backupCodes} />
            <Button className="h-11 w-full" onClick={() => hardNavigate(next())}>
              I have saved them
            </Button>
          </>
        )}
      </CardContent>
      {step !== 'codes' && (
        <CardFooter className="flex flex-col gap-2">
          {others.length > 0 && (
            <div className="w-full space-y-2">
              <p className="text-sm text-muted-foreground">Or go to a tenant that does not require it:</p>
              {others.map((t) => (
                <Button key={t.id} type="button" variant="outline" className="h-11 w-full" disabled={busy} onClick={() => void switchTo(t.id)}>
                  {t.name}
                </Button>
              ))}
            </div>
          )}
          {reason ? (
            <Button type="button" variant="ghost" className="h-11 w-full text-muted-foreground" onClick={() => void signOut().then(() => hardNavigate('/login'))}>
              Sign out
            </Button>
          ) : (
            <Button type="button" variant="ghost" className="h-11 w-full text-muted-foreground" onClick={() => hardNavigate(next())}>
              Not now
            </Button>
          )}
        </CardFooter>
      )}
    </Card>
  );
}
