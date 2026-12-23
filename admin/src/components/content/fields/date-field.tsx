'use client';

import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import type { FieldProps } from './types';

export function DateField({
  field,
  value,
  onChange,
  error,
  disabled,
}: FieldProps) {
  // Convert ISO string to date input format (YYYY-MM-DD)
  const dateValue = value
    ? new Date(value as string).toISOString().split('T')[0]
    : '';

  return (
    <div className="space-y-2">
      <Label>
        {field.name}
        {field.required && <span className="text-red-700 dark:text-red-400 ml-1">*</span>}
      </Label>
      <Input
        type="date"
        value={dateValue}
        onChange={(e) => {
          const val = e.target.value;
          if (val) {
            // Convert to ISO string
            onChange(new Date(val).toISOString());
          } else {
            onChange(null);
          }
        }}
        disabled={disabled}
      />
      {field.description && (
        <p className="text-sm text-muted-foreground">{field.description}</p>
      )}
      {error && <p className="text-sm text-red-500">{error}</p>}
    </div>
  );
}
