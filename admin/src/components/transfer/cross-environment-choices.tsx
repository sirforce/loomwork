'use client';

/**
 * Restoring into a different environment of the same tenant (spec 064 §7.3). Nothing that belongs to the source
 * environment alone is carried over unless it is ticked here, one item at a time, each with its own warning.
 */
import { AlertTriangle } from 'lucide-react';
import { Checkbox } from '@/components/ui/checkbox';
import type { CrossEnvironmentOptions, OptIn } from '@/lib/transfer-client';

const PROVIDER_NAMES: Record<string, string> = { stripe: 'Stripe', paypal: 'PayPal', shopify: 'Shopify', amazon_pay: 'Amazon Pay' };
const providerName = (p: string) => PROVIDER_NAMES[p] ?? p;
const fieldName = (f: string) => f.replace(/_/g, ' ');

/** Whether anything is chosen at all. */
export function hasChoices(optIn: OptIn): boolean {
  return (
    Object.values(optIn.webhooks ?? {}).some((w) => w.active || w.secret) ||
    Object.values(optIn.provider_keys ?? {}).some((f) => f.length > 0) ||
    optIn.orders === 'marked_copy' ||
    optIn.form_submissions === true
  );
}

function Choice({ checked, onChange, disabled, label, warning }: { checked: boolean; onChange: (on: boolean) => void; disabled?: boolean; label: React.ReactNode; warning: React.ReactNode }) {
  return (
    <label className={`flex min-h-[44px] items-start gap-2 py-1 ${disabled ? 'opacity-60' : 'cursor-pointer'}`}>
      <Checkbox checked={checked} disabled={disabled} onCheckedChange={(v) => onChange(v === true)} className="mt-1" />
      <span>
        <span className="font-medium">{label}</span>
        <span className="block text-xs text-muted-foreground">{warning}</span>
      </span>
    </label>
  );
}

