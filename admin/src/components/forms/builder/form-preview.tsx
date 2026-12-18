'use client';

/**
 * Live preview of the draft, driven by the shared engine exactly as sites run
 * it: steps and jumps, conditional fields, validation, calculations, score and
 * endings. Nothing is submitted.
 */
import { useEffect, useMemo, useState } from 'react';
import { ArrowLeft, ArrowRight, Monitor, RotateCcw, Smartphone, Link2 } from 'lucide-react';
import {
  cleanAnswers,
  endingFor,
  nextStep,
  pathFor,
  renderTemplate,
  score,
  stepsFor,
  validateAnswers,
  validateStep,
  visibleFields,
  type Answers,
  type Ending,
  type FormDefinition,
} from '@loomwork-cms/forms';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { WIDTH_CLASS } from '@/lib/forms/fields';
import { FieldInput } from '../field-input';
import { cn } from '@/lib/utils';

export type Device = 'desktop' | 'mobile';

interface Props {
  definition: FormDefinition;
  formName: string;
  device: Device;
  onDeviceChange?: (d: Device) => void;
}

export function FormPreview({ definition: def, formName, device, onDeviceChange }: Props) {
  const [answers, setAnswers] = useState<Answers>({});
  const [hidden, setHidden] = useState<Record<string, string>>({});
  const [history, setHistory] = useState<string[]>([]);
  const [current, setCurrent] = useState<string | null>(null);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [ending, setEnding] = useState<Ending | null>(null);

  const hiddenFields = def.fields.filter((f) => f.type === 'hidden');
  const steps = useMemo(() => stepsFor(def), [def]);
  const single = def.layout === 'single';
  const shown = useMemo(() => new Set(visibleFields(def, answers, hidden).map((f) => f.key)), [def, answers, hidden]);
  const computed = useMemo(() => cleanAnswers(def, answers, hidden), [def, answers, hidden]);
  const path = useMemo(() => pathFor(def, answers, hidden), [def, answers, hidden]);
  const total = score(def, answers, hidden);

  const reset = () => {
    setAnswers({});
    setHistory([]);
    setCurrent(null);
    setErrors({});
    setEnding(null);
  };

  // Restart when the structure changes under the preview
  const structure = JSON.stringify([def.layout, steps.map((s) => s.id)]);
  useEffect(reset, [structure]);

  const stepId = current ?? path.steps[0] ?? steps[0]?.id ?? null;
  const step = steps.find((s) => s.id === stepId);
  const onPage = single ? def.fields.filter((f) => f.type !== 'hidden' && !f.admin_only) : (step?.fields ?? []).map((k) => def.fields.find((f) => f.key === k)!).filter(Boolean);
  const fields = onPage.filter((f) => shown.has(f.key));
  const position = Math.max(0, path.steps.indexOf(stepId ?? ''));
  const progress = single ? null : Math.round(((position + (ending ? 1 : 0)) / Math.max(1, path.steps.length)) * 100);

  const set = (key: string, v: unknown) => {
    setAnswers((a) => ({ ...a, [key]: v }));
    if (errors[key]) setErrors((e) => Object.fromEntries(Object.entries(e).filter(([k]) => k !== key)));
  };

  const focusFirstError = (errs: Record<string, string>) => {
    const k = Object.keys(errs)[0];
    if (k) requestAnimationFrame(() => document.getElementById(`preview-${k}`)?.focus());
  };

  const finish = (endingId?: string) => {
    const result = validateAnswers(def, answers, hidden);
    if (!result.ok) {
      setErrors(result.errors);
      focusFirstError(result.errors);
      return;
    }
    setEnding((endingId && def.endings?.find((e) => e.id === endingId)) || endingFor(def, answers, hidden));
  };

  const next = () => {
    if (single || !stepId) return finish();
    const errs = validateStep(def, stepId, answers, hidden);
    setErrors(errs);
    if (Object.keys(errs).length) return focusFirstError(errs);
    const r = nextStep(def, stepId, answers, hidden);
    if (r.type === 'step') {
      setHistory((h) => [...h, stepId]);
      setCurrent(r.id);
    } else finish(r.ending);
  };

  const back = () => {
    const prev = history[history.length - 1];
    if (!prev) return;
    setHistory((h) => h.slice(0, -1));
    setCurrent(prev);
    setErrors({});
  };

  const isLast = !single && stepId ? nextStep(def, stepId, answers, hidden).type === 'end' : true;
  const mobile = device === 'mobile';

  return (
    <div className="flex h-full flex-col">
      <div className="flex flex-wrap items-center gap-2 border-b px-3 py-2">
        {onDeviceChange && (
          <div role="radiogroup" aria-label="Preview device" className="flex rounded-md border p-0.5">
            {(['desktop', 'mobile'] as const).map((d) => {
              const Icon = d === 'desktop' ? Monitor : Smartphone;
              return (
                <button
                  key={d}
                  type="button"
                  role="radio"
                  aria-checked={device === d}
                  aria-label={d === 'desktop' ? 'Desktop' : 'Mobile'}
                  onClick={() => onDeviceChange(d)}
                  className={cn('flex h-9 w-11 items-center justify-center rounded', device === d ? 'bg-accent text-accent-foreground' : 'text-muted-foreground hover:text-foreground')}
                >
                  <Icon className="h-4 w-4" />
                </button>
              );
            })}
          </div>
        )}
        <span className="text-xs text-muted-foreground">Test mode · nothing is submitted</span>
        <span className="ml-auto text-xs tabular-nums text-muted-foreground" aria-live="polite">
          Score {total}
        </span>
        <Button type="button" variant="ghost" size="sm" className="h-9" onClick={reset}>
          <RotateCcw className="mr-1 h-4 w-4" /> Restart
        </Button>
      </div>

      {hiddenFields.length > 0 && (
        <details className="border-b px-3 py-2 text-sm">
          <summary className="flex min-h-[32px] cursor-pointer items-center gap-2 text-muted-foreground">
            <Link2 className="h-4 w-4" /> URL parameters ({hiddenFields.length})
          </summary>
          <div className="mt-2 grid gap-2 sm:grid-cols-2">
            {hiddenFields.map((f) => (
              <label key={f.key} className="space-y-1 text-xs">
                <span className="font-mono">?{f.key}=</span>
                <Input value={hidden[f.key] ?? ''} onChange={(e) => setHidden((h) => ({ ...h, [f.key]: e.target.value }))} placeholder={String(f.default ?? '')} />
              </label>
            ))}
          </div>
        </details>
      )}

      <div className="flex-1 overflow-y-auto bg-muted/40 p-4">
        <div className={cn('mx-auto rounded-xl border bg-card text-card-foreground shadow-sm transition-all', mobile ? 'max-w-[390px]' : 'max-w-2xl')} data-device={device}>
          {progress !== null && !ending && (
            <div className="h-1.5 overflow-hidden rounded-t-xl bg-muted" role="progressbar" aria-label="Progress" aria-valuenow={progress} aria-valuemin={0} aria-valuemax={100}>
              <div className="h-full bg-primary transition-all" style={{ width: `${progress}%` }} />
            </div>
          )}
          <div className="p-5 sm:p-6">
            {ending ? (
              <div className="py-8 text-center" role="status">
                <h2 className="font-display text-2xl font-semibold">{renderTemplate(ending.title ?? 'Thank you', def, { answers: computed, hidden, score: total, formName })}</h2>
                {ending.message && <p className="mt-2 whitespace-pre-wrap text-muted-foreground">{renderTemplate(ending.message, def, { answers: computed, hidden, score: total, formName })}</p>}
                {ending.redirect_url && <p className="mt-4 break-all text-xs text-muted-foreground">Then redirects to {ending.redirect_url}</p>}
                <Button type="button" variant="outline" className="mt-6 h-11" onClick={reset}>
                  Start again
                </Button>
              </div>
            ) : def.fields.length === 0 ? (
              <p className="py-12 text-center text-sm text-muted-foreground">Add fields to see the preview.</p>
            ) : (
              <form
                noValidate
                onSubmit={(e) => {
                  e.preventDefault();
                  next();
                }}
                aria-label={`${formName} preview`}
              >
                {step && 'title' in step && step.title && <h2 className="mb-1 font-display text-xl font-semibold">{step.title}</h2>}
                {step && 'description' in step && step.description && <p className="mb-4 text-sm text-muted-foreground">{step.description}</p>}
                <div className="grid grid-cols-12 gap-4">
                  {fields.map((f) => (
                    <div key={f.key} className={mobile ? 'col-span-12' : WIDTH_CLASS[f.width ?? 'full']}>
                      <FieldInput field={f} value={answers[f.key]} onChange={(v) => set(f.key, v)} error={errors[f.key]} idPrefix="preview" computed={computed[f.key]} />
                    </div>
                  ))}
                  {fields.length === 0 && <p className="col-span-12 text-sm text-muted-foreground">Nothing on this page is visible for these answers.</p>}
                </div>
                <div className="mt-6 flex items-center gap-2">
                  {history.length > 0 && (
                    <Button type="button" variant="outline" className="h-11" onClick={back}>
                      <ArrowLeft className="mr-1 h-4 w-4" /> Back
                    </Button>
                  )}
                  <Button type="submit" className="ml-auto h-11">
                    {isLast ? 'Submit' : 'Next'}
                    {!isLast && <ArrowRight className="ml-1 h-4 w-4" />}
                  </Button>
                </div>
              </form>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
