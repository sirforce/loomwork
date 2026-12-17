'use client';

import * as React from 'react';
import { cn } from '@/lib/utils';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';

export type FieldType =
  | 'text'
  | 'email'
  | 'url'
  | 'phone'
  | 'password'
  | 'number'
  | 'decimal'
  | 'date'
  | 'datetime'
  | 'time'
  | 'search';

export interface SmartInputProps {
  name: string;
  label: string;
  type?: FieldType;
  description?: string;
  placeholder?: string;
  required?: boolean;
  maxLength?: number;
  pattern?: string;
  patternMessage?: string;
  prefix?: React.ReactNode;
  suffix?: React.ReactNode;
  value?: string;
  onChange?: (value: string) => void;
  error?: string;
  disabled?: boolean;
  autoComplete?: string;
  className?: string;
}

/**
 * Get HTML input attributes based on field type
 * Provides proper keyboard and validation for mobile devices
 */
function getInputProps(type: FieldType = 'text') {
  switch (type) {
    case 'email':
      return {
        type: 'email' as const,
        inputMode: 'email' as const,
        autoComplete: 'email',
        pattern: '[a-z0-9._%+-]+@[a-z0-9.-]+\\.[a-z]{2,}$',
      };
    case 'url':
      return {
        type: 'url' as const,
        inputMode: 'url' as const,
        autoComplete: 'url',
        pattern: 'https?://.+',
      };
    case 'phone':
      return {
        type: 'tel' as const,
        inputMode: 'tel' as const,
        autoComplete: 'tel',
      };
    case 'number':
      return {
        type: 'text' as const,
        inputMode: 'numeric' as const,
        autoComplete: 'off',
        pattern: '[0-9]*',
      };
    case 'decimal':
      return {
        type: 'text' as const,
        inputMode: 'decimal' as const,
        autoComplete: 'off',
        pattern: '[0-9]*\\.?[0-9]*',
      };
    case 'date':
      return {
        type: 'date' as const,
        inputMode: undefined,
        autoComplete: 'off',
      };
    case 'datetime':
      return {
        type: 'datetime-local' as const,
        inputMode: undefined,
        autoComplete: 'off',
      };
    case 'time':
      return {
        type: 'time' as const,
        inputMode: undefined,
        autoComplete: 'off',
      };
    case 'search':
      return {
        type: 'search' as const,
        inputMode: 'search' as const,
        autoComplete: 'off',
      };
    case 'password':
      return {
        type: 'password' as const,
        inputMode: 'text' as const,
        autoComplete: 'current-password',
      };
    default:
      return {
        type: 'text' as const,
        inputMode: 'text' as const,
        autoComplete: 'off',
      };
  }
}

export function SmartInput({
  name,
  label,
  type = 'text',
  description,
  placeholder,
  required,
  maxLength,
  pattern,
  patternMessage: _patternMessage, // Reserved for future validation
  prefix,
  suffix,
  value = '',
  onChange,
  error,
  disabled,
  autoComplete,
  className,
}: SmartInputProps) {
  const inputProps = getInputProps(type);
  const [charCount, setCharCount] = React.useState(value.length);

  const handleChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const newValue = e.target.value;
    setCharCount(newValue.length);
    onChange?.(newValue);
  };

  const showCounter = maxLength && charCount > (maxLength * 0.8);

  return (
    <div className={cn('space-y-2', className)}>
      <Label htmlFor={name} className="flex items-center gap-1">
        {label}
        {required && <span className="text-destructive">*</span>}
      </Label>

      <div className="relative">
        {prefix && (
          <span className="absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground">
            {prefix}
          </span>
        )}

        <Input
          id={name}
          name={name}
          type={inputProps.type}
          inputMode={inputProps.inputMode}
          autoComplete={autoComplete || inputProps.autoComplete}
          pattern={pattern || inputProps.pattern}
          maxLength={maxLength}
          placeholder={placeholder}
          value={value}
          onChange={handleChange}
          disabled={disabled}
          required={required}
          aria-describedby={description ? `${name}-desc` : undefined}
          aria-invalid={error ? 'true' : undefined}
          className={cn(
            'w-full',
            prefix && 'pl-8',
            (suffix || showCounter) && 'pr-16'
          )}
        />

        {(suffix || showCounter) && (
          <span className="absolute right-3 top-1/2 -translate-y-1/2 text-muted-foreground text-sm flex items-center gap-2">
            {showCounter && (
              <span className={cn(
                'text-xs',
                charCount > maxLength! && 'text-destructive'
              )}>
                {charCount}/{maxLength}
              </span>
            )}
            {suffix}
          </span>
        )}
      </div>

      {description && (
        <p id={`${name}-desc`} className="text-sm text-muted-foreground">
          {description}
        </p>
      )}

      {error && (
        <p className="text-sm text-destructive" role="alert">
          {error}
        </p>
      )}
    </div>
  );
}

/**
 * Field length limits as per spec
 */
export const fieldLimits = {
  title: { recommended: 100, max: 255 },
  slug: { recommended: 100, max: 255 },
  shortDescription: { recommended: 200, max: 500 },
  email: { max: 254 },
  url: { max: 2048 },
  phone: { max: 50 },
  shortText: { recommended: 500, max: 1000 },
  longText: { recommended: 5000, max: 10000 },
  richText: { recommended: 50000, max: 100000 },
};
