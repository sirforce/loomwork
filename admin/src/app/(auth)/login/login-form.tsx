'use client';

import { useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { signIn } from '@/lib/auth-client';
import { hardNavigate } from '@/lib/hard-navigate';
import { Captcha, captchaHeaders, useAuthConfig } from '@/components/auth/captcha';
import { safeCallbackUrl } from '@/lib/safe-callback';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardFooter, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';

export function LoginForm({ demoNotice, linkInvalid = false }: { demoNotice: string | null; linkInvalid?: boolean }) {
  const router = useRouter();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  // A sign-in link that did not work brings its reader back here (spec 069)
  const [error, setError] = useState(linkInvalid ? 'That sign-in link has expired or was already used. Ask for a new one.' : '');
  const [isLoading, setIsLoading] = useState(false);
  // Spec 069: the captcha (when one is configured), and sign-in by emailed link (when email can be sent)
  const config = useAuthConfig();
  const [captcha, setCaptcha] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);
  const [linkSent, setLinkSent] = useState(false);
  const needsCaptcha = !!config?.captcha && !captcha;

  // Back to the page that sent you here (e.g. a link in an email), when it is on this site
  const afterSignIn = () => safeCallbackUrl(new URLSearchParams(window.location.search).get('callbackUrl'));

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setIsLoading(true);

    try {
      const result = await signIn.email({ email, password }, { headers: captchaHeaders(captcha) });
      // A captcha answer works once
      setAttempt((n) => n + 1);

      if (result.error) {
        setError(result.error.status === 429 ? 'Too many attempts. Wait a few minutes and try again.' : result.error.message || 'Invalid credentials');
      } else if ((result.data as { twoFactorRedirect?: boolean } | null)?.twoFactorRedirect) {
        // Spec 069: the password was right; the code from the authenticator app is next
        const back = afterSignIn();
        hardNavigate(back === '/dashboard' ? '/two-factor' : `/two-factor?callbackUrl=${encodeURIComponent(back)}`);
        return;
      } else {
        router.push(afterSignIn());
      }
    } catch {
      setError('An error occurred. Please try again.');
    } finally {
      setIsLoading(false);
    }
  };

  // Spec 069: a link that signs in once. The answer is the same whether or not the address has an account.
  const handleMagicLink = async () => {
    setError('');
    if (!email.trim()) return setError('Enter your email address first.');
    setIsLoading(true);
    try {
      const result = await signIn.magicLink({ email: email.trim(), callbackURL: afterSignIn(), errorCallbackURL: '/login?link=invalid' }, { headers: captchaHeaders(captcha) });
      setAttempt((n) => n + 1);
      if (result.error) setError(result.error.status === 429 ? 'Too many attempts. Wait a few minutes and try again.' : result.error.message || 'The link could not be sent.');
      else setLinkSent(true);
    } catch {
      setError('An error occurred. Please try again.');
    } finally {
      setIsLoading(false);
    }
  };

  const handleGoogleSignIn = async () => {
    setError('');
    setIsLoading(true);

    try {
      await signIn.social({
        provider: 'google',
        callbackURL: afterSignIn(),
      });
    } catch {
      setError('Failed to sign in with Google');
      setIsLoading(false);
    }
  };

  return (
    <Card>
      <CardHeader className="space-y-1">
        <CardTitle className="text-2xl">Sign in</CardTitle>
        <CardDescription>
          Enter your credentials to access your account
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        {demoNotice && (
          <div className="rounded-md border border-dashed bg-muted/40 p-3 text-sm text-muted-foreground" data-testid="demo-visitor-notice">
            {demoNotice}
          </div>
        )}
        {error && (
          <div role="alert" className="rounded-md bg-destructive/10 p-3 text-sm text-destructive">
            {error}
          </div>
        )}
        {linkSent && (
          <div role="status" className="rounded-md border bg-muted/40 p-3 text-sm">
            If {email.trim()} has an account, a sign-in link is on its way. It works for 15 minutes, once.
          </div>
        )}

        <Button
          variant="outline"
          className="w-full"
          onClick={handleGoogleSignIn}
          disabled={isLoading}
        >
          <svg className="mr-2 h-4 w-4" viewBox="0 0 24 24">
            <path
              d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z"
              fill="#4285F4"
            />
            <path
              d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z"
              fill="#34A853"
            />
            <path
              d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.07H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.93l2.85-2.22.81-.62z"
              fill="#FBBC05"
            />
            <path
              d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.07l3.66 2.84c.87-2.6 3.3-4.53 6.16-4.53z"
              fill="#EA4335"
            />
          </svg>
          Continue with Google
        </Button>

        <div className="relative">
          <div className="absolute inset-0 flex items-center">
            <span className="w-full border-t" />
          </div>
          <div className="relative flex justify-center text-xs uppercase">
            <span className="bg-background px-2 text-muted-foreground">
              Or continue with
            </span>
          </div>
        </div>

        <form method="post" onSubmit={handleSubmit} className="space-y-4">
          <div className="space-y-2">
            <Label htmlFor="email">Email</Label>
            <Input
              id="email"
              type="email"
              placeholder="name@example.com"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              required
              disabled={isLoading}
            />
          </div>
          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <Label htmlFor="password">Password</Label>
              <Link
                href="/forgot-password"
                className="text-sm text-muted-foreground hover:text-primary"
              >
                Forgot password?
              </Link>
            </div>
            <Input
              id="password"
              type="password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              required
              disabled={isLoading}
            />
          </div>
          <Captcha config={config?.captcha ?? null} onToken={setCaptcha} attempt={attempt} />
          <Button type="submit" className="w-full" disabled={isLoading || needsCaptcha}>
            {isLoading ? 'Signing in...' : 'Sign in'}
          </Button>
          {config?.magicLink && (
            <Button type="button" variant="outline" className="w-full" disabled={isLoading || needsCaptcha} onClick={() => void handleMagicLink()}>
              Email me a sign-in link
            </Button>
          )}
        </form>
      </CardContent>
      <CardFooter>
        <p className="text-center text-sm text-muted-foreground w-full">
          Don&apos;t have an account?{' '}
          <Link href="/register" className="text-primary hover:underline">
            Sign up
          </Link>
        </p>
      </CardFooter>
    </Card>
  );
}
