'use client';

/**
 * One write-only provider credential (spec 057). The stored value is never
 * shown or kept: only "configured · ends with 1234". Replacing opens an empty
 * input; whatever was typed is dropped as soon as it is submitted.
 */
import { useId, useState } from 'react';
import { KeyRound, Loader2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/forms/ui';
import type { CredentialField as FieldInfo } from '@/lib/commerce/providers';
import type { CredentialStatus } from '@/lib/commerce/types';

export function credentialStatusText(status: CredentialStatus | undefined): string {
  if (!status?.set) return 'Not set';
  return status.last4 ? `Configured · ends with ${status.last4}` : 'Configured';
}

export function CredentialField({
  info,
  status,
  disabled,
  onSave,
  onClear,
}: {
  info: FieldInfo;
  status: CredentialStatus | undefined;
  disabled?: boolean;
  onSave: (value: string) => Promise<boolean>;
  onClear: () => Promise<boolean>;
}) {
  const id = useId();
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState('');
  const [busy, setBusy] = useState(false);
  const label = info.label.toLowerCase();

  async function submit(e?: React.FormEvent) {
    e?.preventDefault();
    const value = draft.trim();
    if (!value) return;
    // Forget the typed value straight away, whatever the outcome
    setDraft('');
    setBusy(true);
    const ok = await onSave(value);
    setBusy(false);
    if (ok) setEditing(false);
  }

  async function clear() {
    if (!window.confirm(`Clear the ${label}? The provider stops working until a new one is saved.`)) return;
    setBusy(true);
    await onClear();
    setBusy(false);
  }

  const inputProps = {
    id,
    value: draft,
    autoComplete: 'off',
    spellCheck: false,
    placeholder: info.placeholder,
    disabled: disabled || busy,
    'aria-describedby': `${id}-help`,
    'aria-label': `New ${label}`,
  } as const;

  return (
    <div className="space-y-2 rounded-md border p-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="min-w-0">
          <p className="flex items-center gap-1.5 text-sm font-medium">
            <KeyRound className="h-3.5 w-3.5 text-muted-foreground" aria-hidden />
            {info.label}
            {info.optional && <span className="font-normal text-muted-foreground">(optional)</span>}
          </p>
          <p className={status?.set ? 'text-xs text-green-700 dark:text-green-400' : 'text-xs text-muted-foreground'}>
            {credentialStatusText(status)}
          </p>
        </div>
        {!editing && (
          <div className="flex gap-2">
            <Button type="button" variant="outline" size="sm" className="min-h-[44px]" disabled={disabled || busy} onClick={() => setEditing(true)} aria-label={`${status?.set ? 'Replace' : 'Set'} ${label}`}>
              {status?.set ? 'Replace' : 'Set'}
            </Button>
            {status?.set && (
              <Button type="button" variant="ghost" size="sm" className="min-h-[44px] text-destructive hover:text-destructive" disabled={disabled || busy} onClick={() => void clear()} aria-label={`Clear ${label}`}>
                {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : 'Clear'}
              </Button>
            )}
          </div>
        )}
      </div>
      {editing && (
        <form method="post" className="space-y-2" onSubmit={(e) => void submit(e)}>
          {info.multiline ? (
            <Textarea {...inputProps} rows={5} className="font-mono text-xs" onChange={(e) => setDraft(e.target.value)} />
          ) : (
            <Input {...inputProps} type={info.plain ? 'text' : 'password'} className="h-11 font-mono" onChange={(e) => setDraft(e.target.value)} />
          )}
          <div className="flex flex-wrap gap-2">
            <Button type="submit" size="sm" className="min-h-[44px]" disabled={!draft.trim() || busy} aria-label={`Save ${label}`}>
              {busy && <Loader2 className="mr-1.5 h-4 w-4 animate-spin" />}Save
            </Button>
            <Button
              type="button"
              variant="ghost"
              size="sm"
              className="min-h-[44px]"
              onClick={() => {
                setDraft('');
                setEditing(false);
              }}
            >
              Cancel
            </Button>
          </div>
        </form>
      )}
      <p id={`${id}-help`} className="text-xs text-muted-foreground">
        {info.help}
      </p>
    </div>
  );
}
