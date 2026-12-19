'use client';

/**
 * Pipeline designer (spec 053): a vertical flowchart of processing steps with
 * branch lanes and review exits, an add-step palette between nodes, drag (or
 * keyboard) to reorder, a side panel per step, inline validation on the canvas,
 * and a dry-run "Test run" that highlights the path a sample entry takes.
 */
import { variableProblems } from '@/lib/forms/variables';
import { useEffect, useMemo, useRef, useState } from 'react';
import { DndContext, KeyboardSensor, PointerSensor, closestCenter, useSensor, useSensors, type DragEndEvent } from '@dnd-kit/core';
import { SortableContext, sortableKeyboardCoordinates, useSortable, verticalListSortingStrategy } from '@dnd-kit/sortable';
import { CSS } from '@dnd-kit/utilities';
import { AlertTriangle, ArrowDown, ArrowRight, ArrowUp, CheckCircle2, CircleDot, FlaskConical, GripVertical, Inbox, Loader2, Plus, RotateCcw, Save, X, XCircle } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { toast } from '@/components/ui/toaster';
import {
  DEFAULT_PIPELINE,
  STEP_TYPES,
  dryRun,
  edgesOf,
  moveStep,
  newStep,
  removeStep,
  renamePipelineStep,
  stepTypeInfo,
  validatePipeline,
  type DryRunEntry,
  type PipelineProblem,
} from '@/lib/forms/pipeline';
import { DEFAULT_DISPOSITIONS, DEFAULT_STATUSES, type Pipeline, type PipelineStep, type PipelineStepType } from '@/lib/forms/types';
import { useFormWorkspace } from '../form-workspace';
import { describeCondition } from '../condition-builder';
import { StepEditor } from './step-editor';
import { stepIcon } from './step-icons';
import { TestRunPanel } from './test-run';
import { cn } from '@/lib/utils';

