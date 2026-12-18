'use client';

/**
 * One payment provider in Settings → Commerce (spec 057): enable it, choose test
 * or live, enter write-only credentials, copy the webhook URL into the provider
 * dashboard, and run a connection test.
 */
import { useId, useState } from 'react';
import { CheckCircle2, Copy, ExternalLink, Loader2, PlugZap, XCircle } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Switch } from '@/components/ui/switch';
import { toast } from '@/components/ui/toaster';
import { commerceApi } from '@/lib/commerce/api';
import { PROVIDERS } from '@/lib/commerce/providers';
import type { WebhookCheck, ConnectionTestResult, ProviderMode, ProviderPatch, ProviderSettings } from '@/lib/commerce/types';
import { cn } from '@/lib/utils';
import { CredentialField } from './credential-field';

export function ProviderCard({
  settings,
  testOnly,
  onChange,
}: {
  settings: ProviderSettings;
  testOnly: boolean;
  onChange: (next: ProviderSettings) => void;
}) {
  const info = PROVIDERS[settings.provider];
  const titleId = useId();
  const [saving, setSaving] = useState(false);
  const [testing, setTesting] = useState(false);
  const [result, setResult] = useState<ConnectionTestResult | null>(settings.lastTest);
  const [checking, setChecking] = useState(false);
  const [webhookCheck, setWebhookCheck] = useState<WebhookCheck | null>(settings.webhookCheck ?? null);

  /** Apply a patch; the API's answer wins, otherwise the change is applied locally (credential values never are). */
  async function save(patch: ProviderPatch, success: string): Promise<boolean> {
    setSaving(true);
    try {
      const next = await commerceApi.updateProvider(settings.provider, patch);
      if (next) onChange(next);
      if (next?.webhookCheck) setWebhookCheck(next.webhookCheck);
      else {
        const credentials = { ...settings.credentials };
        for (const [k, v] of Object.entries(patch.credentials ?? {})) {
          credentials[k] = v === null ? { set: false, last4: null } : { set: true, last4: v.length >= 8 ? v.slice(-4) : null };
        }
        onChange({ ...settings, ...(patch.enabled !== undefined && { enabled: patch.enabled }), ...(patch.mode && { mode: patch.mode }), credentials });
      }
      setResult(null);
      toast.success(success);
      return true;
    } catch (e) {
      toast.error(`Could not update ${info.name}`, { description: (e as Error).message });
      return false;
    } finally {
      setSaving(false);
    }
  }

  /** Ask the provider whether it has this environment's webhook address. */
  async function checkWebhook() {
    setChecking(true);
    try {
      setWebhookCheck(await commerceApi.checkWebhook(settings.provider));
    } catch (e) {
      toast.error('Could not check the webhook address', { description: (e as Error).message });
    } finally {
      setChecking(false);
    }
  }

  async function test() {
    setTesting(true);
    setResult(null);
    try {
      setResult(await commerceApi.testProvider(settings.provider));
    } catch (e) {
      setResult({ ok: false, message: (e as Error).message });
    } finally {
      setTesting(false);
    }
  }

  async function copy() {
    if (!settings.webhookUrl) return;
    try {
      await navigator.clipboard.writeText(settings.webhookUrl);
      toast.success('Webhook URL copied');
    } catch {
      toast.error('Could not copy; select the URL and copy it instead');
    }
  }

  const setMode = (mode: ProviderMode) => {
    if (mode !== settings.mode) void save({ mode }, `${info.name} switched to ${mode} mode`);
  };

  return (
    <Card role="region" aria-labelledby={titleId}>
      <CardHeader className="space-y-3">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="min-w-0 space-y-1">
            <CardTitle id={titleId} className="flex items-center gap-2 text-lg">
              {info.name}
            </CardTitle>
            <CardDescription>{info.description}</CardDescription>
          </div>
          <div className="flex flex-col items-end">
            <label className="flex min-h-[44px] cursor-pointer items-center gap-2 text-sm font-medium">
              <Switch
                checked={settings.enabled}
                disabled={saving}
                aria-label={`Enable ${info.name}`}
                onCheckedChange={(enabled) => void save({ enabled }, `${info.name} ${enabled ? 'enabled' : 'disabled'}`)}
              />
              {settings.enabled ? 'Enabled' : 'Disabled'}
            </label>
            {!settings.enabled && (
              <p className="max-w-[16rem] text-right text-xs text-amber-700 dark:text-amber-400">
                Disabled: checkout doesn’t offer {info.name} until you turn it on.
              </p>
            )}
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Badge variant={settings.mode === 'live' ? 'default' : 'secondary'}>{settings.mode === 'live' ? 'Live mode' : 'Test mode'}</Badge>
          {settings.enabled && settings.mode === 'live' && <span className="text-xs text-muted-foreground">Real payments are taken.</span>}
        </div>
      </CardHeader>

      <CardContent className="space-y-6">
        <fieldset className="space-y-2">
          <legend className="text-sm font-medium">Mode</legend>
          <div className="inline-flex rounded-md border p-1" role="radiogroup" aria-label={`${info.name} mode`}>
            {(['test', 'live'] as const).map((mode) => {
              const disabled = saving || (mode === 'live' && testOnly);
              return (
                <label
                  key={mode}
                  className={cn(
                    'flex min-h-[44px] min-w-[88px] cursor-pointer items-center justify-center rounded px-4 text-sm font-medium transition-colors',
                    settings.mode === mode ? 'bg-primary text-primary-foreground' : 'text-muted-foreground hover:bg-accent hover:text-accent-foreground',
                    disabled && 'cursor-not-allowed opacity-50'
                  )}
                >
                  <input type="radio" className="sr-only" name={`${titleId}-mode`} value={mode} checked={settings.mode === mode} disabled={disabled} onChange={() => setMode(mode)} />
                  {mode === 'test' ? 'Test' : 'Live'}
                </label>
              );
            })}
          </div>
          <p className="text-xs text-muted-foreground">
            {testOnly
              ? 'Live mode is unavailable: this server refuses live credentials (COMMERCE_TEST_ONLY), so no real money can be taken.'
              : 'Use test mode with the provider’s sandbox keys until you are ready to take real payments.'}
          </p>
        </fieldset>

        <section className="space-y-3" aria-label={`${info.name} credentials`}>
          <h3 className="text-sm font-medium">Credentials</h3>
          <p className="text-xs text-muted-foreground">Write-only: saved values are encrypted on the server and never shown again.</p>
          <div className="grid gap-3 lg:grid-cols-2">
            {info.credentials.map((field) => (
              <CredentialField
                key={field.key}
                info={field}
                status={settings.credentials[field.key]}
                disabled={saving}
                onSave={(value) => save({ credentials: { [field.key]: value } }, `${field.label} saved`)}
                onClear={() => save({ credentials: { [field.key]: null } }, `${field.label} cleared`)}
              />
            ))}
          </div>
        </section>

        <section className="space-y-2" aria-label={`${info.name} webhook`}>
          <h3 className="text-sm font-medium">Webhook</h3>
          {settings.webhookUrl ? (
            <div className="flex gap-2">
              <Input readOnly value={settings.webhookUrl} aria-label={`${info.name} webhook URL`} className="h-11 font-mono text-xs" onFocus={(e) => e.currentTarget.select()} />
              <Button type="button" variant="outline" className="h-11 shrink-0" onClick={() => void copy()} aria-label={`Copy webhook URL for ${info.name}`}>
                <Copy className="h-4 w-4 sm:mr-1.5" />
                <span className="hidden sm:inline">Copy</span>
              </Button>
            </div>
          ) : (
            <p className="text-sm text-muted-foreground">The webhook URL appears once the API reports it for this environment.</p>
          )}
          {settings.provider === 'stripe' && settings.credentials.secret_key?.set && (
            <div className="space-y-2" data-testid="webhook-check">
              {webhookCheck && (
                <p role="status" className={`rounded-md border p-2 text-sm ${webhookCheck.blocks ? 'border-destructive/50 bg-destructive/10 text-destructive' : webhookCheck.state === 'registered' ? 'text-muted-foreground' : 'border-amber-500/50 bg-amber-500/10'}`}>
                  {webhookCheck.message}
                  {webhookCheck.blocks && ` ${info.name} cannot be switched on until then.`}
                </p>
              )}
              <Button type="button" variant="outline" className="h-11" disabled={checking} onClick={() => void checkWebhook()}>
                {checking && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
                Check this address at {info.name}
              </Button>
            </div>
          )}
          <p className="text-xs text-muted-foreground">{info.webhookHelp} Subscribe to:</p>
          <ul className="flex flex-wrap gap-1.5">
            {(settings.webhookEvents ?? info.webhookEvents).map((event) => (
              <li key={event}>
                <code className="rounded bg-muted px-1.5 py-0.5 text-xs">{event}</code>
              </li>
            ))}
          </ul>
          {info.webhookNote && <p className="text-xs text-muted-foreground">{info.webhookNote}</p>}
        </section>

        <div className="flex flex-col gap-3 border-t pt-4 sm:flex-row sm:items-center sm:justify-between">
          <div className="space-y-2">
            <Button type="button" variant="outline" className="min-h-[44px]" onClick={() => void test()} disabled={testing}>
              {testing ? <Loader2 className="mr-1.5 h-4 w-4 animate-spin" /> : <PlugZap className="mr-1.5 h-4 w-4" />}
              Test connection
            </Button>
            <div role="status" aria-live="polite">
              {result && (
                <p className={cn('flex items-start gap-1.5 text-sm', result.ok ? 'text-green-700 dark:text-green-400' : 'text-destructive')}>
                  {result.ok ? <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" aria-hidden /> : <XCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden />}
                  <span>{result.message}</span>
                </p>
              )}
              {result?.ok && !settings.enabled && (
                <div className="mt-2 flex flex-wrap items-center gap-2 rounded-md border border-amber-300 bg-amber-50 p-2 text-sm dark:border-amber-800 dark:bg-amber-950/40">
                  <span>The connection works, but {info.name} is still disabled. Enable {info.name} now?</span>
                  <Button
                    type="button"
                    size="sm"
                    className="min-h-[44px]"
                    disabled={saving}
                    onClick={() => void save({ enabled: true }, `${info.name} enabled`)}
                  >
                    Enable {info.name} now
                  </Button>
                </div>
              )}
            </div>
            <p className="text-xs text-muted-foreground">{info.testHelp}</p>
          </div>
          <ul className="flex flex-wrap gap-x-4 gap-y-1 text-sm">
            {info.links.map((link) => (
              <li key={link.href}>
                <a href={link.href} target="_blank" rel="noopener noreferrer" className="inline-flex min-h-[44px] items-center gap-1 text-primary hover:underline">
                  {link.label}
                  <ExternalLink className="h-3.5 w-3.5" aria-hidden />
                </a>
              </li>
            ))}
          </ul>
        </div>
      </CardContent>
    </Card>
  );
}
