'use client';

/** Form settings: general, workflow, spam, limits and scheduling, confirmation, integrations. */
import { UploadPolicy } from './upload-policy';
import { useEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import { ArrowDown, ArrowUp, ExternalLink, Loader2, Plus, RotateCcw, Save, Trash2, Webhook } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Switch } from '@/components/ui/switch';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { toast } from '@/components/ui/toaster';
import { formsApi } from '@/lib/forms/api';
import { DEFAULT_DISPOSITIONS, DEFAULT_STATUSES, type FormSettings } from '@/lib/forms/types';
import { useFormWorkspace } from '../form-workspace';
import { FieldRow, ListInput, Textarea, humanize } from '../ui';

const toLocal = (iso: string | null | undefined) => {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
};
const fromLocal = (v: string) => (v ? new Date(v).toISOString() : null);

export function FormSettingsView() {
  const { form, setForm, saveSettings, setDirtyCheck } = useFormWorkspace();
  const [settings, setSettings] = useState<FormSettings>(form.settings);
  const [meta, setMeta] = useState({ name: form.name, key: form.key, description: form.description ?? '' });
  const [saving, setSaving] = useState(false);
  const baseline = useRef(JSON.stringify([form.settings, { name: form.name, key: form.key, description: form.description ?? '' }]));
  const dirty = JSON.stringify([settings, meta]) !== baseline.current;
  const dirtyRef = useRef(dirty);
  dirtyRef.current = dirty;
  useEffect(() => {
    setDirtyCheck(() => dirtyRef.current);
    return () => setDirtyCheck(null);
  }, [setDirtyCheck]);

  const workflow = settings.workflow ?? { statuses: DEFAULT_STATUSES, dispositions: DEFAULT_DISPOSITIONS };
  const spam = settings.spam ?? {};
  const limits = settings.limits ?? {};
  const set = <K extends keyof FormSettings>(k: K, v: FormSettings[K]) => setSettings((s) => ({ ...s, [k]: v }));

  const errors = useMemo(() => {
    const e: Record<string, string> = {};
    if (!meta.name.trim()) e.name = 'Enter a name';
    if (!/^[a-z0-9-]{1,40}$/.test(meta.key)) e.key = 'Use 1-40 lowercase letters, digits or dashes';
    if (!workflow.statuses.length) e.statuses = 'Keep at least one status';
    if (new Set(workflow.statuses).size !== workflow.statuses.length) e.statuses = 'Statuses must be unique';
    if (settings.workflow?.default_assignee && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(settings.workflow.default_assignee)) e.assignee = 'Enter an email address';
    if (limits.open_at && limits.close_at && new Date(limits.open_at) >= new Date(limits.close_at)) e.close_at = 'Closing must be after opening';
    if (settings.confirmation?.redirect_url && !/^https?:\/\/\S+$/i.test(settings.confirmation.redirect_url)) e.redirect = 'Use an http(s) URL';
    return e;
  }, [meta, workflow, settings, limits]);

  async function save() {
    if (Object.keys(errors).length) {
      toast.error('Fix the highlighted settings first');
      return;
    }
    setSaving(true);
    try {
      const metaChanged = meta.name !== form.name || meta.key !== form.key || meta.description !== (form.description ?? '');
      const afterSettings = await saveSettings(settings);
      if (metaChanged) {
        const saved = await formsApi.update(form.id, { name: meta.name.trim(), key: meta.key, description: meta.description || null });
        setForm({ ...afterSettings, name: saved.name, key: saved.key, description: saved.description });
      }
      baseline.current = JSON.stringify([settings, meta]);
      toast.success('Settings saved');
    } catch (e) {
      toast.error('Could not save settings', { description: (e as Error).message });
    } finally {
      setSaving(false);
    }
  }

  const webhookSteps = (settings.pipeline?.steps ?? []).filter((s) => s.type === 'webhook');

  return (
    <div className="mx-auto max-w-3xl p-4 sm:p-6">
      <div className="mb-4 flex items-center gap-2">
        <h2 className="font-display text-lg font-semibold">Settings</h2>
        <div className="ml-auto flex gap-2">
          <Button
            type="button"
            variant="ghost"
            className="h-11"
            disabled={!dirty}
            onClick={() => {
              const [s, m] = JSON.parse(baseline.current);
              setSettings(s);
              setMeta(m);
            }}
          >
            <RotateCcw className="mr-1.5 h-4 w-4" /> Discard
          </Button>
          <Button type="button" className="h-11" disabled={!dirty || saving} onClick={() => void save()}>
            {saving ? <Loader2 className="mr-1.5 h-4 w-4 animate-spin" /> : <Save className="mr-1.5 h-4 w-4" />} Save
          </Button>
        </div>
      </div>
      <Tabs defaultValue="general">
        <TabsList className="flex h-auto w-full flex-wrap justify-start">
          {['general', 'workflow', 'spam', 'limits', 'confirmation', 'integrations'].map((t) => (
            <TabsTrigger key={t} value={t} className="h-10">
              {t === 'limits' ? 'Limits & scheduling' : humanize(t)}
            </TabsTrigger>
          ))}
        </TabsList>

        <TabsContent value="general" className="space-y-4 pt-4">
          <FieldRow id="set-name" label="Name" error={errors.name}>
            <Input value={meta.name} onChange={(e) => setMeta({ ...meta, name: e.target.value })} maxLength={100} />
          </FieldRow>
          <FieldRow id="set-key" label="Key" help={meta.key !== form.key ? 'Changing the key breaks sites that load this form by its old key.' : 'Sites load the form with GET /v2/forms/<key>/.'} error={errors.key}>
            <Input className="font-mono" value={meta.key} onChange={(e) => setMeta({ ...meta, key: e.target.value.toLowerCase() })} maxLength={40} />
          </FieldRow>
          <FieldRow id="set-desc" label="Description" help="For editors; not shown on sites.">
            <Textarea value={meta.description} onChange={(e) => setMeta({ ...meta, description: e.target.value })} rows={3} maxLength={500} />
          </FieldRow>
          <ToggleRow label="Save and continue later" help="Respondents get a resume link valid for 30 days." checked={settings.save_and_continue === true} onChange={(v) => set('save_and_continue', v)} />
          <ToggleRow label="Partial entries" help="Step-by-step forms save progress on each step, so you can see where people drop off." checked={settings.partial_entries === true} onChange={(v) => set('partial_entries', v)} />
          <UploadPolicy />
        </TabsContent>

        <TabsContent value="workflow" className="space-y-6 pt-4">
          <OrderedList
            title="Statuses"
            help="The stages an entry moves through, in order. New entries start at the first."
            items={workflow.statuses}
            onChange={(statuses) => set('workflow', { ...workflow, statuses })}
            error={errors.statuses}
          />
          <OrderedList title="Dispositions" help="The outcome you record when an entry is resolved." items={workflow.dispositions} onChange={(dispositions) => set('workflow', { ...workflow, dispositions })} />
          <FieldRow id="set-assignee" label="Default assignee" help="New entries are assigned to this person unless the pipeline assigns them." error={errors.assignee}>
            <Input
              type="email"
              inputMode="email"
              value={workflow.default_assignee ?? ''}
              onChange={(e) => {
                const { default_assignee: _d, ...rest } = workflow;
                void _d;
                set('workflow', e.target.value ? { ...rest, default_assignee: e.target.value } : rest);
              }}
            />
          </FieldRow>
        </TabsContent>

        <TabsContent value="spam" className="space-y-4 pt-4">
          <p className="rounded-md bg-muted p-3 text-sm text-muted-foreground">A hidden honeypot field is always on. Entries that match a rule below are kept and marked as spam, so nobody learns the rule.</p>
          <ToggleRow label="Cloudflare Turnstile" help="Requires a site key on the site and a secret on the server." checked={spam.turnstile !== false} onChange={(v) => set('spam', { ...spam, turnstile: v })} />
          <FieldRow id="set-minsec" label="Minimum seconds to fill in" help="Faster submissions are treated as bots (default 3).">
            <Input type="number" inputMode="numeric" min={0} max={600} value={spam.min_seconds ?? 3} onChange={(e) => set('spam', { ...spam, min_seconds: Number(e.target.value) || 0 })} />
          </FieldRow>
          <FieldRow id="set-blockemails" label="Blocked emails and domains" help="Full addresses or domains such as @example.com.">
            <ListInput id="set-blockemails" label="Blocked emails" value={spam.block_emails ?? []} onChange={(block_emails) => set('spam', { ...spam, block_emails })} />
          </FieldRow>
          <FieldRow id="set-blockwords" label="Blocked words" help="Entries containing any of these words are marked as spam.">
            <ListInput id="set-blockwords" label="Blocked words" value={spam.block_words ?? []} onChange={(block_words) => set('spam', { ...spam, block_words })} />
          </FieldRow>
        </TabsContent>

        <TabsContent value="limits" className="space-y-4 pt-4">
          <div className="grid gap-4 sm:grid-cols-2">
            <FieldRow id="set-open" label="Open from" help="Leave empty to open as soon as it is published.">
              <Input type="datetime-local" value={toLocal(limits.open_at)} onChange={(e) => set('limits', { ...limits, open_at: fromLocal(e.target.value) })} />
            </FieldRow>
            <FieldRow id="set-close" label="Close at" error={errors.close_at}>
              <Input type="datetime-local" value={toLocal(limits.close_at)} onChange={(e) => set('limits', { ...limits, close_at: fromLocal(e.target.value) })} />
            </FieldRow>
          </div>
          <FieldRow id="set-max" label="Maximum entries" help="The form closes once it has this many (spam not counted).">
            <Input type="number" inputMode="numeric" min={1} value={limits.max_responses ?? ''} onChange={(e) => set('limits', { ...limits, max_responses: e.target.value ? Number(e.target.value) : null })} />
          </FieldRow>
          <ToggleRow label="One entry per email address" checked={limits.one_per_email === true} onChange={(v) => set('limits', { ...limits, one_per_email: v })} />
          <FieldRow id="set-closedmsg" label="Closed message" help="Shown on sites when the form is closed or full.">
            <Textarea value={limits.closed_message ?? ''} onChange={(e) => set('limits', { ...limits, closed_message: e.target.value || null })} rows={3} />
          </FieldRow>
        </TabsContent>

        <TabsContent value="confirmation" className="space-y-4 pt-4">
          <p className="text-sm text-muted-foreground">
            What respondents see after submitting comes from the form’s endings, which you edit in the{' '}
            <Link href={`/content/forms/${form.id}`} className="text-primary underline-offset-4 hover:underline">
              builder
            </Link>
            . A redirect here overrides every ending.
          </p>
          <FieldRow id="set-redirect" label="Redirect every respondent to" error={errors.redirect} help="Optional. Merge tags such as {email} are URL-encoded.">
            <Input type="url" inputMode="url" placeholder="https://example.com/thanks" value={settings.confirmation?.redirect_url ?? ''} onChange={(e) => set('confirmation', { redirect_url: e.target.value || null })} />
          </FieldRow>
        </TabsContent>

        <TabsContent value="integrations" className="space-y-4 pt-4">
          <section className="rounded-lg border p-4">
            <h3 className="flex items-center gap-2 font-semibold">
              <Webhook className="h-4 w-4 text-primary" /> Webhook steps in this form’s pipeline
            </h3>
            {webhookSteps.length ? (
              <ul className="mt-2 space-y-1 text-sm">
                {webhookSteps.map((s) => (
                  <li key={s.id} className="flex items-center gap-2">
                    <span className="font-medium">{s.name || s.id}</span>
                    <span className="truncate font-mono text-xs text-muted-foreground">{String(s.config.url || 'no URL')}</span>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="mt-1 text-sm text-muted-foreground">None yet. Add a Webhook step to post each entry to another system, signed with HMAC-SHA256.</p>
            )}
            <Button asChild variant="outline" className="mt-3 h-11">
              <Link href={`/content/forms/${form.id}/pipeline`}>Open the pipeline</Link>
            </Button>
          </section>
          <section className="rounded-lg border p-4">
            <h3 className="font-semibold">Environment webhooks</h3>
            <p className="mt-1 text-sm text-muted-foreground">
              Subscribe to <code>form.submission.created</code> and <code>form.submission.updated</code> to hear about every form in this environment.
            </p>
            <Button asChild variant="outline" className="mt-3 h-11">
              <Link href="/settings/webhooks">
                Manage webhooks <ExternalLink className="ml-1.5 h-4 w-4" />
              </Link>
            </Button>
          </section>
          <section className="rounded-lg border p-4 text-sm">
            <h3 className="font-semibold">Use it on a site</h3>
            <p className="mt-1 text-muted-foreground">Load the published form with a read key and render it with @loomwork-cms/forms:</p>
            <pre className="mt-2 overflow-x-auto rounded bg-muted p-3 text-xs">{`GET /v2/forms/${form.key}/
POST /v2/forms/${form.key}/submissions/`}</pre>
          </section>
        </TabsContent>
      </Tabs>
    </div>
  );
}

function ToggleRow({ label, help, checked, onChange }: { label: string; help?: string; checked: boolean; onChange: (v: boolean) => void }) {
  return (
    <label className="flex min-h-[44px] items-center justify-between gap-4 rounded-md border px-3 py-2">
      <span className="text-sm">
        <span className="font-medium">{label}</span>
        {help && <span className="block text-xs text-muted-foreground">{help}</span>}
      </span>
      <Switch checked={checked} onCheckedChange={onChange} aria-label={label} />
    </label>
  );
}

function OrderedList({ title, help, items, onChange, error }: { title: string; help: string; items: string[]; onChange: (v: string[]) => void; error?: string | undefined }) {
  const [draft, setDraft] = useState('');
  const slug = (s: string) => s.trim().toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_|_$/g, '');
  const move = (i: number, d: number) => {
    const next = items.slice();
    const [x] = next.splice(i, 1);
    next.splice(i + d, 0, x!);
    onChange(next);
  };
  const id = `list-${title.toLowerCase()}`;
  return (
    <section aria-labelledby={id} className="space-y-2">
      <h3 id={id} className="font-semibold">
        {title}
      </h3>
      <p className="text-sm text-muted-foreground">{help}</p>
      <ol className="space-y-1">
        {items.map((s, i) => (
          <li key={`${s}-${i}`} className="flex items-center gap-1 rounded-md border bg-card px-2">
            <span className="w-6 text-xs tabular-nums text-muted-foreground">{i + 1}</span>
            <Input aria-label={`${title} ${i + 1}`} value={s} onChange={(e) => onChange(items.map((x, j) => (j === i ? e.target.value.toLowerCase().replace(/[^a-z0-9_]+/g, '_') : x)))} className="h-9 border-0 font-mono shadow-none focus-visible:ring-1" />
            <span className="hidden text-xs text-muted-foreground sm:inline">{humanize(s)}</span>
            <button type="button" aria-label={`Move ${s} up`} disabled={i === 0} onClick={() => move(i, -1)} className="flex h-9 w-9 items-center justify-center rounded text-muted-foreground hover:bg-accent disabled:opacity-30">
              <ArrowUp className="h-4 w-4" />
            </button>
            <button type="button" aria-label={`Move ${s} down`} disabled={i === items.length - 1} onClick={() => move(i, 1)} className="flex h-9 w-9 items-center justify-center rounded text-muted-foreground hover:bg-accent disabled:opacity-30">
              <ArrowDown className="h-4 w-4" />
            </button>
            <button type="button" aria-label={`Remove ${s}`} onClick={() => onChange(items.filter((_, j) => j !== i))} className="flex h-9 w-9 items-center justify-center rounded text-muted-foreground hover:bg-accent hover:text-destructive">
              <Trash2 className="h-4 w-4" />
            </button>
          </li>
        ))}
      </ol>
      <form
        className="flex gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          const v = slug(draft);
          if (v && !items.includes(v)) onChange([...items, v]);
          setDraft('');
        }}
      >
        <Input aria-label={`New ${title.toLowerCase().replace(/s$/, '')}`} value={draft} onChange={(e) => setDraft(e.target.value)} placeholder={`Add a ${title.toLowerCase().replace(/s$/, '')}`} className="h-11" />
        <Button type="submit" variant="outline" className="h-11 shrink-0">
          <Plus className="mr-1 h-4 w-4" /> Add
        </Button>
      </form>
      {error && <p className="text-xs font-medium text-destructive">{error}</p>}
    </section>
  );
}
