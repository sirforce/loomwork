'use client';

/**
 * The builder canvas: pages of field cards on a 12-column grid. Cards sort with
 * dnd-kit (pointer or keyboard: focus the handle, Space to lift, arrows to move,
 * Space to drop), resize by dragging their right edge (or arrow keys on the
 * handle), and offer move, duplicate and delete buttons.
 */
import { useRef, useState } from 'react';
import { useDroppable } from '@dnd-kit/core';
import { SortableContext, rectSortingStrategy, useSortable } from '@dnd-kit/sortable';
import { CSS } from '@dnd-kit/utilities';
import { AlertTriangle, ArrowDown, ArrowUp, Copy, EyeOff, GitBranch, GripVertical, Layers, Lock, Plus, Trash2 } from 'lucide-react';
import type { Field, FieldWidth, FormDefinition } from '@loomwork-cms/forms';
import { Button } from '@/components/ui/button';
import { pagesOf, offPage, type BuilderAction, type Selection } from '@/lib/forms/builder-state';
import { colsFor, typeInfo, widthForCols, WIDTHS, WIDTH_CLASS } from '@/lib/forms/fields';
import { fieldIcon } from './field-icons';
import { cn } from '@/lib/utils';

interface Props {
  definition: FormDefinition;
  selection: Selection;
  problems: Record<string, string[]>;
  stepProblems: Record<string, string[]>;
  dispatch: (a: BuilderAction) => void;
  onOpenPalette?: () => void;
}