export function PipelineDesigner() {
  const { form, saveSettings, setDirtyCheck } = useFormWorkspace();
  const initial = form.settings.pipeline?.steps?.length ? form.settings.pipeline : DEFAULT_PIPELINE;
  const [pipeline, setPipeline] = useState<Pipeline>(initial);
  const [saved, setSaved] = useState<string>(JSON.stringify(initial));
  const [selected, setSelected] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [testOpen, setTestOpen] = useState(false);
  const [path, setPath] = useState<DryRunEntry[] | null>(null);
  const dirty = JSON.stringify(pipeline) !== saved;
  const dirtyRef = useRef(dirty);
  dirtyRef.current = dirty;

  useEffect(() => {
    setDirtyCheck(() => dirtyRef.current);
    return () => setDirtyCheck(null);
  }, [setDirtyCheck]);

  const def = form.definition;
  const problems = useMemo(() => [...validatePipeline(pipeline, def), ...variableProblems(pipeline, def)], [pipeline, def]);
  const byStep = useMemo(() => {
    const m: Record<string, string[]> = {};
    for (const p of problems) if (p.step) (m[p.step] ??= []).push(p.message);
    return m;
  }, [problems]);
  const general = problems.filter((p) => !p.step);
  const statuses = form.settings.workflow?.statuses ?? DEFAULT_STATUSES;
  const dispositions = form.settings.workflow?.dispositions ?? DEFAULT_DISPOSITIONS;

  const update = (next: Pipeline) => {
    setPipeline(next);
    setPath(null);
  };
  const insert = (type: PipelineStepType, at: number) => {
    const step = newStep(type, pipeline, def);
    const steps = pipeline.steps.slice();
    steps.splice(at, 0, step);
    update({ ...pipeline, steps });
    setSelected(step.id);
  };

  async function save() {
    if (problems.length) {
      toast.error(`Fix ${problems.length} problem${problems.length > 1 ? 's' : ''} before saving`, { description: problems.slice(0, 2).map((p) => (p.step ? `${p.step}: ${p.message}` : p.message)).join('; ') });
      return;
    }
    setSaving(true);
    try {
      await saveSettings({ pipeline });
      setSaved(JSON.stringify(pipeline));
      toast.success('Pipeline saved', { description: 'New entries follow it right away.' });
    } catch (e) {
      toast.error('Could not save the pipeline', { description: (e as Error).message });
    } finally {
      setSaving(false);
    }
  }

  const sensors = useSensors(useSensor(PointerSensor, { activationConstraint: { distance: 6 } }), useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }));
  const onDragEnd = (e: DragEndEvent) => {
    if (!e.over || e.active.id === e.over.id) return;
    const index = pipeline.steps.findIndex((s) => s.id === e.over!.id);
    update(moveStep(pipeline, String(e.active.id), index));
  };

  const step = pipeline.steps.find((s) => s.id === selected);
  const visited = new Map((path ?? []).map((p, i) => [p.step, { ...p, order: i + 1 }]));

  return (
    <div className="flex h-full min-h-[560px] flex-col">
      <div role="toolbar" aria-label="Pipeline" className="flex flex-wrap items-center gap-2 border-b bg-background px-4 py-1.5">
        <p className="text-sm text-muted-foreground">
          {pipeline.steps.length} step{pipeline.steps.length === 1 ? '' : 's'}
          {dirty && <span className="ml-2 text-foreground">· Unsaved changes</span>}
        </p>
        <div className="ml-auto flex items-center gap-1">
          {problems.length > 0 && (
            <span className="mr-2 inline-flex items-center gap-1 text-sm text-destructive">
              <AlertTriangle className="h-4 w-4" /> {problems.length} problem{problems.length > 1 ? 's' : ''}
            </span>
          )}
          <Button type="button" variant={testOpen ? 'secondary' : 'ghost'} className="h-10" onClick={() => setTestOpen((v) => !v)} aria-pressed={testOpen}>
            <FlaskConical className="mr-1.5 h-4 w-4" /> Test run
          </Button>
          <Button
            type="button"
            variant="ghost"
            className="h-10"
            disabled={!dirty}
            onClick={() => {
              setPipeline(JSON.parse(saved));
              setPath(null);
            }}
          >
            <RotateCcw className="mr-1.5 h-4 w-4" /> Discard
          </Button>
          <Button type="button" className="h-10" disabled={!dirty || saving} onClick={() => void save()}>
            {saving ? <Loader2 className="mr-1.5 h-4 w-4 animate-spin" /> : <Save className="mr-1.5 h-4 w-4" />}
            Save pipeline
          </Button>
        </div>
      </div>

      <div className="grid min-h-0 flex-1 grid-cols-1 md:grid-cols-[minmax(0,1fr)_360px]">
        <main className="min-h-0 overflow-y-auto bg-muted/30 p-4 sm:p-6" aria-label="Pipeline flow">
          <div className="mx-auto max-w-2xl">
            {general.length > 0 && (
              <div role="alert" className="mb-4 rounded-md border border-destructive/40 bg-destructive/5 p-3 text-sm text-destructive">
                {general.map((p) => (
                  <p key={p.message}>{p.message}</p>
                ))}
              </div>
            )}
            <Terminal icon={Inbox} label="Entry received" detail="Validated, spam-checked and stored" />
            <AddStep onAdd={(t) => insert(t, 0)} label="Add a step at the start" />
            <DndContext sensors={sensors} collisionDetection={closestCenter} onDragEnd={onDragEnd}>
              <SortableContext items={pipeline.steps.map((s) => s.id)} strategy={verticalListSortingStrategy}>
                <ol className="space-y-0" aria-label="Steps">
                  {pipeline.steps.map((s, i) => (
                    <li key={s.id}>
                      <StepNode
                        step={s}
                        index={i}
                        steps={pipeline.steps}
                        selected={selected === s.id}
                        problems={byStep[s.id] ?? []}
                        visit={visited.get(s.id)}
                        dimmed={!!path && !visited.has(s.id)}
                        describe={(c) => describeCondition(c, def)}
                        onSelect={() => setSelected(s.id)}
                        onMove={(d) => update(moveStep(pipeline, s.id, i + d))}
                        onJump={(id) => {
                          setSelected(id);
                          document.getElementById(`pstep-${id}`)?.scrollIntoView({ behavior: 'smooth', block: 'center' });
                        }}
                      />
                      <AddStep onAdd={(t) => insert(t, i + 1)} label={`Add a step after ${s.name || s.id}`} />
                    </li>
                  ))}
                </ol>
              </SortableContext>
            </DndContext>
            <Terminal icon={CheckCircle2} label="Done" detail="The entry keeps its final status and disposition" />
          </div>
        </main>
        <aside aria-label={testOpen ? 'Test run' : 'Step settings'} className="min-h-0 overflow-y-auto border-t bg-background md:border-l md:border-t-0">
          {testOpen ? (
            <TestRunPanel
              definition={def}
              steps={pipeline.steps}
              onRun={(sample) => setPath(dryRun(pipeline, def, sample, { name: form.name, key: form.key, id: form.id }))}
              path={path}
              onClose={() => {
                setTestOpen(false);
                setPath(null);
              }}
            />
          ) : step ? (
            <StepEditor
              key={step.id}
              step={step}
              pipeline={pipeline}
              definition={def}
              statuses={statuses}
              dispositions={dispositions}
              problems={byStep[step.id] ?? []}
              onChange={(next) => update({ ...pipeline, steps: pipeline.steps.map((x) => (x.id === step.id ? next : x)) })}
              onRename={(to) => {
                const next = renamePipelineStep(pipeline, step.id, to);
                if (next === pipeline) toast.error('That step id is taken or invalid');
                else {
                  update(next);
                  setSelected(to);
                }
              }}
              onRemove={() => {
                update(removeStep(pipeline, step.id));
                setSelected(null);
              }}
            />
          ) : (
            <div className="space-y-4 p-4 text-sm">
              <h2 className="font-semibold">Processing pipeline</h2>
              <p className="text-muted-foreground">Every entry runs through these steps in order. Branches send it down a lane; review steps pause it until someone approves or rejects it in the inbox.</p>
              <p className="text-muted-foreground">Select a step to configure it, use + to add one, and drag the handle (or Space then arrow keys) to reorder.</p>
              <ProblemList problems={problems} onSelect={setSelected} />
            </div>
          )}
        </aside>
      </div>
    </div>
  );
}

