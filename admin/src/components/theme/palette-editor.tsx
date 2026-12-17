'use client';

import { useEffect, useState } from 'react';
import { Check, AlertTriangle, Wand2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';
import { checkPalette, fixPair, formatRatio, isHex, AA_TEXT, type Palette, type PaletteKey } from '@/lib/theme/contrast';
import { PALETTE_KEYS, PALETTE_LABELS } from '@/lib/theme/model';

interface PaletteEditorProps {
  scheme: 'Light' | 'Dark';
  /** Form path prefix: "colors" or "dark" */
  path: 'colors' | 'dark';
  palette: Palette;
  onChange: (palette: Palette) => void;
  errors: Record<string, string>;
  disabled?: boolean;
}

/** Hex text that keeps what is typed (even half a colour) and reports each change upward. */
function HexField({ id, label, value, onChange, error, disabled }: { id: string; label: string; value: string; onChange: (v: string) => void; error?: string; disabled?: boolean }) {
  const [text, setText] = useState(value);
  useEffect(() => setText(value), [value]);
  return (
    <input
      id={id}
      aria-label={label}
      aria-invalid={error ? true : undefined}
      aria-describedby={error ? `${id}-error` : undefined}
      value={text}
      disabled={disabled}
      spellCheck={false}
      autoComplete="off"
      maxLength={7}
      onChange={(e) => {
        let v = e.target.value.trim();
        if (v && !v.startsWith('#')) v = `#${v}`;
        if (/^#[0-9a-fA-F]{6}$/.test(v)) v = v.toUpperCase();
        setText(v);
        onChange(v);
      }}
      className={cn(
        'h-11 w-full min-w-0 rounded-md border bg-background px-2 font-mono text-sm uppercase ring-offset-background focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 disabled:opacity-70',
        error ? 'border-destructive' : 'border-input'
      )}
    />
  );
}

export function PaletteEditor({ scheme, path, palette, onChange, errors, disabled }: PaletteEditorProps) {
  const set = (key: PaletteKey, value: string) => onChange({ ...palette, [key]: value });
  const results = checkPalette(palette);

  return (
    <div className="space-y-5">
      {/* The palette at a glance */}
      <div className="flex h-10 overflow-hidden rounded-lg border" aria-hidden>
        {PALETTE_KEYS.map((key) => (
          <span key={key} className="flex-1" style={{ background: isHex(palette[key]) ? palette[key] : 'transparent' }} title={PALETTE_LABELS[key].label} />
        ))}
      </div>

      <div className="grid gap-3 sm:grid-cols-2">
        {PALETTE_KEYS.map((key) => {
          const id = `theme-${path}-${key}`;
          const error = errors[`${path}.${key}`];
          const { label, hint } = PALETTE_LABELS[key];
          return (
            <div key={key} className="space-y-1">
              <label htmlFor={id} className="text-sm font-medium">
                {label}
              </label>
              <div className="flex items-center gap-2">
                <input
                  type="color"
                  aria-label={`${scheme} ${label} colour`}
                  value={isHex(palette[key]) ? palette[key].toLowerCase() : '#000000'}
                  disabled={disabled}
                  onChange={(e) => set(key, e.target.value.toUpperCase())}
                  className="h-11 w-11 shrink-0 cursor-pointer rounded-md border border-input bg-background p-1 disabled:cursor-default"
                />
                <HexField id={id} label={`${scheme} ${label} hex`} value={palette[key]} onChange={(v) => set(key, v)} error={error} disabled={disabled} />
              </div>
              {error ? (
                <p id={`${id}-error`} className="text-xs text-destructive">
                  {error}
                </p>
              ) : (
                <p className="text-xs text-muted-foreground">{hint}</p>
              )}
            </div>
          );
        })}
      </div>

      <div className="space-y-2">
        <h4 className="text-sm font-medium">Contrast (WCAG AA, {AA_TEXT}:1 for text)</h4>
        <ul className="grid gap-2 sm:grid-cols-2">
          {results.map((r) => (
            <li key={r.id}>
              <div
                role="group"
                aria-label={`${scheme}: ${r.label}`}
                className={cn('flex min-h-[52px] items-center gap-3 rounded-lg border p-2', !r.passes && r.ratio !== null && 'border-amber-500/60 bg-amber-500/5')}
              >
                <span
                  aria-hidden
                  className="flex h-9 w-12 shrink-0 items-center justify-center rounded-md border text-sm font-semibold"
                  style={{ background: palette[r.bg], color: palette[r.fg] }}
                >
                  Aa
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-sm">{r.label}</span>
                  {r.ratio === null ? (
                    <span className="text-xs text-muted-foreground">Enter both colours</span>
                  ) : r.passes ? (
                    <span className="inline-flex items-center gap-1 text-xs text-emerald-700 dark:text-emerald-400">
                      <Check className="h-3 w-3" aria-hidden /> {formatRatio(r.ratio)} · AA pass
                    </span>
                  ) : (
                    <span className="inline-flex items-center gap-1 text-xs text-amber-700 dark:text-amber-400">
                      <AlertTriangle className="h-3 w-3" aria-hidden /> {formatRatio(r.ratio)} · Below AA
                    </span>
                  )}
                </span>
                {!r.passes && r.ratio !== null && !disabled && (
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    className="h-11 shrink-0"
                    onClick={() => onChange(fixPair(palette, r.id))}
                    aria-label={`Fix ${r.label.toLowerCase()} (adjusts ${PALETTE_LABELS[r.adjust].label.toLowerCase()})`}
                    title={`Adjusts ${PALETTE_LABELS[r.adjust].label.toLowerCase()} lightness until it passes`}
                  >
                    <Wand2 className="mr-1 h-3.5 w-3.5" aria-hidden /> Fix
                  </Button>
                )}
              </div>
            </li>
          ))}
        </ul>
      </div>
    </div>
  );
}
