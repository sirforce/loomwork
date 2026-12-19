'use client';

import { useEffect, useState } from 'react';
import { AlertCircle, CheckCircle2, Copy, KeyRound, RefreshCw, Trash2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Label } from '@/components/ui/label';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { proxyFetch } from '@/lib/proxy-fetch';
import type { VisitorAccessStatus } from '@/lib/content-access';

const API = '/api/cms/admin/visitor-access';
const JSON_HEADERS = { 'Content-Type': 'application/json' };
const GRACE = [
  { hours: 24, label: 'for 24 hours' },
  { hours: 1, label: 'for 1 hour' },
  { hours: 72, label: 'for 3 days' },
  { hours: 168, label: 'for 7 days' },
  { hours: 0, label: 'not at all (sites using it stop at once)' },
];

const when = (iso: string) => new Date(iso).toLocaleString('en-US', { dateStyle: 'medium', timeStyle: 'short' });

export default function VisitorAccessPage() {
  const [status, setStatus] = useState<VisitorAccessStatus | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  /** A secret that was just made: shown once */
  const [secret, setSecret] = useState<string | null>(null);
  const [copied, setCopied] = useState<string | null>(null);
  const [confirm, setConfirm] = useState<'rotate' | 'remove' | null>(null);
  const [grace, setGrace] = useState(24);

  useEffect(() => {
    let alive = true;
    void (async () => {
      try {
        const response = await proxyFetch(`${API}/`, { credentials: 'include' });
        if (!alive) return;
        if (!response.ok) {
          setError(response.status === 403 ? 'Only Admins and Owners can manage visitor access.' : response.status === 401 ? 'Your session has expired. Please sign in again.' : 'Could not load visitor access.');
          return;
        }
        setStatus(((await response.json()) as { data: VisitorAccessStatus }).data);
      } catch {
        if (alive) setError('Could not load visitor access.');
      } finally {
        if (alive) setLoading(false);
      }
    })();
    return () => {
      alive = false;
    };
  }, []);

  async function act(method: 'POST' | 'DELETE', path: string, body?: object) {
    setBusy(true);
    setError(null);
    try {
      const response = await proxyFetch(`${API}/${path}`, { method, credentials: 'include', ...(body && { headers: JSON_HEADERS, body: JSON.stringify(body) }) });
      const answer = (await response.json().catch(() => ({}))) as { data?: VisitorAccessStatus; message?: string };
      if (!response.ok || !answer.data) {
        setError(answer.message ?? 'That did not work. Nothing was changed.');
        return;
      }
      const { signing_secret: made, ...rest } = answer.data;
      setStatus(rest);
      if (made) setSecret(made);
    } catch {
      setError('That did not work. Nothing was changed.');
    } finally {
      setBusy(false);
      setConfirm(null);
    }
  }

  async function copy(text: string, what: string) {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(what);
      setTimeout(() => setCopied(null), 2000);
    } catch {
      setCopied(null);
    }
  }

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold">Visitor access</h1>
        <p className="text-muted-foreground max-w-2xl">
          Pages, posts and collection items can be restricted to visitors who hold an access tag. Your site signs its visitors in, and tells the API which tags a visitor holds with a short-lived token it signs with the secret below.
        </p>
      </div>

      {error && (
        <div className="flex items-start gap-2 rounded-md border border-destructive/50 bg-destructive/10 p-3 text-sm text-destructive" role="alert">
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
          <span>{error}</span>
        </div>
      )}

      {loading ? (
        <p className="text-sm text-muted-foreground">Loading…</p>
      ) : status ? (
        <>
          <Card>
            <CardHeader>
              <CardTitle className="flex items-center gap-2">
                <KeyRound className="h-5 w-5" aria-hidden="true" />
                Signing secret
              </CardTitle>
              <CardDescription>
                {status.configured
                  ? 'This environment accepts visitor tokens signed with its secret.'
                  : 'This environment has no signing secret. Restricted content is visible only in the Admin UI and to preview reads.'}
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-4">
              <div>
                <Label className="text-sm text-muted-foreground">Environment id (the token&apos;s audience)</Label>
                <div className="flex flex-wrap items-center gap-2">
                  <code className="rounded bg-muted px-2 py-1 text-sm break-all">{status.audience}</code>
                  <Button type="button" variant="outline" size="sm" className="min-h-11" onClick={() => copy(status.audience, 'audience')}>
                    <Copy className="mr-2 h-4 w-4" aria-hidden="true" />
                    {copied === 'audience' ? 'Copied' : 'Copy'}
                  </Button>
                </div>
              </div>

              {status.secret ? (
                <dl className="grid gap-2 text-sm sm:grid-cols-2">
                  <div>
                    <dt className="text-muted-foreground">Current secret</dt>
                    <dd className="font-mono">lwv_…{status.secret.hint}</dd>
                  </div>
                  <div>
                    <dt className="text-muted-foreground">Made</dt>
                    <dd>{when(status.secret.created_at)}</dd>
                  </div>
                  {status.previous && (
                    <div className="sm:col-span-2">
                      <dt className="text-muted-foreground">Replaced secret, still accepted</dt>
                      <dd>
                        <span className="font-mono">lwv_…{status.previous.hint}</span> until {when(status.previous.expires_at)}
                      </dd>
                    </div>
                  )}
                </dl>
              ) : null}

              <div className="flex flex-wrap gap-2">
                {!status.configured ? (
                  <Button type="button" className="min-h-11" onClick={() => act('POST', 'secret/')} disabled={busy}>
                    Make a signing secret
                  </Button>
                ) : (
                  <>
                    <Button type="button" variant="outline" className="min-h-11" onClick={() => setConfirm('rotate')} disabled={busy}>
                      <RefreshCw className="mr-2 h-4 w-4" aria-hidden="true" />
                      Replace the secret
                    </Button>
                    {status.previous && (
                      <Button type="button" variant="outline" className="min-h-11" onClick={() => act('DELETE', 'secret/previous/')} disabled={busy}>
                        Stop accepting the replaced one now
                      </Button>
                    )}
                    <Button type="button" variant="outline" className="min-h-11 text-destructive" onClick={() => setConfirm('remove')} disabled={busy}>
                      <Trash2 className="mr-2 h-4 w-4" aria-hidden="true" />
                      Remove
                    </Button>
                  </>
                )}
              </div>
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle>On your site</CardTitle>
              <CardDescription>Server side only: the secret must never reach a browser.</CardDescription>
            </CardHeader>
            <CardContent className="space-y-3 text-sm">
              <pre className="overflow-x-auto rounded-md bg-muted p-3 text-xs"><code>{`import { createClient, signVisitorClaims } from '@loomwork-cms/client';

const claims = await signVisitorClaims({
  secret: process.env.LOOMWORK_VISITOR_SECRET!,
  audience: '${status.audience}',
  subject: user.id,
  tags: ['members'],
});
const page = await cms.withVisitor(claims).pages.getOrNull('guide', slug);`}</code></pre>
              <ul className="list-disc space-y-1 pl-5 text-muted-foreground">
                <li>A token lives at most 15 minutes. Sign one per request.</li>
                <li>Never cache a page that was read with a visitor&apos;s token for other visitors.</li>
                <li>Images and files stay public: a restricted page&apos;s media can be opened by anyone who has the address.</li>
              </ul>
            </CardContent>
          </Card>
        </>
      ) : null}

      <Dialog open={secret !== null} onOpenChange={(open) => !open && setSecret(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Your signing secret</DialogTitle>
            <DialogDescription>Copy it now and store it where your site&apos;s server reads its settings. It is not shown again.</DialogDescription>
          </DialogHeader>
          <code className="block rounded bg-muted p-3 text-sm break-all" data-testid="visitor-secret">{secret}</code>
          <DialogFooter>
            <Button type="button" variant="outline" className="min-h-11" onClick={() => secret && copy(secret, 'secret')}>
              {copied === 'secret' ? <CheckCircle2 className="mr-2 h-4 w-4" aria-hidden="true" /> : <Copy className="mr-2 h-4 w-4" aria-hidden="true" />}
              {copied === 'secret' ? 'Copied' : 'Copy'}
            </Button>
            <Button type="button" className="min-h-11" onClick={() => setSecret(null)}>
              I have stored it
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={confirm === 'rotate'} onOpenChange={(open) => !open && setConfirm(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Replace the signing secret?</DialogTitle>
            <DialogDescription>You get a new secret to put on your site. Choose how long tokens signed with the current one keep working, so the site has time to change over.</DialogDescription>
          </DialogHeader>
          <div className="space-y-2">
            <Label htmlFor="grace">Keep accepting the current secret</Label>
            <select id="grace" className="min-h-11 w-full rounded-md border bg-background px-3 text-sm" value={grace} onChange={(e) => setGrace(Number(e.target.value))}>
              {GRACE.map((g) => (
                <option key={g.hours} value={g.hours}>{g.label}</option>
              ))}
            </select>
          </div>
          <DialogFooter>
            <Button type="button" variant="outline" className="min-h-11" onClick={() => setConfirm(null)}>Cancel</Button>
            <Button type="button" className="min-h-11" onClick={() => act('POST', 'secret/rotate/', { grace_hours: grace })} disabled={busy}>Replace</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={confirm === 'remove'} onOpenChange={(open) => !open && setConfirm(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Remove the signing secret?</DialogTitle>
            <DialogDescription>Every visitor token stops working at once, and no visitor can read restricted content until you make a new secret and put it on your site. The content itself is not changed.</DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button type="button" variant="outline" className="min-h-11" onClick={() => setConfirm(null)}>Cancel</Button>
            <Button type="button" variant="destructive" className="min-h-11" onClick={() => act('DELETE', 'secret/')} disabled={busy}>Remove</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
