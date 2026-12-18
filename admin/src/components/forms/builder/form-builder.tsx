'use client';

/**
 * The form builder (spec 053): palette, drag-and-drop canvas with page and
 * ending rails, property inspector, live preview, undo/redo, autosave of the
 * draft, publish with inline definition errors, and version history.
 */
import { useCallback, useEffect, useMemo, useReducer, useRef, useState } from 'react';
import {
  DndContext,
  DragOverlay,
  KeyboardSensor,
  PointerSensor,
  closestCenter,
  pointerWithin,
  useSensor,
  useSensors,
  type Announcements,
  type CollisionDetection,
  type DragEndEvent,
  type DragStartEvent,
} from '@dnd-kit/core';
import { sortableKeyboardCoordinates } from '@dnd-kit/sortable';
import {
  AlertTriangle,
  CheckCircle2,
  CircleSlash,
  Cloud,
  CloudOff,
  Download,
  Eye,
  History,
  Keyboard,
  Loader2,
  MoreHorizontal,
  PanelLeft,
  Pencil,
  Redo2,
  Rocket,
  Undo2,
  Upload,
} from 'lucide-react';
import { validateDefinition, type Field, type FieldType, type FormDefinition } from '@loomwork-cms/forms';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from '@/components/ui/dropdown-menu';
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from '@/components/ui/tooltip';
import { toast } from '@/components/ui/toaster';
import { downloadFile, formsApi, FormsApiError, parseImportFile, toExportFile } from '@/lib/forms/api';
import { builderReducer, canRedo, canUndo, initialState, isDirty, pagesOf, problemsByTarget, type BuilderAction } from '@/lib/forms/builder-state';
import { typeInfo } from '@/lib/forms/fields';
import { useFormWorkspace } from '../form-workspace';
import { BuilderCanvas, FieldCard } from './canvas';
import { FormPreview, type Device } from './form-preview';
import { EndingInspector, FieldInspector, FormInspector, ShortcutList, StepInspector } from './inspector';
import { FieldPalette, PaletteDragPreview } from './palette';
import { EndingsRail, StepRail } from './rails';
import { VersionHistory } from './version-history';

type SaveState = 'idle' | 'saving' | 'saved' | 'error';
const AUTOSAVE_MS = 1200;

const kindOf = (id: unknown) => String(id).split(':')[0];

/** Fields drop on fields, pages or page chips; chips sort among themselves. */
export const builderCollision: CollisionDetection = (args) => {
  const kind = args.active.data.current?.kind as string | undefined;
  const allowed = kind === 'step' ? ['step'] : kind === 'ending' ? ['ending'] : ['field', 'page', 'step'];
  const scoped = { ...args, droppableContainers: args.droppableContainers.filter((c) => allowed.includes(kindOf(c.id))) };
  const hits = pointerWithin(scoped);
  if (hits.length) {
    const fields = hits.filter((h) => kindOf(h.id) === 'field' || kindOf(h.id) === 'step' || kindOf(h.id) === 'ending');
    return fields.length ? fields : hits;
  }
  return closestCenter(scoped);
};

/** Turn a finished drag into a builder action (exported for tests). */
export function actionForDrop(def: FormDefinition, active: Record<string, unknown> | undefined, over: Record<string, unknown> | undefined): BuilderAction | null {
  if (!active || !over) return null;
  if (active.kind === 'step' && over.kind === 'step') {
    const index = (def.steps ?? []).findIndex((s) => s.id === over.id);
    return index >= 0 && active.id !== over.id ? { type: 'moveStep', id: String(active.id), index } : null;
  }
  if (active.kind === 'ending' && over.kind === 'ending') {
    const index = (def.endings ?? []).findIndex((e) => e.id === over.id);
    return index >= 0 && active.id !== over.id ? { type: 'moveEnding', id: String(active.id), index } : null;
  }
  if (active.kind !== 'palette' && active.kind !== 'field') return null;
  let page: string | undefined;
  let index: number | undefined;
  if (over.kind === 'field') {
    page = String(over.page);
    index = pagesOf(def).find((p) => p.id === page)?.fields.indexOf(String(over.key));
  } else if (over.kind === 'page') page = String(over.page);
  else if (over.kind === 'step') page = String(over.id);
  else return null;
  if (active.kind === 'palette') return { type: 'addField', fieldType: active.type as FieldType, ...(page && page !== '__all__' && { page }), ...(index !== undefined && index >= 0 && { index }) };
  if (over.kind === 'field' && over.key === active.key) return null;
  return { type: 'moveField', key: String(active.key), ...(page && { page }), index: index !== undefined && index >= 0 ? index : Number.MAX_SAFE_INTEGER };
}

