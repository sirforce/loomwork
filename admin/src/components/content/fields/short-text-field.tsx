'use client';

import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import type { FieldProps } from './types';

export function ShortTextField({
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
        {field.required && <span className="text-red-500 ml-1">*</span>}
      </Label>
      <Input
        value={(value as string) || ''}
        onChange={(e) => onChange(e.target.value)}
        placeholder={field.placeholder}
        maxLength={field.maxLength}
        disabled={disabled}
      />
      {field.description && (
        <p className="text-sm text-muted-foreground">{field.description}</p>
      )}
      {error && <p className="text-sm text-red-500">{error}</p>}
    </div>
  );
}
