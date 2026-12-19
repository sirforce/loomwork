'use client';

import { useEffect, useState } from 'react';
import { AlertCircle, CheckCircle2, Copy, KeyRound, Pencil, Play, Plus, RefreshCw, ShieldCheck, Trash2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Badge } from '@/components/ui/badge';
import { Switch } from '@/components/ui/switch';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { DeleteConfirmDialog } from '@/components/shared/delete-confirm-dialog';
import { proxyFetch } from '@/lib/proxy-fetch';
import {
  EMPTY_GATE,
  describeTest,
  gateEventGroups,
  gateFormProblems,
  hasFormsEvent,
  hooksError,
  type Gate,
  type GateForm,
  type GateTestResult,
  type HooksOverview,
} from '@/lib/hooks-settings';

const API = '/api/cms/admin/hooks';
const JSON_HEADERS = { 'Content-Type': 'application/json' };

export default function HooksPage() {
  const [overview, setOverview] = useState<HooksOverview | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  /** The gate being added (id null) or edited */
  const [editing, setEditing] = useState<{ id: string | null; form: GateForm } | null>(null);
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [toDelete, setToDelete] = useState<Gate | null>(null);
  const [toRotate, setToRotate] = useState<Gate | null>(null);
  /** A secret that was just made: shown once */
  const [secret, setSecret] = useState<{ name: string; value: string } | null>(null);
  const [copied, setCopied] = useState(false);
  const [testing, setTesting] = useState<string | null>(null);
  const [tests, setTests] = useState<Record<string, GateTestResult | { failed: string }>>({});

  /** Bumped to read the hooks again after a change */
  const [version, setVersion] = useState(0);
  const load = () => setVersion((v) => v + 1);

  useEffect(() => {
    let alive = true;
    void (async () => {
      try {
        const response = await proxyFetch(`${API}/`, { credentials: 'include' });
        if (!alive) return;
        if (!response.ok) {
          setError(
            response.status === 401
              ? 'Your session has expired. Please sign in again.'
              : response.status === 400
                ? 'Select a tenant and environment to manage its hooks.'
                : response.status === 403
                  ? 'Hooks are managed by Admins and Owners, and the environment needs an active write API key.'
                  : await hooksError(response, 'The hooks could not be loaded.')
          );
          return;
        }
        setOverview(((await response.json()) as { data: HooksOverview }).data);
        setError(null);
      } catch {
        if (alive) setError('The hooks could not be loaded. Make sure the CMS API is running.');
      } finally {
        if (alive) setLoading(false);
      }
    })();
    return () => {
      alive = false;
    };
  }, [version]);

  const send = (path: string, method: string, body?: object) =>
    proxyFetch(`${API}${path}`, { method, credentials: 'include', ...(body && { headers: JSON_HEADERS, body: JSON.stringify(body) }) });

  async function save() {
    if (!editing) return;
    const problems = gateFormProblems(editing.form);
    if (problems.length) {
      setFormError(problems[0]!);
      return;
    }
    setSaving(true);
    setFormError(null);
    try {
      const form = { ...editing.form, name: editing.form.name.trim(), url: editing.form.url.trim() };
      const response = editing.id ? await send(`/gates/${editing.id}/`, 'PATCH', form) : await send('/gates/', 'POST', form.events.length ? form : { ...form, events: undefined });
      if (!response.ok) {
        setFormError(await hooksError(response, 'The gate could not be saved.'));
        return;
      }
      const gate = ((await response.json()) as { data: Gate }).data;
      if (gate.secret) setSecret({ name: gate.name, value: gate.secret });
      setEditing(null);
      load();
    } finally {
      setSaving(false);
    }
  }

  async function toggle(gate: Gate) {
    const response = await send(`/gates/${gate.id}/`, 'PATCH', { is_active: !gate.is_active });
    if (!response.ok) setError(await hooksError(response, 'The gate could not be changed.'));
    load();
  }

  async function remove() {
    if (!toDelete) return;
    const response = await send(`/gates/${toDelete.id}/`, 'DELETE');
    if (!response.ok) setError(await hooksError(response, 'The gate could not be deleted.'));
    setToDelete(null);
    load();
  }

  async function rotate() {
    if (!toRotate) return;
    const response = await send(`/gates/${toRotate.id}/rotate-secret/`, 'POST');
    if (response.ok) {
      const gate = ((await response.json()) as { data: Gate }).data;
      if (gate.secret) setSecret({ name: gate.name, value: gate.secret });
    } else setError(await hooksError(response, 'The secret could not be rotated.'));
    setToRotate(null);
  }

  async function test(gate: Gate) {
    setTesting(gate.id);
    try {
      const response = await send(`/gates/${gate.id}/test/`, 'POST', {});
      const result = response.ok ? ((await response.json()) as { data: GateTestResult }).data : { failed: await hooksError(response, 'The test could not be sent.') };
      setTests((all) => ({ ...all, [gate.id]: result }));
    } finally {
      setTesting(null);
    }
  }

  async function copySecret() {
    if (!secret) return;
    await navigator.clipboard.writeText(secret.value);
    setCopied(true);
  }

  const groups = gateEventGroups(overview?.events ?? []);
  const form = editing?.form;
  const setForm = (patch: Partial<GateForm>) => setEditing((e) => (e ? { ...e, form: { ...e.form, ...patch } } : e));

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight">Hooks</h1>
          <p className="text-muted-foreground">
            Hooks run around an action. A gate is asked before content is written, a response is stored or a review is decided, and can refuse it.
          </p>
        </div>
        <Button onClick={() => { setFormError(null); setEditing({ id: null, form: EMPTY_GATE }); }} disabled={!overview} className="min-h-11">
          <Plus className="mr-2 h-4 w-4" />
          Add HTTP gate
        </Button>
      </div>

      {error && (
        <div role="alert" className="flex items-center gap-2 rounded-md border border-destructive/50 bg-destructive/10 p-3 text-sm text-destructive">
          <AlertCircle className="h-4 w-4 shrink-0" />
          {error}
        </div>
      )}

      <section aria-labelledby="gates-heading" className="space-y-3">
        <h2 id="gates-heading" className="text-lg font-semibold">HTTP gates</h2>
        {loading ? (
          <p className="text-sm text-muted-foreground">Loading…</p>
        ) : !overview?.gates.length ? (
          <Card>
            <CardContent className="py-8 text-center text-sm text-muted-foreground">
              No HTTP gates yet. A gate is an address of yours that Loomwork asks, with a signed request, before an action goes ahead.
            </CardContent>
          </Card>
        ) : (
          overview.gates.map((gate) => {
            const result = tests[gate.id];
            const said = result && !('failed' in result) ? describeTest(result) : null;
            return (
              <Card key={gate.id}>
                <CardHeader className="flex flex-row flex-wrap items-start justify-between gap-3 space-y-0">
                  <div className="min-w-0 space-y-1">
                    <CardTitle className="flex flex-wrap items-center gap-2 text-base">
                      {gate.name}
                      {gate.is_active ? <Badge className="gap-1"><CheckCircle2 className="h-3 w-3" />On</Badge> : <Badge variant="secondary">Off</Badge>}
                      <Badge variant={gate.fail_mode === 'closed' ? 'outline' : 'destructive'}>
                        {gate.fail_mode === 'closed' ? 'Refuses if it cannot answer' : 'Allows if it cannot answer'}
                      </Badge>
                    </CardTitle>
                    <CardDescription className="break-all font-mono text-xs">{gate.url}</CardDescription>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <Switch checked={gate.is_active} onCheckedChange={() => void toggle(gate)} aria-label={`${gate.name}: ${gate.is_active ? 'switch off' : 'switch on'}`} />
                    <Button variant="outline" size="sm" className="min-h-11" onClick={() => void test(gate)} disabled={testing === gate.id}>
                      {testing === gate.id ? <RefreshCw className="mr-2 h-4 w-4 animate-spin" /> : <Play className="mr-2 h-4 w-4" />}
                      Test
                    </Button>
                    <Button variant="outline" size="sm" className="min-h-11" onClick={() => { setFormError(null); setEditing({ id: gate.id, form: { name: gate.name, url: gate.url, events: gate.events, timeout_ms: gate.timeout_ms, fail_mode: gate.fail_mode, priority: gate.priority, include_answers: gate.include_answers } }); }}>
                      <Pencil className="mr-2 h-4 w-4" />
                      Edit
                    </Button>
                    <Button variant="outline" size="sm" className="min-h-11" onClick={() => setToRotate(gate)}>
                      <KeyRound className="mr-2 h-4 w-4" />
                      New secret
                    </Button>
                    <Button variant="ghost" size="sm" className="min-h-11 min-w-11" onClick={() => setToDelete(gate)} aria-label={`Delete ${gate.name}`}>
                      <Trash2 className="h-4 w-4 text-destructive" />
                    </Button>
                  </div>
                </CardHeader>
                <CardContent className="space-y-2">
                  <div className="flex flex-wrap gap-1">
                    {gate.events.length ? gate.events.map((event) => <Badge key={event} variant="outline" className="font-mono text-xs">{event}</Badge>) : <span className="text-xs text-muted-foreground">No events: only a form pipeline&apos;s hook step calls it.</span>}
                  </div>
                  <p className="text-xs text-muted-foreground">
                    Timeout {gate.timeout_ms} ms · priority {gate.priority}
                    {gate.include_answers ? ' · receives form answers' : ''}
                  </p>
                  {result && (
                    <p role="status" className={`text-sm ${said?.tone === 'ok' ? 'text-emerald-700 dark:text-emerald-400' : said?.tone === 'refused' ? 'text-amber-700 dark:text-amber-400' : 'text-destructive'}`}>
                      {'failed' in result ? result.failed : `Test (${result.event}): ${said!.text}`}
                    </p>
                  )}
                </CardContent>
              </Card>
            );
          })
        )}
      </section>

      <section aria-labelledby="code-heading" className="space-y-3">
        <h2 id="code-heading" className="text-lg font-semibold">Code hooks</h2>
        <Card>
          <CardContent className="space-y-3 py-4">
            <p className="text-sm text-muted-foreground">
              Code hooks are files installed by whoever runs the server (<code>HOOKS_DIR</code>, <code>HOOKS_ENABLED</code>). They are listed here and cannot be changed from the Admin UI.
            </p>
            {!overview?.code_hooks.length ? (
              <p className="text-sm">None apply to this environment.</p>
            ) : (
              <ul className="divide-y">
                {overview.code_hooks.map((hook) => (
                  <li key={hook.name} className="flex flex-wrap items-center gap-2 py-2 text-sm">
                    <ShieldCheck className="h-4 w-4 text-muted-foreground" aria-hidden />
                    <span className="font-medium">{hook.name}</span>
                    <Badge variant="secondary">{hook.kind}</Badge>
                    <span className="text-muted-foreground">priority {hook.priority} · {hook.file}</span>
                    <span className="flex w-full flex-wrap gap-1">
                      {hook.events.map((event) => <Badge key={event} variant="outline" className="font-mono text-xs">{event}</Badge>)}
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </CardContent>
        </Card>
      </section>

      <Dialog open={!!editing} onOpenChange={(open) => !open && setEditing(null)}>
        <DialogContent className="max-w-2xl">
          <DialogHeader>
            <DialogTitle>{editing?.id ? 'Edit HTTP gate' : 'Add HTTP gate'}</DialogTitle>
            <DialogDescription>Loomwork sends a signed request to the address and waits for {'{ "allow": true }'} or {'{ "allow": false, "message": "…" }'}.</DialogDescription>
          </DialogHeader>
          {form && (
            <div className="space-y-4">
              <div className="space-y-2">
                <Label htmlFor="gate-name">Name</Label>
                <Input id="gate-name" value={form.name} maxLength={100} onChange={(e) => setForm({ name: e.target.value })} />
              </div>
              <div className="space-y-2">
                <Label htmlFor="gate-url">Address</Label>
                <Input id="gate-url" type="url" placeholder="https://example.com/loomwork/gate" value={form.url} maxLength={2048} onChange={(e) => setForm({ url: e.target.value })} />
              </div>
              <fieldset className="space-y-3">
                <legend className="text-sm font-medium">Ask it</legend>
                {groups.map((group) => (
                  <div key={group.label} className="space-y-1">
                    <p className="text-xs font-medium uppercase tracking-wide text-muted-foreground">{group.label}</p>
                    <div className="grid gap-x-4 sm:grid-cols-2">
                      {group.events.map((event) => (
                        <label key={event.name} className="flex min-h-11 items-center gap-2 text-sm">
                          <input
                            type="checkbox"
                            className="h-4 w-4"
                            checked={form.events.includes(event.name)}
                            onChange={(e) => setForm({ events: e.target.checked ? [...form.events, event.name] : form.events.filter((x) => x !== event.name) })}
                          />
                          {event.label}
                        </label>
                      ))}
                    </div>
                  </div>
                ))}
                <p className="text-xs text-muted-foreground">With nothing chosen, only a form pipeline&apos;s hook step calls the gate.</p>
              </fieldset>
              <div className="grid gap-4 sm:grid-cols-3">
                <div className="space-y-2">
                  <Label htmlFor="gate-fail">If it cannot answer</Label>
                  <select id="gate-fail" className="h-11 w-full rounded-md border bg-background px-3 text-sm" value={form.fail_mode} onChange={(e) => setForm({ fail_mode: e.target.value === 'open' ? 'open' : 'closed' })}>
                    <option value="closed">Refuse the action</option>
                    <option value="open">Allow the action</option>
                  </select>
                </div>
                <div className="space-y-2">
                  <Label htmlFor="gate-timeout">Timeout (ms)</Label>
                  <Input id="gate-timeout" inputMode="numeric" value={String(form.timeout_ms)} onChange={(e) => setForm({ timeout_ms: Number(e.target.value.replace(/\D/g, '')) || 0 })} />
                </div>
                <div className="space-y-2">
                  <Label htmlFor="gate-priority">Priority</Label>
                  <Input id="gate-priority" inputMode="numeric" value={String(form.priority)} onChange={(e) => setForm({ priority: Number(e.target.value.replace(/[^\d-]/g, '')) || 0 })} />
                </div>
              </div>
              {form.fail_mode === 'open' && <p className="text-sm text-amber-700 dark:text-amber-400">When this gate is down or slow, the actions it guards go ahead unchecked.</p>}
              {hasFormsEvent(form.events) && (
                <label className="flex min-h-11 items-center gap-3 text-sm">
                  <Switch checked={form.include_answers} onCheckedChange={(checked) => setForm({ include_answers: checked })} aria-label="Send respondents' answers" />
                  <span>
                    Send respondents&apos; answers
                    <span className="block text-xs text-muted-foreground">Answers are personal data. Without this, the gate is told which fields were answered, not what was said.</span>
                  </span>
                </label>
              )}
              {formError && <p role="alert" className="text-sm text-destructive">{formError}</p>}
            </div>
          )}
          <DialogFooter>
            <Button variant="outline" className="min-h-11" onClick={() => setEditing(null)}>Cancel</Button>
            <Button className="min-h-11" onClick={() => void save()} disabled={saving}>{saving ? 'Saving…' : editing?.id ? 'Save' : 'Add gate'}</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={!!secret} onOpenChange={(open) => { if (!open) { setSecret(null); setCopied(false); } }}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Signing secret for {secret?.name}</DialogTitle>
            <DialogDescription>Copy it now and give it to the gate. It is shown this once and cannot be read again; you can make a new one at any time.</DialogDescription>
          </DialogHeader>
          <div className="flex items-center gap-2">
            <Input readOnly value={secret?.value ?? ''} className="font-mono text-xs" aria-label="Signing secret" onFocus={(e) => e.target.select()} />
            <Button variant="outline" className="min-h-11" onClick={() => void copySecret()}>
              <Copy className="mr-2 h-4 w-4" />
              {copied ? 'Copied' : 'Copy'}
            </Button>
          </div>
          <DialogFooter>
            <Button className="min-h-11" onClick={() => { setSecret(null); setCopied(false); }}>I have stored it</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={!!toRotate} onOpenChange={(open) => !open && setToRotate(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Make a new secret for {toRotate?.name}?</DialogTitle>
            <DialogDescription>The current secret stops working at once. Until the gate has the new one, it will not accept Loomwork&apos;s requests{toRotate?.fail_mode === 'closed' ? ', and the actions it guards will be refused' : ''}.</DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="outline" className="min-h-11" onClick={() => setToRotate(null)}>Cancel</Button>
            <Button className="min-h-11" onClick={() => void rotate()}>Make a new secret</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <DeleteConfirmDialog
        open={!!toDelete}
        onOpenChange={(open) => !open && setToDelete(null)}
        onConfirm={() => void remove()}
        title={`Delete ${toDelete?.name ?? 'gate'}?`}
        description="It will no longer be asked, so the actions it guards go ahead unchecked. A form pipeline's hook step that names it will count as refused."
      />
    </div>
  );
}
