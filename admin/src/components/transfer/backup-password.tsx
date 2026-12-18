'use client';

/**
 * Choosing what a backup holds, and the password for the parts that are only ever written encrypted
 * (spec 064 §5 and §6). The password goes to the server with the one request that makes the backup and is not
 * kept anywhere, here or there.
 */
import { AlertTriangle, KeyRound } from 'lucide-react';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { RadioGroup, RadioGroupItem } from '@/components/ui/radio-group';

export type BackupLevel = 'content' | 'personal' | 'everything';

export const LEVELS: Array<{ value: BackupLevel; label: string; help: string }> = [
  { value: 'content', label: 'Content and settings', help: 'Content, media, version history, schedules, settings, webhooks and payment provider settings. No personal data, no secrets, no password.' },
  { value: 'personal', label: 'Also orders and form submissions', help: 'Personal data is only written encrypted, so this needs a password.' },
  { value: 'everything', label: 'Everything', help: 'Also webhook signing secrets and payment provider keys. Encrypted with the password.' },
];

export const MIN_PASSWORD = 12;

export interface BackupSecret {
  level: BackupLevel;
  password: string;
  confirm: string;
  hint: string;
}

export const emptySecret: BackupSecret = { level: 'content', password: '', confirm: '', hint: '' };

/** Why the backup cannot be made yet, in words for the form; null when it can. */
export function passwordProblem(s: BackupSecret): string | null {
  if (s.level === 'content') return null;
  if (s.password.length < MIN_PASSWORD) return `The password needs at least ${MIN_PASSWORD} characters.`;
  if (s.password !== s.confirm) return 'The two passwords are not the same.';
  if (s.hint && s.hint.toLowerCase().includes(s.password.toLowerCase())) return 'The hint is stored unencrypted, so it must not contain the password.';
  return null;
}

export function BackupLevelFields({ value, onChange }: { value: BackupSecret; onChange: (next: BackupSecret) => void }) {
  const problem = passwordProblem(value);
  const typed = value.password !== '' || value.confirm !== '';
  return (
    <div className="space-y-3" data-testid="backup-level">
      <RadioGroup value={value.level} onValueChange={(v) => onChange({ ...value, level: v as BackupLevel })}>
        {LEVELS.map((l) => (
          <label key={l.value} className="flex items-start gap-2 text-sm">
            <RadioGroupItem value={l.value} className="mt-0.5" />
            <span>
              <span className="font-medium">{l.label}</span>
              <span className="block text-xs text-muted-foreground">{l.help}</span>
            </span>
          </label>
        ))}
      </RadioGroup>
      {value.level !== 'content' && (
        <div className="space-y-3 rounded-md border p-3" data-testid="backup-password">
          <p className="flex items-start gap-2 text-sm font-medium text-destructive">
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
            <span>
              If you lose this password, the encrypted parts of this backup cannot be recovered. Nobody, including the people who run
              this installation, can reset it. It is not stored anywhere.
            </span>
          </p>
          <div className="grid gap-3 sm:grid-cols-2">
            <div className="space-y-1">
              <Label htmlFor="backup-password">Backup password</Label>
              <Input id="backup-password" type="password" autoComplete="new-password" value={value.password} onChange={(e) => onChange({ ...value, password: e.target.value })} className="h-11" />
            </div>
            <div className="space-y-1">
              <Label htmlFor="backup-password-confirm">Type it again</Label>
              <Input id="backup-password-confirm" type="password" autoComplete="new-password" value={value.confirm} onChange={(e) => onChange({ ...value, confirm: e.target.value })} className="h-11" />
            </div>
          </div>
          <div className="space-y-1">
            <Label htmlFor="backup-hint">Hint (optional)</Label>
            <Input id="backup-hint" value={value.hint} maxLength={200} onChange={(e) => onChange({ ...value, hint: e.target.value })} placeholder="Something only you would understand" className="h-11" />
            <p className="text-xs text-muted-foreground">The hint is stored with the backup, unencrypted, and shown to anyone who can restore it. Do not put the password in it.</p>
          </div>
          {typed && problem && <p role="alert" className="text-sm text-destructive">{problem}</p>}
        </div>
      )}
    </div>
  );
}

/** The password of an encrypted backup, asked for when it is restored. Leaving it empty restores the rest. */
export function RestorePasswordField({
  hint,
  sections,
  value,
  onChange,
}: {
  hint: string | null | undefined;
  /** The encrypted sections, when known */
  sections?: string[];
  value: string;
  onChange: (password: string) => void;
}) {
  const what = sections?.length === 1 && sections[0] === 'personal' ? 'orders and form submissions' : 'orders, form submissions, signing secrets and provider keys';
  return (
    <div className="space-y-1 rounded-md border p-3 text-sm" data-testid="restore-password">
      <p className="flex items-start gap-2 font-medium">
        <KeyRound className="mt-0.5 h-4 w-4 shrink-0" /> Part of this backup is encrypted: {what}.
      </p>
      <Label htmlFor="restore-password">Backup password</Label>
      <Input id="restore-password" type="password" autoComplete="off" value={value} onChange={(e) => onChange(e.target.value)} className="h-11" />
      <p className="text-xs text-muted-foreground">
        {hint ? <span data-testid="password-hint">Hint: {hint}. </span> : null}
        Leave it empty to restore everything else and leave {what} here as they are. They are only restored into the environment the
        backup came from.
      </p>
    </div>
  );
}