function ProblemList({ problems, onSelect }: { problems: PipelineProblem[]; onSelect: (id: string) => void }) {
  if (!problems.length) return null;
  return (
    <ul className="space-y-1 text-destructive">
      {problems.map((p, i) => (
        <li key={i}>
          {p.step ? (
            <button type="button" className="text-left underline-offset-4 hover:underline" onClick={() => onSelect(p.step!)}>
              {p.step}: {p.message}
            </button>
          ) : (
            p.message
          )}
        </li>
      ))}
    </ul>
  );
}

function Terminal({ icon: Icon, label, detail }: { icon: React.ComponentType<{ className?: string }>; label: string; detail: string }) {
  return (
    <div className="mx-auto flex w-fit items-center gap-2 rounded-full border bg-card px-4 py-2 text-sm shadow-sm">
      <Icon className="h-4 w-4 text-primary" />
      <span className="font-medium">{label}</span>
      <span className="hidden text-xs text-muted-foreground sm:inline">· {detail}</span>
    </div>
  );
}

function AddStep({ onAdd, label }: { onAdd: (t: PipelineStepType) => void; label: string }) {
  const [open, setOpen] = useState(false);
  return (
    <div className="relative flex h-12 justify-center" aria-hidden={false}>
      <span className="absolute inset-y-0 left-1/2 w-px -translate-x-1/2 bg-border" aria-hidden />
      <Popover open={open} onOpenChange={setOpen}>
        <PopoverTrigger asChild>
          <button type="button" aria-label={label} className="relative z-10 my-auto flex h-8 w-8 items-center justify-center rounded-full border bg-background text-muted-foreground shadow-sm transition-colors hover:border-primary hover:text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
            <Plus className="h-4 w-4" />
          </button>
        </PopoverTrigger>
        <PopoverContent className="w-72 p-1" align="center">
          <ul role="menu" aria-label="Step types">
            {STEP_TYPES.map((t) => {
              const Icon = stepIcon(t.type);
              return (
                <li key={t.type} role="none">
                  <button
                    type="button"
                    role="menuitem"
                    className="flex min-h-[44px] w-full items-center gap-3 rounded px-2 text-left hover:bg-accent focus-visible:bg-accent focus-visible:outline-none"
                    onClick={() => {
                      onAdd(t.type);
                      setOpen(false);
                    }}
                  >
                    <Icon className="h-4 w-4 shrink-0 text-primary" />
                    <span>
                      <span className="block text-sm font-medium">{t.label}</span>
                      <span className="block text-xs text-muted-foreground">{t.description}</span>
                    </span>
                  </button>
                </li>
              );
            })}
          </ul>
        </PopoverContent>
      </Popover>
    </div>
  );
}

