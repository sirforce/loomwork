'use client';

import { Label } from '@/components/ui/label';
import type { FieldProps } from './types';

export function LongTextField({
  field,
  value,
  onChange,
  error,
  disabled,
}: FieldProps) {
  return (
    <div className="space-y-2">
      <Label>
        {field.name}
        {field.required && <span className="text-red-700 dark:text-red-400 ml-1">*</span>}
      </Label>
      <textarea
        value={(value as string) || ''}
        onChange={(e) => onChange(e.target.value)}
        placeholder={field.placeholder}
        maxLength={field.maxLength}
        disabled={disabled}
        rows={5}
        className="flex min-h-[120px] w-full rounded-md border border-input bg-background px-3 py-2 text-sm ring-offset-background placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-50"
      />
      {field.description && (
        <p className="text-sm text-muted-foreground">{field.description}</p>
      )}
      {error && <p className="text-sm text-red-500">{error}</p>}
    </div>
  );
}
