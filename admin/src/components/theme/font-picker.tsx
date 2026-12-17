'use client';

import { cn } from '@/lib/utils';
import { FONT_INFO, THEME_FONTS, type ThemeFont } from '@/lib/theme/model';

interface FontPickerProps {
  name: 'heading' | 'body';
  label: string;
  value: ThemeFont;
  onChange: (font: ThemeFont) => void;
  disabled?: boolean;
  error?: string;
}

const CATEGORY_ORDER = ['Sans serif', 'Serif', 'Display', 'Monospace'] as const;

/**
 * A list of the theme fonts, each drawn in its own family where this device has it
 * (Inter and Space Grotesk ship with the Admin UI; others fall back to a similar
 * system family), with a line about its character. No fonts are fetched.
 */
export function FontPicker({ name, label, value, onChange, disabled, error }: FontPickerProps) {
  const sample = name === 'heading' ? 'The quick brown fox' : 'Readable paragraphs, all day long.';
  return (
    <fieldset className="min-w-0 space-y-2" disabled={disabled}>
      <legend className="text-sm font-medium">{label}</legend>
      <div
        role="radiogroup"
        aria-label={label}
        aria-invalid={error ? true : undefined}
        className="max-h-80 space-y-3 overflow-y-auto rounded-lg border p-2"
      >
        {CATEGORY_ORDER.map((category) => {
          const fonts = THEME_FONTS.filter((f) => FONT_INFO[f].category === category);
          if (!fonts.length) return null;
          return (
            <div key={category} className="space-y-1">
              <p className="px-1 text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">{category}</p>
              {fonts.map((font) => {
                const info = FONT_INFO[font];
                const checked = font === value;
                return (
                  <label
                    key={font}
                    className={cn(
                      'flex min-h-[44px] cursor-pointer items-start gap-3 rounded-md border px-2 py-1.5 transition-colors',
                      'has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-ring',
                      checked ? 'border-primary bg-primary/5' : 'border-transparent hover:bg-muted/60',
                      disabled && 'cursor-default hover:bg-transparent'
                    )}
                  >
                    <input
                      type="radio"
                      name={`theme-font-${name}`}
                      value={font}
                      checked={checked}
                      disabled={disabled}
                      onChange={() => onChange(font)}
                      className="mt-1.5 h-4 w-4 shrink-0 accent-primary"
                    />
                    <span className="min-w-0">
                      <span data-font-sample className="block truncate text-lg leading-snug" style={{ fontFamily: info.stack }}>
                        {info.label}
                      </span>
                      <span className="block truncate text-xs text-muted-foreground" style={{ fontFamily: info.stack }}>
                        {sample}
                      </span>
                      <span className="block text-xs text-muted-foreground">{info.description}</span>
                    </span>
                  </label>
                );
              })}
            </div>
          );
        })}
      </div>
      {error && <p className="text-xs text-destructive">{error}</p>}
    </fieldset>
  );
}