function summary(step: PipelineStep): string {
  const c = step.config ?? {};
  const l = (v: unknown) => (Array.isArray(v) ? v.join(', ') : String(v ?? ''));
  switch (step.type) {
    case 'notify':
      return `To ${l(c.to) || 'the environment address'} · “${String(c.subject ?? '')}”`;
    case 'autoreply':
      return c.email_field ? `Reply to {${String(c.email_field)}} · “${String(c.subject ?? '')}”` : 'No email field chosen';
    case 'webhook':
      return String(c.url || 'No URL');
    case 'hook':
      return c.module ? `Code hook ${String(c.module)}` : c.gate ? 'An HTTP gate' : 'No hook chosen';
    case 'assign':
      return l(c.round_robin) ? `Round robin: ${l(c.round_robin)}` : String(c.to || 'No one');
    case 'update':
      return [c.status && `status ${c.status}`, c.disposition && `disposition ${c.disposition}`, l(c.tags_add) && `+${l(c.tags_add)}`, c.due_in_hours && `due ${c.due_in_hours} h`].filter(Boolean).join(' · ') || 'No changes';
    case 'review':
      return `${l(c.reviewers) || 'No reviewers'}${c.due_in_hours ? ` · due in ${c.due_in_hours} h` : ''}`;
    case 'delay':
      return `Wait ${Number(c.hours) || 0} hours`;
    case 'branch':
      return `${((c.paths as unknown[]) ?? []).length} path(s) and otherwise`;
    case 'end':
      return 'Stop here';
  }
}