export function BuilderCanvas({ definition, selection, problems, stepProblems, dispatch, onOpenPalette }: Props) {
  const pages = pagesOf(definition);
  const tray = definition.fields.filter(offPage);
  const oneByOne = definition.layout !== 'single' && pages[0]?.virtual;

  return (
    <div className="space-y-6">
      {oneByOne && definition.fields.length > 0 && (
        <div className="flex flex-wrap items-center gap-3 rounded-lg border border-dashed bg-card p-3 text-sm">
          <Layers className="h-4 w-4 text-primary" aria-hidden />
          <span className="text-muted-foreground">One question per screen: each field is its own step.</span>
          <Button type="button" variant="outline" size="sm" className="ml-auto h-9" onClick={() => dispatch({ type: 'enablePages' })}>
            Group into pages
          </Button>
        </div>
      )}
      {pages.map((page, i) => (
        <PageSection
          key={page.id}
          page={page}
          index={i}
          count={pages.length}
          definition={definition}
          selection={selection}
          problems={problems}
          stepProblems={stepProblems[page.id]}
          dispatch={dispatch}
          {...(onOpenPalette && { onOpenPalette })}
        />
      ))}
      {tray.length > 0 && (
        <section aria-labelledby="tray-title" className="rounded-lg border border-dashed p-3">
          <h3 id="tray-title" className="mb-2 flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-muted-foreground">
            <EyeOff className="h-3.5 w-3.5" /> Not shown to respondents
          </h3>
          <ul className="grid grid-cols-1 gap-2 sm:grid-cols-2">
            {tray.map((f) => (
              <li key={f.key}>
                <button
                  type="button"
                  onClick={() => dispatch({ type: 'select', selection: { kind: 'field', key: f.key } })}
                  aria-pressed={selection?.kind === 'field' && selection.key === f.key}
                  className={cn(
                    'flex min-h-[44px] w-full items-center gap-2 rounded-md border bg-card px-3 text-left text-sm hover:border-primary/50',
                    selection?.kind === 'field' && selection.key === f.key && 'border-primary ring-1 ring-primary'
                  )}
                >
                  {f.admin_only ? <Lock className="h-4 w-4 text-muted-foreground" /> : <EyeOff className="h-4 w-4 text-muted-foreground" />}
                  <span className="truncate">{f.label || f.key}</span>
                  <span className="ml-auto font-mono text-xs text-muted-foreground">{f.type === 'hidden' ? `?${f.key}=` : 'admin only'}</span>
                </button>
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}

function PageSection({
  page,
  index,
  count,
  definition,
  selection,
  problems,
  stepProblems,
  dispatch,
  onOpenPalette,
}: {
  page: ReturnType<typeof pagesOf>[number];
  index: number;
  count: number;
  definition: FormDefinition;
  selection: Selection;
  problems: Record<string, string[]>;
  stepProblems: string[] | undefined;
  dispatch: (a: BuilderAction) => void;
  onOpenPalette?: () => void;
}) {
  const { setNodeRef, isOver } = useDroppable({ id: `page:${page.id}`, data: { kind: 'page', page: page.id } });
  const fields = page.fields.map((k) => definition.fields.find((f) => f.key === k)!).filter(Boolean);
  const selected = selection?.kind === 'step' && selection.id === page.id;
  const step = definition.steps?.find((s) => s.id === page.id);

  return (
    <section
      id={`page-${page.id}`}
      aria-label={page.virtual ? 'Form fields' : `Page ${index + 1}: ${page.title || page.id}`}
      className={cn('rounded-xl border bg-card shadow-sm transition-colors', selected && 'ring-2 ring-primary', isOver && 'border-primary bg-accent/40')}
    >
      {!page.virtual && (
        <header className="flex items-center gap-2 border-b px-4 py-2">
          <button
            type="button"
            className="flex min-h-[40px] min-w-0 flex-1 items-center gap-2 text-left"
            onClick={() => dispatch({ type: 'select', selection: { kind: 'step', id: page.id } })}
          >
            <span className="rounded bg-secondary px-1.5 py-0.5 text-xs font-medium tabular-nums text-muted-foreground">
              {index + 1}/{count}
            </span>
            <span className="truncate font-display font-semibold">{page.title || page.id}</span>
            {step?.next?.length ? (
              <span className="inline-flex items-center gap-1 rounded-full bg-accent px-2 py-0.5 text-xs text-accent-foreground">
                <GitBranch className="h-3 w-3" /> {step.next.length} jump{step.next.length > 1 ? 's' : ''}
              </span>
            ) : null}
            {stepProblems?.length ? (
              <span className="inline-flex items-center gap-1 text-xs text-destructive">
                <AlertTriangle className="h-3.5 w-3.5" /> {stepProblems.length}
              </span>
            ) : null}
          </button>
        </header>
      )}
      <div ref={setNodeRef} className="p-3 sm:p-4">
        <SortableContext items={fields.map((f) => `field:${f.key}`)} strategy={rectSortingStrategy}>
          <ul className="grid grid-cols-12 gap-3" data-grid aria-label={page.virtual ? 'Fields' : `Fields on ${page.title || page.id}`}>
            {fields.map((f) => (
              <FieldCard
                key={f.key}
                field={f}
                page={page.id}
                selected={selection?.kind === 'field' && selection.key === f.key}
                problems={problems[f.key]}
                dispatch={dispatch}
              />
            ))}
          </ul>
        </SortableContext>
        {fields.length === 0 && (
          <div className="flex flex-col items-center justify-center gap-2 rounded-lg border-2 border-dashed px-4 py-10 text-center text-sm text-muted-foreground">
            <p>{page.virtual ? 'Drag a field here from the palette, or press a field type to add it.' : 'This page is empty. Drag fields here.'}</p>
            {onOpenPalette && (
              <Button type="button" variant="outline" size="sm" className="h-11" onClick={onOpenPalette}>
                <Plus className="mr-1 h-4 w-4" /> Add a field
              </Button>
            )}
          </div>
        )}
      </div>
    </section>
  );
}

export function FieldCard({
  field: f,
  page,
  selected,
  problems,
  dispatch,
  overlay,
}: {
  field: Field;
  page: string;
  selected: boolean;
  problems?: string[] | undefined;
  dispatch: (a: BuilderAction) => void;
  overlay?: boolean;
}) {
  const sortable = useSortable({ id: `field:${f.key}`, data: { kind: 'field', key: f.key, page }, disabled: overlay === true });
  const [resizeCols, setResizeCols] = useState<number | null>(null);
  const cardRef = useRef<HTMLLIElement | null>(null);
  const Icon = fieldIcon(f.type);
  const width: FieldWidth = resizeCols ? widthForCols(resizeCols) : f.width ?? 'full';
  const label = f.label || typeInfo(f.type).label;

  const style = overlay ? undefined : { transform: CSS.Translate.toString(sortable.transform), transition: sortable.transition };
  const select = () => dispatch({ type: 'select', selection: { kind: 'field', key: f.key } });

  const onResizeStart = (e: React.PointerEvent) => {
    e.preventDefault();
    e.stopPropagation();
    const card = cardRef.current;
    const grid = card?.parentElement;
    if (!card || !grid) return;
    const gridRect = grid.getBoundingClientRect();
    const colWidth = gridRect.width / 12;
    const left = card.getBoundingClientRect().left;
    let cols = colsFor(f.width);
    const move = (ev: PointerEvent) => {
      cols = Math.max(3, Math.min(12, Math.round((ev.clientX - left) / colWidth)));
      setResizeCols(cols);
    };
    const up = () => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
      setResizeCols(null);
      dispatch({ type: 'setWidth', key: f.key, width: widthForCols(cols) });
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
  };

  const stepWidth = (dir: -1 | 1) => {
    const i = WIDTHS.findIndex((w) => w.id === (f.width ?? 'full'));
    const next = WIDTHS[Math.max(0, Math.min(WIDTHS.length - 1, i + dir))]!;
    dispatch({ type: 'setWidth', key: f.key, width: next.id });
  };

  return (
    <li
      ref={(node) => {
        cardRef.current = node;
        if (!overlay) sortable.setNodeRef(node);
      }}
      style={style}
      className={cn(WIDTH_CLASS[width], 'relative', sortable.isDragging && 'z-10 opacity-40')}
      data-field={f.key}
      onKeyDown={(e) => {
        if (e.target !== e.currentTarget && (e.target as HTMLElement).dataset.cardAction !== 'select') return;
        const mod = e.metaKey || e.ctrlKey;
        if (e.altKey && (e.key === 'ArrowUp' || e.key === 'ArrowDown')) {
          e.preventDefault();
          dispatch({ type: 'moveFieldBy', key: f.key, delta: e.key === 'ArrowUp' ? -1 : 1 });
          requestAnimationFrame(() => document.querySelector<HTMLElement>(`[data-field="${f.key}"] [data-card-action="select"]`)?.focus());
        } else if (mod && e.key.toLowerCase() === 'd') {
          e.preventDefault();
          dispatch({ type: 'duplicateField', key: f.key });
        } else if (e.key === 'Delete' || (e.key === 'Backspace' && mod)) {
          e.preventDefault();
          dispatch({ type: 'removeField', key: f.key });
        }
      }}
    >
      <div
        className={cn(
          'group relative flex h-full rounded-lg border bg-background transition-shadow hover:border-primary/50 hover:shadow-sm',
          selected && 'border-primary ring-1 ring-primary',
          problems?.length && 'border-destructive/60',
          overlay && 'shadow-xl ring-2 ring-primary'
        )}
      >
        <button
          type="button"
          className="flex w-7 shrink-0 cursor-grab touch-none items-center justify-center rounded-l-lg text-muted-foreground hover:bg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring active:cursor-grabbing"
          aria-label={`Move ${label}. Press Space to pick up, arrow keys to move, Space to drop.`}
          {...(overlay ? {} : sortable.attributes)}
          {...(overlay ? {} : sortable.listeners)}
        >
          <GripVertical className="h-4 w-4" />
        </button>
        <button
          type="button"
          data-card-action="select"
          onClick={select}
          aria-pressed={selected}
          aria-describedby={problems?.length ? `card-${f.key}-problems` : undefined}
          className="min-w-0 flex-1 px-3 py-2.5 text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
        >
          <span className="flex items-center gap-2">
            <Icon className="h-4 w-4 shrink-0 text-primary" aria-hidden />
            <span className="truncate text-sm font-medium">
              {label}
              {f.required && <span className="ml-0.5 text-destructive" aria-label="required">*</span>}
            </span>
          </span>
          <span className="mt-1 flex flex-wrap items-center gap-1.5 text-xs text-muted-foreground">
            <span className="font-mono">{f.key}</span>
            {f.show_if && (
              <span className="inline-flex items-center gap-0.5 rounded bg-accent px-1 text-accent-foreground">
                <GitBranch className="h-3 w-3" /> logic
              </span>
            )}
            {f.type === 'calculation' && <span className="truncate font-mono">= {f.formula}</span>}
          </span>
          <FieldSketch field={f} />
          {problems?.length ? (
            <span id={`card-${f.key}-problems`} className="mt-1.5 flex items-start gap-1 text-xs text-destructive">
              <AlertTriangle className="mt-0.5 h-3 w-3 shrink-0" /> {problems.join('; ')}
            </span>
          ) : null}
        </button>
        {!overlay && (
          <div className="absolute right-3 top-1.5 flex gap-0.5 rounded-md bg-background/90 opacity-0 shadow-sm transition-opacity focus-within:opacity-100 group-hover:opacity-100 [@media(hover:none)]:opacity-100">
            <IconAction label={`Move ${label} up`} onClick={() => dispatch({ type: 'moveFieldBy', key: f.key, delta: -1 })} icon={ArrowUp} />
            <IconAction label={`Move ${label} down`} onClick={() => dispatch({ type: 'moveFieldBy', key: f.key, delta: 1 })} icon={ArrowDown} />
            <IconAction label={`Duplicate ${label}`} onClick={() => dispatch({ type: 'duplicateField', key: f.key })} icon={Copy} />
            <IconAction label={`Delete ${label}`} onClick={() => dispatch({ type: 'removeField', key: f.key })} icon={Trash2} destructive />
          </div>
        )}
        {!overlay && (
          <button
            type="button"
            onPointerDown={onResizeStart}
            onKeyDown={(e) => {
              if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
                e.preventDefault();
                e.stopPropagation();
                stepWidth(e.key === 'ArrowLeft' ? -1 : 1);
              }
            }}
            role="slider"
            aria-label={`Width of ${label}`}
            aria-valuemin={3}
            aria-valuemax={12}
            aria-valuenow={colsFor(width)}
            aria-valuetext={`${WIDTHS.find((w) => w.id === width)?.label} width`}
            className="absolute -right-1.5 top-1/2 hidden h-10 w-3 -translate-y-1/2 cursor-ew-resize items-center justify-center rounded-full opacity-0 focus-visible:opacity-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring group-hover:opacity-100 sm:flex"
          >
            <span className="h-6 w-1 rounded-full bg-primary/60" />
          </button>
        )}
        {resizeCols && (
          <span className="absolute -top-6 right-0 rounded bg-primary px-1.5 py-0.5 text-xs text-primary-foreground" aria-live="polite">
            {WIDTHS.find((w) => w.id === width)?.label}
          </span>
        )}
      </div>
    </li>
  );
}

function IconAction({ label, onClick, icon: Icon, destructive }: { label: string; onClick: () => void; icon: React.ComponentType<{ className?: string }>; destructive?: boolean }) {
  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      onClick={(e) => {
        e.stopPropagation();
        onClick();
      }}
      className={cn('flex h-8 w-8 items-center justify-center rounded text-muted-foreground hover:bg-accent hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring', destructive && 'hover:text-destructive')}
    >
      <Icon className="h-3.5 w-3.5" />
    </button>
  );
}

/** A faint sketch of the control, so the canvas reads like the form. */
function FieldSketch({ field: f }: { field: Field }) {
  const bar = 'mt-2 block h-7 rounded border border-dashed bg-muted/40';
  switch (f.type) {
    case 'heading':
    case 'section':
      return f.text ? <span className="mt-1 block truncate text-xs text-muted-foreground">{f.text}</span> : null;
    case 'statement':
      return <span className="mt-1 line-clamp-2 block text-xs text-muted-foreground">{f.text}</span>;
    case 'long_text':
      return <span className={cn(bar, 'h-12')} aria-hidden />;
    case 'single_choice':
    case 'multi_choice':
      return (
        <span className="mt-2 flex flex-wrap gap-1" aria-hidden>
          {(f.options ?? []).slice(0, 4).map((o) => (
            <span key={o.value} className="rounded-full border px-2 py-0.5 text-[11px] text-muted-foreground">
              {o.label}
            </span>
          ))}
          {(f.options?.length ?? 0) > 4 && <span className="text-[11px] text-muted-foreground">+{f.options!.length - 4}</span>}
        </span>
      );
    case 'rating':
      return <span className="mt-1 block text-sm tracking-widest text-brand-saffron" aria-hidden>{'★'.repeat(f.max ?? 5)}</span>;
    case 'nps':
    case 'scale': {
      const lo = f.type === 'nps' ? 0 : f.min ?? 1;
      const hi = f.type === 'nps' ? 10 : f.max ?? 10;
      return (
        <span className="mt-2 flex gap-0.5" aria-hidden>
          {Array.from({ length: Math.min(11, hi - lo + 1) }, (_, i) => (
            <span key={i} className="h-5 flex-1 rounded-sm border bg-muted/40 text-center text-[10px] leading-5 text-muted-foreground">
              {lo + i}
            </span>
          ))}
        </span>
      );
    }
    case 'calculation':
    case 'hidden':
    case 'consent':
    case 'yes_no':
      return null;
    default:
      return <span className={bar} aria-hidden />;
  }
}