export function CrossEnvironmentChoices({
  options,
  value,
  onChange,
  sourceName,
  envName,
}: {
  options: CrossEnvironmentOptions;
  value: OptIn;
  onChange: (next: OptIn) => void;
  sourceName: string;
  envName: string;
}) {
  const webhook = (id: string) => value.webhooks?.[id] ?? {};
  const setWebhook = (id: string, patch: { active?: boolean; secret?: boolean }) => onChange({ ...value, webhooks: { ...(value.webhooks ?? {}), [id]: { ...webhook(id), ...patch } } });
  const keys = (provider: string) => value.provider_keys?.[provider] ?? [];
  const setKey = (provider: string, field: string, on: boolean) =>
    onChange({ ...value, provider_keys: { ...(value.provider_keys ?? {}), [provider]: on ? [...new Set([...keys(provider), field])] : keys(provider).filter((f) => f !== field) } });

  return (
    <div className="space-y-4 rounded-md border p-3 text-sm" data-testid="cross-environment-choices">
      <div>
        <p className="font-medium">This backup comes from {sourceName}, another environment of this tenant.</p>
        <p className="text-muted-foreground">
          Content and settings are restored. What belongs to {sourceName} alone stays behind unless you tick it here: each tick copies that one
          thing into {envName}.
        </p>
      </div>

      {options.webhooks.length > 0 && (
        <fieldset className="space-y-1">
          <legend className="font-medium">Webhooks</legend>
          <p className="text-xs text-muted-foreground">They arrive switched off: their addresses are {sourceName}&apos;s sites.</p>
          {options.webhooks.map((w) => (
            <div key={w.id} className="rounded-md border p-2" data-testid={`webhook-${w.id}`}>
              <p className="truncate">
                <span className="font-medium">{w.name}</span> <span className="text-muted-foreground">{w.url}</span>
              </p>
              {w.in_use_by.length > 0 ? (
                <p className="py-1 text-xs text-destructive" data-testid={`in-use-${w.id}`}>
                  Already called by {w.in_use_by.join(' and ')}. It cannot be switched on here while that is so: two environments would call one
                  address. After the import, give it {envName}&apos;s own address under Settings → Webhooks, then switch it on.
                </p>
              ) : (
                <Choice
                  checked={webhook(w.id).active === true}
                  onChange={(on) => setWebhook(w.id, { active: on })}
                  label="Switch it on here"
                  warning={`No other environment of this tenant calls ${w.url} now. ${envName} will call it when content changes.`}
                />
              )}
              {w.has_secret && (
                <Choice
                  checked={webhook(w.id).secret === true}
                  disabled={!w.secret_in_backup}
                  onChange={(on) => setWebhook(w.id, { secret: on })}
                  label="Copy its signing secret"
                  warning={
                    w.secret_in_backup
                      ? `Both environments will then sign with the same secret, so the receiving site cannot tell them apart. Without a secret it stays switched off.`
                      : options.needs_password
                        ? 'Give the backup password above to be able to choose this.'
                        : 'This backup does not hold its secret.'
                  }
                />
              )}
            </div>
          ))}
        </fieldset>
      )}

      {options.needs_password && (
        <p className="text-muted-foreground" data-testid="needs-password">
          Provider keys, orders and form submissions are in the encrypted part of this backup. Give the backup password above and preview
          again to choose any of them.
        </p>
      )}

      {options.provider_keys.length > 0 && (
        <fieldset className="space-y-1">
          <legend className="font-medium">Payment provider keys</legend>
          {options.provider_keys.map((p) => (
            <div key={p.provider} className="rounded-md border p-2" data-testid={`provider-${p.provider}`}>
              <p>
                <span className="font-medium">{providerName(p.provider)}</span>{' '}
                <span className={p.live ? 'font-medium text-destructive' : 'text-muted-foreground'}>{p.live ? 'LIVE keys: real money' : 'test keys'}</span>
              </p>
              {p.blocked ? (
                <p className="text-xs text-destructive">{p.blocked}</p>
              ) : (
                p.fields.map((f) => (
                  <Choice
                    key={f.field}
                    checked={keys(p.provider).includes(f.field)}
                    onChange={(on) => setKey(p.provider, f.field, on)}
                    label={`Copy the ${fieldName(f.field)}${f.hint ? ` (ends in ${f.hint})` : ''}${f.in_use_by?.length ? `: in use by ${f.in_use_by.join(' and ')} now` : ''}`}
                    warning={
                      p.live
                        ? `This is a live ${providerName(p.provider)} key. ${envName} would then act on the same real account as ${sourceName}: real charges, real customers.`
                        : `${envName} and ${sourceName} would then act on the same ${providerName(p.provider)} test account. ${providerName(p.provider)} stays switched off here until you switch it on.`
                    }
                  />
                ))
              )}
              {p.never.length > 0 && (
                <p className="text-xs text-muted-foreground">
                  Never copied: the {p.never.map(fieldName).join(' and ')}. {envName} has its own webhook address at {providerName(p.provider)}, and so its own.
                </p>
              )}
            </div>
          ))}
        </fieldset>
      )}

      {(options.orders?.count ?? 0) > 0 && (
        <fieldset>
          <legend className="font-medium">Orders</legend>
          <Choice
            checked={value.orders === 'marked_copy'}
            onChange={(on) => { const { orders: _o, ...rest } = value; onChange(on ? { ...rest, orders: 'marked_copy' } : rest); }}
            label={`Copy ${options.orders!.count} ${options.orders!.count === 1 ? 'order' : 'orders'} as marked copies`}
            warning={`They are ${sourceName}'s real transactions, with customers' names, addresses and email. Each copy is marked as imported and as a test order, loses its link to the payment provider, and cannot be fulfilled, refunded or changed. It will still show in ${envName}'s order list.`}
          />
        </fieldset>
      )}

      {(options.form_submissions?.count ?? 0) > 0 && (
        <fieldset>
          <legend className="font-medium">Form submissions</legend>
          <Choice
            checked={value.form_submissions === true}
            onChange={(on) => { const { form_submissions: _f, ...rest } = value; onChange(on ? { ...rest, form_submissions: true } : rest); }}
            label={`Copy ${options.form_submissions!.count} form ${options.form_submissions!.count === 1 ? 'submission' : 'submissions'}`}
            warning={
              <span className="flex items-start gap-1">
                <AlertTriangle className="mt-0.5 h-3 w-3 shrink-0" />
                This copies personal data (what people wrote, their names and email) into {envName}. Everyone who can see this environment&apos;s inbox will see it.
              </span>
            }
          />
        </fieldset>
      )}
    </div>
  );
}