const isEditable = (el: EventTarget | null) => el instanceof HTMLElement && (el.isContentEditable || ['INPUT', 'TEXTAREA', 'SELECT'].includes(el.tagName));

export function FormBuilder() {
  const { form, setForm, reload, setDirtyCheck } = useFormWorkspace();
  const [state, dispatch] = useReducer(builderReducer, form.definition, initialState);
  const [saveState, setSaveState] = useState<SaveState>('idle');
  const [preview, setPreview] = useState(false);
  const [device, setDevice] = useState<Device>('desktop');
  const [historyOpen, setHistoryOpen] = useState(false);
  const [shortcutsOpen, setShortcutsOpen] = useState(false);
  const [paletteOpen, setPaletteOpen] = useState(false);
  const [publishing, setPublishing] = useState(false);
  const [serverProblems, setServerProblems] = useState<string[]>([]);
  const [showProblems, setShowProblems] = useState(false);
  const [activeDrag, setActiveDrag] = useState<Record<string, unknown> | null>(null);
  const searchRef = useRef<HTMLInputElement>(null);
  const importRef = useRef<HTMLInputElement>(null);
  const stateRef = useRef(state);
  stateRef.current = state;
  const savingRef = useRef<Promise<void> | null>(null);

  const def = state.definition;
  const validation = useMemo(() => validateDefinition(def), [def]);
  const problems = useMemo(() => problemsByTarget(def, [...validation.errors, ...serverProblems]), [def, validation.errors, serverProblems]);
  const problemCount = validation.errors.length + serverProblems.length;

  // ---------------------------------------------------------------- saving
  const save = useCallback(
    async (definition: FormDefinition, revision: number) => {
      setSaveState('saving');
      const run = (async () => {
        try {
          const saved = await formsApi.update(form.id, { definition });
          dispatch({ type: 'markSaved', revision });
          // Keep settings if the response leaves them out
          setForm({ ...form, ...saved, definition, settings: Object.keys(saved.settings).length ? saved.settings : form.settings });
          setSaveState('saved');
        } catch (e) {
          setSaveState('error');
          toast.error('Could not save the draft', { description: (e as Error).message, action: { label: 'Retry', onClick: () => void saveNow() } });
        }
      })();
      savingRef.current = run;
      await run;
      savingRef.current = null;
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [form, setForm]
  );

  const saveNow = useCallback(async () => {
    if (savingRef.current) await savingRef.current;
    const s = stateRef.current;
    if (isDirty(s)) await save(s.definition, s.revision);
  }, [save]);

  useEffect(() => {
    if (!isDirty(state)) return;
    const t = window.setTimeout(() => void save(state.definition, state.revision), AUTOSAVE_MS);
    return () => window.clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [state.revision]);

  useEffect(() => {
    setDirtyCheck(() => isDirty(stateRef.current) || savingRef.current !== null);
    return () => setDirtyCheck(null);
  }, [setDirtyCheck]);

  useEffect(() => setServerProblems([]), [state.revision]);

  // ---------------------------------------------------------------- actions
  const addField = (type: FieldType) => {
    const sel = state.selection;
    if (sel?.kind === 'field') {
      const pages = pagesOf(def);
      const page = pages.find((p) => p.fields.includes(sel.key));
      if (page) {
        dispatch({ type: 'addField', fieldType: type, ...(page.id !== '__all__' && { page: page.id }), index: page.fields.indexOf(sel.key) + 1 });
        return announce(`${typeInfo(type).label} field added`);
      }
    }
    dispatch({ type: 'addField', fieldType: type });
    announce(`${typeInfo(type).label} field added`);
  };

  const addPreset = (field: Field) => dispatch({ type: 'insertField', field: structuredClone(field) });

  const [liveMessage, setLiveMessage] = useState('');
  const announce = (m: string) => setLiveMessage(m);

  async function publish() {
    setShowProblems(true);
    if (!validation.ok) {
      toast.error(`Fix ${validation.errors.length} problem${validation.errors.length > 1 ? 's' : ''} before publishing`);
      return;
    }
    setPublishing(true);
    try {
      await saveNow();
      if (isDirty(stateRef.current)) throw new Error('The draft could not be saved.');
      const r = await formsApi.publish(form.id);
      toast.success(r.version ? `Published version ${r.version}` : 'Published', { description: 'Sites now receive this version.' });
      setShowProblems(false);
      await reload();
    } catch (e) {
      if (e instanceof FormsApiError && e.problems.length) {
        setServerProblems(e.problems);
        toast.error('The server found problems in the form', { description: e.problems.slice(0, 3).join('; ') });
      } else toast.error('Could not publish', { description: (e as Error).message });
    } finally {
      setPublishing(false);
    }
  }

  async function closeForm() {
    if (!window.confirm('Close this form? Sites stop accepting responses until you publish again.')) return;
    try {
      await formsApi.close(form.id);
      toast.success('Form closed');
      await reload();
    } catch (e) {
      toast.error('Could not close the form', { description: (e as Error).message });
    }
  }

  async function importDraft(file: File) {
    try {
      const input = parseImportFile(await file.text());
      dispatch({ type: 'replace', definition: input.definition! });
      toast.success('Imported into the draft', { description: 'Undo restores the previous draft.' });
    } catch (e) {
      toast.error('Import failed', { description: (e as Error).message });
    }
  }

  // ---------------------------------------------------------------- keyboard
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const mod = e.metaKey || e.ctrlKey;
      const k = e.key.toLowerCase();
      if (mod && k === 's') {
        e.preventDefault();
        void saveNow();
      } else if (mod && k === 'p') {
        e.preventDefault();
        setPreview((p) => !p);
      } else if (isEditable(e.target)) {
        return;
      } else if (mod && k === 'z') {
        e.preventDefault();
        dispatch({ type: e.shiftKey ? 'redo' : 'undo' });
      } else if (mod && k === 'y') {
        e.preventDefault();
        dispatch({ type: 'redo' });
      } else if (e.key === '/' && !mod) {
        e.preventDefault();
        setPreview(false);
        if (searchRef.current && searchRef.current.offsetParent !== null) searchRef.current.focus();
        else setPaletteOpen(true);
      } else if (e.key === '?' && !mod) {
        setShortcutsOpen(true);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [saveNow]);

  // ---------------------------------------------------------------- drag and drop
  const sensors = useSensors(useSensor(PointerSensor, { activationConstraint: { distance: 6 } }), useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }));
  const labelFor = (id: unknown) => {
    const [kind, rest] = String(id).split(/:(.*)/);
    if (kind === 'field') return def.fields.find((f) => f.key === rest)?.label || rest;
    if (kind === 'palette') return `new ${typeInfo(rest as FieldType).label} field`;
    if (kind === 'step') return def.steps?.find((s) => s.id === rest)?.title || rest;
    if (kind === 'ending') return def.endings?.find((e) => e.id === rest)?.title || rest;
    if (kind === 'page') return `page ${def.steps?.find((s) => s.id === rest)?.title ?? ''}`.trim();
    return String(id);
  };
  const announcements: Announcements = {
    onDragStart: ({ active }) => `Picked up ${labelFor(active.id)}.`,
    onDragOver: ({ active, over }) => (over ? `${labelFor(active.id)} is over ${labelFor(over.id)}.` : `${labelFor(active.id)} is not over a drop target.`),
    onDragEnd: ({ active, over }) => (over ? `${labelFor(active.id)} was dropped on ${labelFor(over.id)}.` : `${labelFor(active.id)} was dropped.`),
    onDragCancel: ({ active }) => `Moving ${labelFor(active.id)} was cancelled.`,
  };

  const onDragStart = (e: DragStartEvent) => setActiveDrag((e.active.data.current as Record<string, unknown>) ?? null);
  const onDragEnd = (e: DragEndEvent) => {
    setActiveDrag(null);
    const action = actionForDrop(def, e.active.data.current as Record<string, unknown> | undefined, e.over?.data.current as Record<string, unknown> | undefined);
    if (action) dispatch(action);
  };

  // ---------------------------------------------------------------- render
  const sel = state.selection;
  const selectedField = sel?.kind === 'field' ? def.fields.find((f) => f.key === sel.key) : undefined;

  const inspector = selectedField ? (
    <FieldInspector field={selectedField} definition={def} dispatch={dispatch} problems={problems.fields[selectedField.key]} />
  ) : sel?.kind === 'step' ? (
    <StepInspector id={sel.id} definition={def} dispatch={dispatch} problems={problems.steps[sel.id]} />
  ) : sel?.kind === 'ending' ? (
    <EndingInspector id={sel.id} definition={def} dispatch={dispatch} problems={problems.endings[sel.id]} />
  ) : (
    <FormInspector definition={def} dispatch={dispatch} formProblems={problems.form} />
  );

  return (
    <TooltipProvider delayDuration={300}>
      <div className="flex h-full min-h-[560px] flex-col">
        {/* Toolbar */}
        <div role="toolbar" aria-label="Builder" className="flex flex-wrap items-center gap-1 border-b bg-background px-3 py-1.5 sm:px-4">
          <ToolbarButton label="Undo (Ctrl/⌘ Z)" onClick={() => dispatch({ type: 'undo' })} disabled={!canUndo(state)} icon={Undo2} />
          <ToolbarButton label="Redo (Ctrl/⌘ Shift Z)" onClick={() => dispatch({ type: 'redo' })} disabled={!canRedo(state)} icon={Redo2} />
          <span className="mx-1 h-6 w-px bg-border" aria-hidden />
          <Button type="button" variant="ghost" className="h-10 lg:hidden" onClick={() => setPaletteOpen(true)}>
            <PanelLeft className="mr-1.5 h-4 w-4" /> Add field
          </Button>
          <SaveIndicator state={saveState} dirty={isDirty(state)} onRetry={() => void saveNow()} />
          <div className="ml-auto flex items-center gap-1">
            {problemCount > 0 && (
              <Button type="button" variant="ghost" className="h-10 text-destructive hover:text-destructive" onClick={() => setShowProblems((v) => !v)} aria-expanded={showProblems}>
                <AlertTriangle className="mr-1.5 h-4 w-4" />
                {problemCount} problem{problemCount > 1 ? 's' : ''}
              </Button>
            )}
            <Button type="button" variant={preview ? 'secondary' : 'ghost'} className="h-10" onClick={() => setPreview((p) => !p)} aria-pressed={preview}>
              {preview ? <Pencil className="mr-1.5 h-4 w-4" /> : <Eye className="mr-1.5 h-4 w-4" />}
              {preview ? 'Edit' : 'Preview'}
            </Button>
            <ToolbarButton label="Version history" onClick={() => setHistoryOpen(true)} icon={History} />
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button type="button" variant="ghost" size="icon" className="h-10 w-10" aria-label="More actions">
                  <MoreHorizontal className="h-4 w-4" />
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end">
                <DropdownMenuItem onSelect={() => downloadFile(`${form.key}.form.json`, JSON.stringify(toExportFile({ ...form, definition: def }), null, 2))}>
                  <Download className="mr-2 h-4 w-4" /> Export JSON
                </DropdownMenuItem>
                <DropdownMenuItem onSelect={() => importRef.current?.click()}>
                  <Upload className="mr-2 h-4 w-4" /> Import JSON into draft
                </DropdownMenuItem>
                <DropdownMenuItem onSelect={() => setShortcutsOpen(true)}>
                  <Keyboard className="mr-2 h-4 w-4" /> Keyboard shortcuts
                </DropdownMenuItem>
                {form.status === 'published' && (
                  <>
                    <DropdownMenuSeparator />
                    <DropdownMenuItem className="text-destructive focus:text-destructive" onSelect={() => void closeForm()}>
                      <CircleSlash className="mr-2 h-4 w-4" /> Close form
                    </DropdownMenuItem>
                  </>
                )}
              </DropdownMenuContent>
            </DropdownMenu>
            <input
              ref={importRef}
              type="file"
              accept="application/json,.json"
              className="hidden"
              aria-label="Import a form definition"
              onChange={(e) => {
                const f = e.target.files?.[0];
                if (f) void importDraft(f);
                e.target.value = '';
              }}
            />
            <Button type="button" className="h-10" onClick={() => void publish()} disabled={publishing}>
              {publishing ? <Loader2 className="mr-1.5 h-4 w-4 animate-spin" /> : <Rocket className="mr-1.5 h-4 w-4" />}
              {form.status === 'published' ? 'Publish changes' : form.status === 'closed' ? 'Reopen' : 'Publish'}
            </Button>
          </div>
        </div>

        {showProblems && problemCount > 0 && (
          <div role="alert" className="max-h-40 overflow-y-auto border-b border-destructive/40 bg-destructive/5 px-4 py-2 text-sm">
            <p className="mb-1 font-medium text-destructive">Fix these before publishing:</p>
            <ul className="list-inside list-disc space-y-0.5 text-destructive">
              {[...validation.errors, ...serverProblems].map((p) => (
                <li key={p}>
                  <ProblemLink problem={p} def={def} onSelect={(s) => dispatch({ type: 'select', selection: s })} />
                </li>
              ))}
            </ul>
          </div>
        )}

        <div aria-live="polite" className="sr-only">
          {liveMessage}
        </div>

        {preview ? (
          <div className="min-h-0 flex-1">
            <FormPreview definition={def} formName={form.name} device={device} onDeviceChange={setDevice} />
          </div>
        ) : (
          <DndContext sensors={sensors} collisionDetection={builderCollision} onDragStart={onDragStart} onDragEnd={onDragEnd} onDragCancel={() => setActiveDrag(null)} accessibility={{ announcements }}>
            <div className="grid min-h-0 flex-1 grid-cols-1 md:grid-cols-[minmax(0,1fr)_320px] lg:grid-cols-[240px_minmax(0,1fr)_340px]">
              <aside aria-label="Add fields" className="hidden min-h-0 border-r bg-background lg:block">
                <FieldPalette onAdd={addField} onAddPreset={addPreset} searchRef={searchRef} />
              </aside>
              <main className="min-h-0 overflow-y-auto bg-muted/30 p-3 sm:p-5" aria-label="Form canvas">
                <div className="mx-auto max-w-3xl space-y-4">
                  <StepRail definition={def} selection={sel} dispatch={dispatch} problems={problems.steps} />
                  <BuilderCanvas definition={def} selection={sel} problems={problems.fields} stepProblems={problems.steps} dispatch={dispatch} onOpenPalette={() => setPaletteOpen(true)} />
                  <EndingsRail definition={def} selection={sel} dispatch={dispatch} problems={problems.endings} />
                  {sel && (
                    <button type="button" className="text-xs text-muted-foreground underline-offset-4 hover:underline" onClick={() => dispatch({ type: 'select', selection: null })}>
                      Show form settings
                    </button>
                  )}
                </div>
              </main>
              <aside aria-label="Properties" className="min-h-0 overflow-y-auto border-t bg-background md:border-l md:border-t-0">
                {inspector}
              </aside>
            </div>
            <DragOverlay dropAnimation={null}>
              {activeDrag?.kind === 'palette' ? (
                <PaletteDragPreview type={activeDrag.type as FieldType} label={typeInfo(activeDrag.type as FieldType).label} />
              ) : activeDrag?.kind === 'field' ? (
                (() => {
                  const f = def.fields.find((x) => x.key === activeDrag.key);
                  return f ? (
                    <ul className="grid w-[min(28rem,80vw)] grid-cols-12">
                      <FieldCard field={{ ...f, width: 'full' }} page={String(activeDrag.page)} selected={false} dispatch={() => undefined} overlay />
                    </ul>
                  ) : null;
                })()
              ) : null}
            </DragOverlay>
          </DndContext>
        )}
      </div>

      <Dialog open={paletteOpen} onOpenChange={setPaletteOpen}>
        <DialogContent className="flex h-[80vh] max-w-md flex-col p-0">
          <DialogHeader className="px-4 pt-4">
            <DialogTitle>Add a field</DialogTitle>
            <DialogDescription>It goes after the selected field.</DialogDescription>
          </DialogHeader>
          <FieldPalette
            className="min-h-0 flex-1"
            onAdd={(t) => {
              addField(t);
              setPaletteOpen(false);
            }}
            onAddPreset={(f) => {
              addPreset(f);
              setPaletteOpen(false);
            }}
          />
        </DialogContent>
      </Dialog>

      <Dialog open={shortcutsOpen} onOpenChange={setShortcutsOpen}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>Keyboard shortcuts</DialogTitle>
            <DialogDescription>Every drag-and-drop action also works from the keyboard.</DialogDescription>
          </DialogHeader>
          <div className="text-sm">
            <ShortcutList />
          </div>
        </DialogContent>
      </Dialog>

      <VersionHistory
        open={historyOpen}
        onOpenChange={setHistoryOpen}
        formId={form.id}
        draft={def}
        onRestore={(d, v) => {
          dispatch({ type: 'replace', definition: d });
          toast.success(`Restored version ${v} to the draft`, { description: 'Publish to make it live. Undo brings your draft back.' });
        }}
      />
    </TooltipProvider>
  );
}

