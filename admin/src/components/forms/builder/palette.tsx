'use client';

/**
 * The field palette: grouped, searchable, plus the user's saved presets.
 * Drag an item onto the canvas, or press it (click, Enter or Space) to add the
 * field after the selected one.
 */
import { forwardRef, useEffect, useState } from 'react';
import { useDraggable } from '@dnd-kit/core';
import { Bookmark, Search, X } from 'lucide-react';
import type { Field, FieldType } from '@loomwork-cms/forms';
import { Input } from '@/components/ui/input';
import { PALETTE_GROUPS, searchPalette, type FieldTypeInfo } from '@/lib/forms/fields';
import { fieldIcon } from './field-icons';
import { cn } from '@/lib/utils';

const PRESETS_KEY = 'loomwork.forms.presets';

export interface Preset {
  name: string;
  field: Field;
}

export function loadPresets(): Preset[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = JSON.parse(window.localStorage.getItem(PRESETS_KEY) ?? '[]');
    return Array.isArray(raw) ? raw.filter((p) => p && typeof p.name === 'string' && p.field?.type) : [];
  } catch {
    return [];
  }
}

export function savePreset(p: Preset) {
  const list = loadPresets().filter((x) => x.name !== p.name);
  window.localStorage.setItem(PRESETS_KEY, JSON.stringify([...list, p].slice(-30)));
  window.dispatchEvent(new Event('loomwork-presets'));
}

export function removePreset(name: string) {
  window.localStorage.setItem(PRESETS_KEY, JSON.stringify(loadPresets().filter((x) => x.name !== name)));
  window.dispatchEvent(new Event('loomwork-presets'));
}

interface Props {
  onAdd: (type: FieldType) => void;
  onAddPreset: (field: Field) => void;
  searchRef?: React.Ref<HTMLInputElement>;
  className?: string;
}

export function FieldPalette({ onAdd, onAddPreset, searchRef, className }: Props) {
  const [q, setQ] = useState('');
  const [presets, setPresets] = useState<Preset[]>([]);
  useEffect(() => {
    const refresh = () => setPresets(loadPresets());
    refresh();
    window.addEventListener('loomwork-presets', refresh);
    return () => window.removeEventListener('loomwork-presets', refresh);
  }, []);

  const results = searchPalette(q);
  const matchingPresets = presets.filter((p) => !q || p.name.toLowerCase().includes(q.toLowerCase()));

  return (
    <div className={cn('flex h-full flex-col', className)}>
      <div className="border-b p-3">
        <div className="relative">
          <Search className="absolute left-2.5 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" aria-hidden />
          <Input
            ref={searchRef}
            type="search"
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder="Search fields"
            aria-label="Search fields"
            className="h-10 pl-8"
            onKeyDown={(e) => {
              if (e.key === 'Enter' && results[0]) {
                e.preventDefault();
                onAdd(results[0].type);
                setQ('');
              }
              if (e.key === 'Escape') setQ('');
            }}
          />
        </div>
      </div>
      <div className="flex-1 space-y-4 overflow-y-auto p-3" role="list" aria-label="Field types">
        {matchingPresets.length > 0 && (
          <section aria-labelledby="palette-presets">
            <h3 id="palette-presets" className="mb-1.5 px-1 text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
              My presets
            </h3>
            <ul className="space-y-1">
              {matchingPresets.map((p) => (
                <li key={p.name} className="group flex items-center">
                  <button
                    type="button"
                    onClick={() => onAddPreset(p.field)}
                    className="flex min-h-[40px] flex-1 items-center gap-2 rounded-md px-2 text-left text-sm hover:bg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                  >
                    <Bookmark className="h-4 w-4 text-brand-saffron" aria-hidden />
                    <span className="truncate">{p.name}</span>
                  </button>
                  <button type="button" onClick={() => removePreset(p.name)} aria-label={`Remove preset ${p.name}`} className="rounded p-2 text-muted-foreground opacity-0 hover:text-foreground focus:opacity-100 group-hover:opacity-100">
                    <X className="h-3.5 w-3.5" />
                  </button>
                </li>
              ))}
            </ul>
          </section>
        )}
        {PALETTE_GROUPS.map((g) => {
          const items = results.filter((t) => t.group === g.id);
          if (!items.length) return null;
          return (
            <section key={g.id} aria-labelledby={`palette-${g.id}`}>
              <h3 id={`palette-${g.id}`} className="mb-1.5 px-1 text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
                {g.label}
              </h3>
              <ul className="grid grid-cols-1 gap-1">
                {items.map((t) => (
                  <li key={t.type}>
                    <PaletteItem info={t} onAdd={() => onAdd(t.type)} />
                  </li>
                ))}
              </ul>
            </section>
          );
        })}
        {results.length === 0 && matchingPresets.length === 0 && <p className="px-1 text-sm text-muted-foreground">No field types match “{q}”.</p>}
      </div>
    </div>
  );
}

function PaletteItem({ info, onAdd }: { info: FieldTypeInfo; onAdd: () => void }) {
  const { attributes, listeners, setNodeRef, isDragging } = useDraggable({ id: `palette:${info.type}`, data: { kind: 'palette', type: info.type } });
  // Keyboard users press the item to add it; dnd-kit's keyboard dragging is for the canvas.
  const { role: _role, tabIndex: _tab, ...a11y } = attributes;
  void _role;
  void _tab;
  return <PaletteButton ref={setNodeRef} info={info} onAdd={onAdd} dragging={isDragging} {...a11y} {...listeners} />;
}

const PaletteButton = forwardRef<HTMLButtonElement, { info: FieldTypeInfo; onAdd: () => void; dragging?: boolean } & React.HTMLAttributes<HTMLButtonElement>>(
  ({ info, onAdd, dragging, ...rest }, ref) => {
    const Icon = fieldIcon(info.type);
    return (
      <button
        ref={ref}
        type="button"
        {...rest}
        onClick={onAdd}
        onKeyDown={(e) => {
          if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault();
            onAdd();
          }
        }}
        title={info.description}
        aria-label={`Add ${info.label} field`}
        className={cn(
          'flex min-h-[40px] w-full cursor-grab items-center gap-2.5 rounded-md border border-transparent px-2 text-left text-sm transition-colors hover:border-border hover:bg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring active:cursor-grabbing',
          dragging && 'opacity-50'
        )}
      >
        <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded bg-secondary text-primary">
          <Icon className="h-4 w-4" aria-hidden />
        </span>
        <span className="truncate">{info.label}</span>
      </button>
    );
  }
);
PaletteButton.displayName = 'PaletteButton';

/** The card shown under the pointer while dragging from the palette. */
export function PaletteDragPreview({ type, label }: { type: FieldType; label: string }) {
  const Icon = fieldIcon(type);
  return (
    <div className="flex w-56 items-center gap-2.5 rounded-md border bg-card px-3 py-2 text-sm shadow-lg">
      <Icon className="h-4 w-4 text-primary" />
      {label}
    </div>
  );
}
