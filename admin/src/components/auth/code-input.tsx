'use client';

import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';

/** A six-digit code from an authenticator app: number pad on phones, filled in by password managers */
export function CodeInput({ id, value, onChange, disabled, autoFocus = true }: { id: string; value: string; onChange(value: string): void; disabled?: boolean; autoFocus?: boolean }) {
  return (
    <div className="space-y-2">
      <Label htmlFor={id}>Code from your authenticator app</Label>
      <Input
        id={id}
        inputMode="numeric"
        autoComplete="one-time-code"
        pattern="[0-9]{6}"
        maxLength={6}
        placeholder="123456"
        className="h-11 text-center font-mono text-lg tracking-[0.4em]"
        value={value}
        onChange={(e) => onChange(e.target.value.replace(/\D/g, '').slice(0, 6))}
        disabled={disabled}
        autoFocus={autoFocus}
        required
      />
    </div>
  );
}
