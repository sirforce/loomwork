'use client';

import { FONT_INFO, THEME_PRESETS, type ThemePreset } from '@/lib/theme/model';

/** The seven demo themes as starting points; choosing one fills the form (nothing is saved yet). */
export function PresetGallery({ onApply, disabled }: { onApply: (preset: ThemePreset) => void; disabled?: boolean }) {
  return (
    <ul className="grid grid-cols-1 gap-3 min-[480px]:grid-cols-2 xl:grid-cols-4">
      {THEME_PRESETS.map((preset) => {
        const t = preset.theme;
        const dark = t.mode === 'dark';
        const p = (dark ? t.dark : t.colors)!;
        const heading = FONT_INFO[t.fonts!.heading!];
        const body = FONT_INFO[t.fonts!.body!];
        return (
          <li key={preset.id}>
            <button
              type="button"
              disabled={disabled}
              onClick={() => onApply(preset)}
              aria-label={`Use the ${preset.label} preset (${preset.demo})`}
              className="group flex h-full w-full flex-col overflow-hidden rounded-lg border text-left transition hover:-translate-y-0.5 hover:shadow-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 disabled:pointer-events-none disabled:opacity-70"
            >
              <span aria-hidden className="block p-3" style={{ background: p.background, color: p.text }}>
                <span className="block truncate text-lg font-bold leading-tight" style={{ fontFamily: heading.stack }}>
                  {preset.demo}
                </span>
                <span className="mt-0.5 block truncate text-[11px]" style={{ fontFamily: body.stack, color: p.muted }}>
                  {heading.label} / {body.label}
                </span>
                <span className="mt-2 flex items-center gap-1.5">
                  <span
                    className="inline-block px-2 py-0.5 text-[10px] font-semibold"
                    style={{
                      background: t.buttons === 'outline' ? 'transparent' : p.primary,
                      color: t.buttons === 'outline' ? p.primary : p.on_primary,
                      border: `1px solid ${p.primary}`,
                      borderRadius: t.buttons === 'pill' ? 999 : t.buttons === 'square' ? 0 : 4,
                    }}
                  >
                    Button
                  </span>
                  <span className="h-3 w-3 rounded-full" style={{ background: p.accent }} />
                  <span className="h-3 w-3 rounded-full border" style={{ background: p.surface, borderColor: p.border }} />
                </span>
              </span>
              <span className="flex flex-1 flex-col gap-0.5 border-t bg-card p-3">
                <span className="text-sm font-semibold">{preset.label}</span>
                <span className="text-xs text-muted-foreground">{preset.description}</span>
              </span>
            </button>
          </li>
        );
      })}
    </ul>
  );
}
