'use client';

import { useState } from 'react';
import { authClient, signOut } from '@/lib/auth-client';
import { safeCallbackUrl } from '@/lib/safe-callback';
import { hardNavigate } from '@/lib/hard-navigate';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardFooter, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { CodeInput } from '@/components/auth/code-input';

/** What to say for the library's answers to a code */
export function codeError(error: { status?: number; code?: string; message?: string } | null | undefined): string {
  if (!error) return '';
  if (error.status === 429) return error.code === 'ACCOUNT_TEMPORARILY_LOCKED' ? 'Too many wrong codes. Try again in 15 minutes.' : 'Too many attempts. Wait a few minutes and try again.';
  if (error.code === 'INVALID_TWO_FACTOR_COOKIE' || error.code === 'TOO_MANY_ATTEMPTS_REQUEST_NEW_CODE') return 'This sign-in took too long, or had too many wrong codes. Sign in again.';
  return 'That code is not right. Codes change every 30 seconds, and each works once.';
}

export function TwoFactorChallenge() {
  const [code, setCode] = useState('');
  const [backup, setBackup] = useState(false);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setBusy(true);
    try {
      const result = backup ? await authClient.twoFactor.verifyBackupCode({ code: code.trim() }) : await authClient.twoFactor.verifyTotp({ code });
      if (result.error) {
        setError(codeError(result.error));
        setCode('');
      } else {
        // A full page load: the next page is checked by the server with the session as it is now
        hardNavigate(safeCallbackUrl(new URLSearchParams(window.location.search).get('callbackUrl')));
        return;
      }
    } catch {
      setError('Something went wrong. Try again.');
    }
    setBusy(false);
  };

  return (
    <Card>
      <CardHeader className="space-y-1">
        <CardTitle className="text-2xl">Two-factor sign-in</CardTitle>
        <CardDescription>{backup ? 'Enter one of your backup codes. Each works once.' : 'Enter the code your authenticator app shows for Loomwork.'}</CardDescription>
      </CardHeader>
      <CardContent>
        <form method="post" onSubmit={submit} className="space-y-4">
          {error && (
            <div role="alert" className="rounded-md bg-destructive/10 p-3 text-sm text-destructive">
              {error}
            </div>
          )}
          {backup ? (
            <div className="space-y-2">
              <Label htmlFor="backup-code">Backup code</Label>
              <Input id="backup-code" autoComplete="off" autoCapitalize="none" spellCheck={false} maxLength={40} className="h-11 font-mono" value={code} onChange={(e) => setCode(e.target.value)} disabled={busy} autoFocus required />
            </div>
          ) : (
            <CodeInput id="code" value={code} onChange={setCode} disabled={busy} />
          )}
          <Button type="submit" className="h-11 w-full" disabled={busy || (backup ? !code.trim() : code.length !== 6)}>
            {busy ? 'Checking...' : 'Continue'}
          </Button>
        </form>
      </CardContent>
      <CardFooter className="flex flex-col gap-2">
        <Button
          type="button"
          variant="ghost"
          className="h-11 w-full"
          onClick={() => {
            setBackup(!backup);
            setCode('');
            setError('');
          }}
        >
          {backup ? 'Use the authenticator app instead' : 'Use a backup code instead'}
        </Button>
        <Button type="button" variant="ghost" className="h-11 w-full text-muted-foreground" onClick={() => void signOut().then(() => hardNavigate('/login'))}>
          Sign in as someone else
        </Button>
        <p className="text-center text-xs text-muted-foreground">Lost your phone and your backup codes? Ask an administrator of this installation to reset two-factor sign-in for you.</p>
      </CardFooter>
    </Card>
  );
}