function ToolbarButton({ label, onClick, disabled, icon: Icon }: { label: string; onClick: () => void; disabled?: boolean; icon: React.ComponentType<{ className?: string }> }) {
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <Button type="button" variant="ghost" size="icon" className="h-10 w-10" onClick={onClick} disabled={disabled} aria-label={label}>
          <Icon className="h-4 w-4" />
        </Button>
      </TooltipTrigger>
      <TooltipContent>{label}</TooltipContent>
    </Tooltip>
  );
}

function SaveIndicator({ state, dirty, onRetry }: { state: SaveState; dirty: boolean; onRetry: () => void }) {
  if (state === 'error')
    return (
      <button type="button" onClick={onRetry} className="flex h-10 items-center gap-1.5 rounded px-2 text-xs text-destructive hover:underline">
        <CloudOff className="h-4 w-4" /> Not saved · Retry
      </button>
    );
  if (state === 'saving')
    return (
      <span className="flex items-center gap-1.5 px-2 text-xs text-muted-foreground" role="status">
        <Loader2 className="h-4 w-4 animate-spin" /> Saving…
      </span>
    );
  if (dirty)
    return (
      <span className="flex items-center gap-1.5 px-2 text-xs text-muted-foreground" role="status">
        <Cloud className="h-4 w-4" /> Unsaved changes
      </span>
    );
  return (
    <span className="flex items-center gap-1.5 px-2 text-xs text-muted-foreground" role="status">
      <CheckCircle2 className="h-4 w-4 text-green-600 dark:text-green-400" /> {state === 'saved' ? 'Draft saved' : 'Up to date'}
    </span>
  );
}

function ProblemLink({ problem, def, onSelect }: { problem: string; def: FormDefinition; onSelect: (s: { kind: 'field'; key: string } | { kind: 'step'; id: string } | { kind: 'ending'; id: string }) => void }) {
  const t = problemsByTarget(def, [problem]);
  const field = Object.keys(t.fields)[0];
  const step = Object.keys(t.steps)[0];
  const ending = Object.keys(t.endings)[0];
  const target = field ? { kind: 'field' as const, key: field } : step ? { kind: 'step' as const, id: step } : ending ? { kind: 'ending' as const, id: ending } : null;
  if (!target) return <>{problem}</>;
  return (
    <button type="button" className="text-left underline-offset-4 hover:underline" onClick={() => onSelect(target)}>
      {problem}
    </button>
  );
}