function StepNode({
  step,
  index,
  steps,
  selected,
  problems,
  visit,
  dimmed,
  describe,
  onSelect,
  onMove,
  onJump,
}: {
  step: PipelineStep;
  index: number;
  steps: PipelineStep[];
  selected: boolean;
  problems: string[];
  visit: (DryRunEntry & { order: number }) | undefined;
  dimmed: boolean;
  describe: (c: PipelineStep['when']) => string;
  onSelect: () => void;
  onMove: (d: -1 | 1) => void;
  onJump: (id: string) => void;
}) {
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({ id: step.id });
  const Icon = stepIcon(step.type);
  const info = stepTypeInfo(step.type);
  const edges = edgesOf(step, steps);
  const name = step.name || info.label;
  const following = steps[index + 1]?.id ?? null;
  const showExits = step.type === 'branch' || step.type === 'review' || (edges[0] && edges[0].to !== following);
  const nameOf = (id: string | null) => (id ? steps.find((s) => s.id === id)?.name || id : 'Done');

  return (
    <div
      ref={setNodeRef}
      id={`pstep-${step.id}`}
      style={{ transform: CSS.Translate.toString(transform), transition }}
      className={cn('relative', isDragging && 'z-10 opacity-60', dimmed && 'opacity-45')}
    >
      <div
        className={cn(
          'group flex rounded-xl border bg-card shadow-sm transition-shadow hover:shadow-md',
          selected && 'border-primary ring-2 ring-primary/40',
          problems.length > 0 && 'border-destructive/60',
          visit && (visit.outcome === 'skipped' ? 'border-dashed' : 'border-primary'),
          step.type === 'review' && 'bg-amber-500/5'
        )}
      >
        <button type="button" className="flex w-8 shrink-0 cursor-grab touch-none items-center justify-center rounded-l-xl text-muted-foreground hover:bg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring" aria-label={`Reorder ${name}. Press Space to pick up, arrow keys to move.`} {...attributes} {...listeners}>
          <GripVertical className="h-4 w-4" />
        </button>
        <button type="button" onClick={onSelect} aria-pressed={selected} className="min-w-0 flex-1 p-3 text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring">
          <span className="flex items-center gap-2">
            <span className={cn('flex h-8 w-8 shrink-0 items-center justify-center rounded-md', step.type === 'review' ? 'bg-amber-500/15 text-amber-700 dark:text-amber-300' : 'bg-accent text-accent-foreground')}>
              <Icon className="h-4 w-4" />
            </span>
            <span className="min-w-0">
              <span className="block truncate text-sm font-semibold">{name}</span>
              <span className="block truncate text-xs text-muted-foreground">{summary(step)}</span>
            </span>
            {visit && (
              <span className={cn('ml-auto inline-flex shrink-0 items-center gap-1 rounded-full px-2 py-0.5 text-xs font-medium', visit.outcome === 'skipped' ? 'bg-secondary text-muted-foreground' : 'bg-primary text-primary-foreground')}>
                {visit.outcome === 'skipped' ? <XCircle className="h-3 w-3" /> : <CircleDot className="h-3 w-3" />} {visit.order}
              </span>
            )}
          </span>
          {step.when && <span className="mt-2 block truncate rounded bg-muted px-2 py-1 text-xs text-muted-foreground">Only if {describe(step.when)}</span>}
          {problems.length > 0 && (
            <span className="mt-2 flex items-start gap-1 text-xs text-destructive">
              <AlertTriangle className="mt-0.5 h-3 w-3 shrink-0" /> {problems.join('; ')}
            </span>
          )}
          {visit && <span className="mt-1 block text-xs text-primary">{visit.detail}</span>}
        </button>
        <div className="flex flex-col justify-center gap-0.5 pr-1 opacity-0 transition-opacity focus-within:opacity-100 group-hover:opacity-100 [@media(hover:none)]:opacity-100">
          <button type="button" aria-label={`Move ${name} up`} disabled={index === 0} onClick={() => onMove(-1)} className="flex h-8 w-8 items-center justify-center rounded text-muted-foreground hover:bg-accent disabled:opacity-30">
            <ArrowUp className="h-3.5 w-3.5" />
          </button>
          <button type="button" aria-label={`Move ${name} down`} disabled={index === steps.length - 1} onClick={() => onMove(1)} className="flex h-8 w-8 items-center justify-center rounded text-muted-foreground hover:bg-accent disabled:opacity-30">
            <ArrowDown className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>
      {showExits && edges.length > 0 && (
        <div className={cn('mt-2 grid gap-2', edges.length > 1 ? 'sm:grid-cols-2' : 'grid-cols-1', edges.length === 3 && 'lg:grid-cols-3')} aria-label={`Exits of ${name}`}>
          {edges.map((e, i) => {
            const path = step.type === 'branch' && e.kind === 'path' ? ((step.config.paths as Array<{ when?: PipelineStep['when'] }>) ?? [])[i] : undefined;
            return (
              <div
                key={i}
                className={cn(
                  'flex items-center gap-2 rounded-lg border border-dashed px-3 py-2 text-xs',
                  e.kind === 'approve' && 'border-green-500/40 bg-green-500/5',
                  e.kind === 'reject' && 'border-destructive/40 bg-destructive/5',
                  e.kind === 'path' && 'border-primary/40 bg-primary/5'
                )}
              >
                {e.kind === 'approve' ? <CheckCircle2 className="h-3.5 w-3.5 text-green-600 dark:text-green-400" /> : e.kind === 'reject' ? <X className="h-3.5 w-3.5 text-destructive" /> : <ArrowRight className="h-3.5 w-3.5 text-primary" />}
                <span className="min-w-0 flex-1">
                  <span className="block font-medium">{e.label}</span>
                  {path?.when && <span className="block truncate text-muted-foreground">{describe(path.when)}</span>}
                </span>
                <button type="button" className="max-w-[55%] shrink-0 truncate rounded px-1.5 py-1 text-right font-medium text-primary underline-offset-4 hover:underline" onClick={() => e.to && onJump(e.to)} disabled={!e.to}>
                  → {nameOf(e.to)}
                </button>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
