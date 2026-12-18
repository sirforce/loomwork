'use client';

/** Dry-run panel: fill in a sample entry, choose review decisions, and see the path. No email or webhook is sent. */
import { useState } from 'react';
import { FlaskConical, Play, X } from 'lucide-react';
import type { Answers, FormDefinition } from '@loomwork-cms/forms';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import type { DryRunEntry, DryRunSample } from '@/lib/forms/pipeline';
import type { PipelineStep } from '@/lib/forms/types';
import { FieldInput } from '../field-input';
import { META_FIELDS } from '../condition-builder';
import { NativeSelect } from '../ui';
import { cn } from '@/lib/utils';

export function TestRunPanel({
  definition,
  steps,
  onRun,
  path,
  onClose,
}: {
  definition: FormDefinition;
  steps: PipelineStep[];
  onRun: (sample: DryRunSample) => void;
  path: DryRunEntry[] | null;
  onClose: () => void;
}) {
  const [answers, setAnswers] = useState<Answers>({});
  const [hidden, setHidden] = useState<Record<string, string>>({});
  const [meta, setMeta] = useState<Record<string, string>>({});
  const [decisions, setDecisions] = useState<Record<string, 'approve' | 'reject'>>({});
  const inputs = definition.fields.filter((f) => !['statement', 'heading', 'section', 'calculation', 'file'].includes(f.type));
  const reviews = steps.filter((s) => s.type === 'review');

  return (
    <div className="space-y-5 p-4">
      <div className="flex items-start gap-2">
        <FlaskConical className="mt-0.5 h-5 w-5 text-primary" />
        <div className="flex-1">
          <h2 className="text-sm font-semibold">Test run</h2>
          <p className="text-xs text-muted-foreground">A dry run with a sample entry. Nothing is sent and nothing is stored.</p>
        </div>
        <Button type="button" variant="ghost" size="icon" className="h-10 w-10" aria-label="Close test run" onClick={onClose}>
          <X className="h-4 w-4" />
        </Button>
      </div>

      <form
        className="space-y-4"
        onSubmit={(e) => {
          e.preventDefault();
          onRun({ answers, hidden, meta, decisions });
        }}
      >
        <fieldset className="space-y-3">
          <legend className="mb-1 text-xs font-semibold uppercase tracking-wider text-muted-foreground">Sample answers</legend>
          {inputs.map((f) =>
            f.type === 'hidden' ? (
              <label key={f.key} className="block space-y-1 text-sm">
                <span className="font-medium">{f.label || f.key}</span> <span className="font-mono text-xs text-muted-foreground">(hidden)</span>
                <Input value={hidden[f.key] ?? ''} onChange={(e) => setHidden((h) => ({ ...h, [f.key]: e.target.value }))} />
              </label>
            ) : (
              <FieldInput key={f.key} field={{ ...f, required: false }} value={answers[f.key]} onChange={(v) => setAnswers((a) => ({ ...a, [f.key]: v }))} idPrefix="testrun" />
            )
          )}
        </fieldset>
        <fieldset className="space-y-2">
          <legend className="mb-1 text-xs font-semibold uppercase tracking-wider text-muted-foreground">Submission details</legend>
          {META_FIELDS.slice(0, 3).map((m) => (
            <label key={m} className="grid grid-cols-[7rem_1fr] items-center gap-2 text-sm">
              <span className="font-mono text-xs">{m}</span>
              <Input value={meta[m] ?? ''} onChange={(e) => setMeta((x) => ({ ...x, [m]: e.target.value }))} className="h-9" />
            </label>
          ))}
        </fieldset>
        {reviews.length > 0 && (
          <fieldset className="space-y-2">
            <legend className="mb-1 text-xs font-semibold uppercase tracking-wider text-muted-foreground">Review decisions</legend>
            {reviews.map((r) => (
              <label key={r.id} className="grid grid-cols-[1fr_8rem] items-center gap-2 text-sm">
                <span className="truncate">{r.name || r.id}</span>
                <NativeSelect className="h-9 py-1" value={decisions[r.id] ?? 'approve'} onChange={(e) => setDecisions((d) => ({ ...d, [r.id]: e.target.value as 'approve' | 'reject' }))}>
                  <option value="approve">Approve</option>
                  <option value="reject">Reject</option>
                </NativeSelect>
              </label>
            ))}
          </fieldset>
        )}
        <Button type="submit" className="h-11 w-full">
          <Play className="mr-1.5 h-4 w-4" /> Run
        </Button>
      </form>

      {path && (
        <section aria-labelledby="testrun-path" aria-live="polite">
          <h3 id="testrun-path" className="mb-2 text-sm font-semibold">
            Path taken
          </h3>
          {path.length === 0 ? (
            <p className="text-sm text-muted-foreground">The pipeline has no steps.</p>
          ) : (
            <ol className="space-y-1.5">
              {path.map((p, i) => (
                <li key={i} className={cn('rounded-md border p-2 text-sm', p.outcome === 'skipped' && 'border-dashed text-muted-foreground')}>
                  <span className="mr-1 font-mono text-xs text-muted-foreground">{i + 1}.</span>
                  <span className="font-medium">{p.name}</span>
                  <span className="ml-1 text-xs uppercase tracking-wide text-muted-foreground">{p.outcome}</span>
                  <p className="mt-0.5 text-xs">{p.detail}</p>
                </li>
              ))}
            </ol>
          )}
        </section>
      )}
    </div>
  );
}
