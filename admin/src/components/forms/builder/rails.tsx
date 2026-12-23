'use client';

/**
 * Step rail (pages) and endings rail. Chips sort by drag or keyboard; fields can
 * be dropped on a page chip to move them there. Click a chip to edit it in the
 * inspector.
 */
import { SortableContext, horizontalListSortingStrategy, useSortable } from '@dnd-kit/sortable';
import { CSS } from '@dnd-kit/utilities';
import { AlertTriangle, Flag, GripVertical, Plus, X } from 'lucide-react';
import type { FormDefinition } from '@loomwork-cms/forms';
import { Button } from '@/components/ui/button';
import { hasPages, type BuilderAction, type Selection } from '@/lib/forms/builder-state';
import { cn } from '@/lib/utils';

interface RailProps {
  definition: FormDefinition;
  selection: Selection;
  dispatch: (a: BuilderAction) => void;
  problems: Record<string, string[]>;
}

export function StepRail({ definition, selection, dispatch, problems }: RailProps) {
  if (definition.layout === 'single') return null;
  const steps = definition.steps ?? [];
  return (
    <nav aria-label="Pages" className="flex items-center gap-2 overflow-x-auto pb-1">
      <span className="shrink-0 text-xs font-semibold uppercase tracking-wider text-muted-foreground">Pages</span>
      {hasPages(definition) ? (
        <SortableContext items={steps.map((s) => `step:${s.id}`)} strategy={horizontalListSortingStrategy}>
          <ol className="flex items-center gap-1.5">
            {steps.map((s, i) => (
              <RailChip
                key={s.id}
                id={`step:${s.id}`}
                data={{ kind: 'step', id: s.id }}
                label={s.title || s.id}
                prefix={String(i + 1)}
                selected={selection?.kind === 'step' && selection.id === s.id}
                problems={problems[s.id]}
                onSelect={() => {
                  dispatch({ type: 'select', selection: { kind: 'step', id: s.id } });
                  document.getElementById(`page-${s.id}`)?.scrollIntoView({ behavior: 'smooth', block: 'start' });
                }}
                count={s.fields.length}
              />
            ))}
          </ol>
        </SortableContext>
      ) : (
        <span className="shrink-0 rounded-full border border-dashed px-3 py-1 text-xs text-muted-foreground">One per field</span>
      )}
      <Button type="button" variant="ghost" size="sm" className="h-9 shrink-0" onClick={() => dispatch({ type: 'addStep' })}>
        <Plus className="mr-1 h-4 w-4" /> Page
      </Button>
    </nav>
  );
}

export function EndingsRail({ definition, selection, dispatch, problems }: RailProps) {
  const endings = definition.endings ?? [];
  const fallback = (endings.find((e) => !e.when) ?? endings[endings.length - 1])?.id;
  return (
    <section aria-labelledby="endings-title" className="rounded-xl border border-dashed bg-card/60 p-3">
      <div className="mb-2 flex items-center gap-2">
        <Flag className="h-4 w-4 text-primary" aria-hidden />
        <h3 id="endings-title" className="text-sm font-semibold">
          Endings
        </h3>
        <span className="text-xs text-muted-foreground">The first whose condition matches is shown; otherwise the first without a condition.</span>
        <Button type="button" variant="ghost" size="sm" className="ml-auto h-9" onClick={() => dispatch({ type: 'addEnding' })}>
          <Plus className="mr-1 h-4 w-4" /> Ending
        </Button>
      </div>
      {endings.length === 0 ? (
        <p className="text-sm text-muted-foreground">No endings: respondents see a default “Thank you”.</p>
      ) : (
        <SortableContext items={endings.map((e) => `ending:${e.id}`)} strategy={horizontalListSortingStrategy}>
          <ol className="flex flex-wrap gap-1.5" aria-label="Endings">
            {endings.map((e) => (
              <RailChip
                key={e.id}
                id={`ending:${e.id}`}
                data={{ kind: 'ending', id: e.id }}
                label={e.title || e.id}
                // What `endingFor` does: the first without a condition is the fallback; one after it is only reached by a jump
                prefix={e.when ? 'if' : e.id === fallback ? 'else' : '·'}
                onRemove={() => dispatch({ type: 'removeEnding', id: e.id })}
                removeLabel={`Remove ending: ${e.title || e.id}`}
                selected={selection?.kind === 'ending' && selection.id === e.id}
                problems={problems[e.id]}
                onSelect={() => dispatch({ type: 'select', selection: { kind: 'ending', id: e.id } })}
              />
            ))}
          </ol>
        </SortableContext>
      )}
    </section>
  );
}

function RailChip({
  id,
  data,
  label,
  prefix,
  selected,
  problems,
  onSelect,
  count,
  onRemove,
  removeLabel,
}: {
  id: string;
  data: Record<string, unknown>;
  label: string;
  prefix: string;
  selected: boolean;
  problems?: string[] | undefined;
  onSelect: () => void;
  count?: number;
  /** With it, the chip has a button that takes it away (undo brings it back) */
  onRemove?: () => void;
  removeLabel?: string;
}) {
  const { attributes, listeners, setNodeRef, transform, transition, isDragging, isOver } = useSortable({ id, data });
  return (
    <li
      ref={setNodeRef}
      style={{ transform: CSS.Translate.toString(transform), transition }}
      className={cn(
        'flex shrink-0 items-center rounded-full border bg-background text-sm transition-colors',
        selected && 'border-primary bg-accent text-accent-foreground',
        isDragging && 'opacity-50',
        isOver && !isDragging && 'border-primary ring-2 ring-primary/40'
      )}
    >
      <button type="button" className="flex h-9 w-6 cursor-grab touch-none items-center justify-center rounded-l-full text-muted-foreground hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring" aria-label={`Reorder ${label}`} {...attributes} {...listeners}>
        <GripVertical className="h-3.5 w-3.5" />
      </button>
      <button type="button" onClick={onSelect} aria-pressed={selected} className={cn('flex h-9 items-center gap-1.5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring', onRemove ? 'pr-1' : 'rounded-r-full pr-3')}>
        <span className="text-xs tabular-nums text-muted-foreground">{prefix}</span>
        <span className="max-w-[10rem] truncate">{label}</span>
        {count !== undefined && <span className="text-xs tabular-nums text-muted-foreground">({count})</span>}
        {problems?.length ? <AlertTriangle className="h-3.5 w-3.5 text-destructive" aria-label={`${problems.length} problems`} /> : null}
      </button>
      {onRemove && (
        <button type="button" onClick={onRemove} aria-label={removeLabel ?? 'Remove'} title={removeLabel ?? 'Remove'} className="flex h-9 w-9 items-center justify-center rounded-r-full text-muted-foreground hover:text-destructive focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
          <X className="h-3.5 w-3.5" />
        </button>
      )}
    </li>
  );
}
