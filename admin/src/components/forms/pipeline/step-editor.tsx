'use client';

/** Side panel that configures one pipeline step, by type. */
import { useEffect, useMemo, useState } from 'react';
import { KeyRound, Plus, Trash2 } from 'lucide-react';
import type { FormDefinition } from '@loomwork-cms/forms';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Switch } from '@/components/ui/switch';
import { stepTypeInfo } from '@/lib/forms/pipeline';
import { DEFAULT_DISPOSITIONS, DEFAULT_STATUSES, type BranchPath, type Pipeline, type PipelineStep } from '@/lib/forms/types';
import { ConditionBuilder } from '../condition-builder';
import { TemplateInput } from '../merge-tag-picker';
import { FieldRow, ListInput, NativeSelect, humanize } from '../ui';
import { stepIcon } from './step-icons';
import { variablesAt } from '@/lib/forms/variables';
import { CaptureEditor, HeadersEditor, JsonBodyEditor } from './webhook-extras';
import { HookChooser } from './hook-chooser';
import { ReviewExtras, ReviewerWarning } from './review-extras';

interface Props {
  step: PipelineStep;
  pipeline: Pipeline;
  definition: FormDefinition;
  statuses: string[];
  dispositions: string[];
  problems: string[];
  onChange: (next: PipelineStep) => void;
  onRename: (to: string) => void;
  onRemove: () => void;
}

const list = (v: unknown): string[] => (Array.isArray(v) ? v.map(String) : []);

export function StepEditor({ step, pipeline, definition, statuses, dispositions, problems, onChange, onRename, onRemove }: Props) {
  const c = step.config ?? {};
  const set = (patch: Record<string, unknown>) => onChange({ ...step, config: { ...c, ...patch } });
  const info = stepTypeInfo(step.type);
  const Icon = stepIcon(step.type);
  const [id, setId] = useState(step.id);
  useEffect(() => setId(step.id), [step.id]);
  const others = pipeline.steps.filter((s) => s.id !== step.id);
  const targetSelect = (fid: string, label: string, value: unknown, onSelect: (v: string) => void, help?: string) => (
    <FieldRow id={fid} label={label} help={help}>
      <NativeSelect value={String(value ?? '')} onChange={(e) => onSelect(e.target.value)}>
        <option value="">The following step</option>
        {others.map((s) => (
          <option key={s.id} value={s.id}>
            {s.name || stepTypeInfo(s.type).label} ({s.id})
          </option>
        ))}
        {typeof value === 'string' && value && !others.some((s) => s.id === value) && <option value={value}>{value} (missing)</option>}
      </NativeSelect>
    </FieldRow>
  );
  const f = (s: string) => `step-${step.id}-${s}`;
  const emailFields = definition.fields.filter((x) => x.type === 'email');
  // Spec 066: what this step may refer to (the form, the response, and what earlier steps produced)
  const variables = useMemo(() => variablesAt(pipeline, definition, step.id), [pipeline, definition, step.id]);
  const produced = variables.filter((v) => v.group === 'Earlier steps' || (v.group === 'Reviews' && v.tag.endsWith('.by}')));
  /** One-tap variables for an address list: email fields, and addresses earlier steps produced */
  const addressChips = (key: 'to' | 'cc' | 'reviewers') => {
    const chips = [...emailFields.map((x) => ({ tag: `{${x.key}}`, label: x.label || x.key })), ...produced];
    if (!chips.length) return null;
    return (
      <div className="-mt-3 flex flex-wrap gap-1" aria-label={`Variables for ${key}`}>
        {chips.map((x) => (
          <button key={x.tag} type="button" title={x.label} className="rounded-full border px-2 py-1 text-xs hover:bg-accent" onClick={() => !list(c[key]).includes(x.tag) && set({ [key]: [...list(c[key]), x.tag] })}>
            + {x.tag}
          </button>
        ))}
      </div>
    );
  };

  return (
    <div className="space-y-5 p-4">
      <div className="flex items-start gap-3">
        <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-md bg-accent text-accent-foreground">
          <Icon className="h-4 w-4" />
        </span>
        <div className="min-w-0 flex-1">
          <h2 className="text-sm font-semibold">{info.label}</h2>
          <p className="text-xs text-muted-foreground">{info.description}</p>
        </div>
        <Button type="button" variant="ghost" size="icon" className="h-10 w-10" aria-label="Delete step" onClick={onRemove}>
          <Trash2 className="h-4 w-4" />
        </Button>
      </div>

      {problems.length > 0 && (
        <div role="alert" className="rounded-md border border-destructive/40 bg-destructive/5 p-2 text-xs text-destructive">
          {problems.map((p) => (
            <p key={p}>{p}</p>
          ))}
        </div>
      )}

      <div className="grid grid-cols-2 gap-2">
        <FieldRow id={f('name')} label="Name">
          <Input value={step.name ?? ''} onChange={(e) => onChange({ ...step, name: e.target.value || undefined })} maxLength={80} />
        </FieldRow>
        <FieldRow id={f('id')} label="Step id">
          <Input className="font-mono" value={id} onChange={(e) => setId(e.target.value)} onBlur={() => id !== step.id && onRename(id)} onKeyDown={(e) => e.key === 'Enter' && id !== step.id && onRename(id)} />
        </FieldRow>
      </div>

      {step.type === 'notify' && (
        <>
          <FieldRow id={f('to')} label="To" help="Addresses or variables. What does not resolve to an address is dropped and noted on the timeline. Leave empty to use the environment's notification address.">
            <ListInput id={f('to')} label="Recipients" value={list(c.to)} onChange={(to) => set({ to })} placeholder="team@example.com, {email}" />
          </FieldRow>
          {addressChips('to')}
          <FieldRow id={f('cc')} label="Cc">
            <ListInput id={f('cc')} label="Cc recipients" value={list(c.cc)} onChange={(cc) => set({ cc })} />
          </FieldRow>
          <TemplateInput id={f('subject')} label="Subject" value={String(c.subject ?? '')} onChange={(subject) => set({ subject })} definition={definition} tags={variables} />
          <TemplateInput id={f('body')} label="Body" value={String(c.body ?? '')} onChange={(body) => set({ body })} definition={definition} tags={variables} multiline help="Plain text. Answers are escaped." />
        </>
      )}

      {step.type === 'autoreply' && (
        <>
          <FieldRow id={f('email_field')} label="Reply to the address in" help={emailFields.length ? undefined : 'Add an Email field to the form first.'}>
            <NativeSelect value={String(c.email_field ?? '')} onChange={(e) => set({ email_field: e.target.value })}>
              <option value="">Choose a field</option>
              {emailFields.map((x) => (
                <option key={x.key} value={x.key}>
                  {x.label || x.key}
                </option>
              ))}
            </NativeSelect>
          </FieldRow>
          <TemplateInput id={f('subject')} label="Subject" value={String(c.subject ?? '')} onChange={(subject) => set({ subject })} definition={definition} />
          <TemplateInput id={f('body')} label="Body" value={String(c.body ?? '')} onChange={(body) => set({ body })} definition={definition} multiline />
        </>
      )}

      {step.type === 'hook' && (
        <>
          <HookChooser
            id={f('hook')}
            gate={typeof c.gate === 'string' ? c.gate : ''}
            module={typeof c.module === 'string' ? c.module : ''}
            onChange={(ref) => {
              const { gate: _gate, module: _module, ...rest } = c;
              onChange({ ...step, config: { ...rest, ...ref } });
            }}
          />
          <p className="text-xs text-muted-foreground">
            The step never fails on a refusal: it gives <code>allow</code> and <code>message</code> to the steps after it. Add a Branch step to route on <code>$steps.{step.id}.output.allow</code>.
          </p>
          <JsonBodyEditor id={f('body')} value={c.body} onChange={(body) => { const { body: _b, ...rest } = c; onChange({ ...step, config: body === undefined ? rest : { ...rest, body } }); }} definition={definition} tags={variables} />
          <CaptureEditor idPrefix={f('capture')} value={c.capture} onChange={(capture) => { const { capture: _c, ...rest } = c; onChange({ ...step, config: capture === undefined ? rest : { ...rest, capture } }); }} />
          <p className="text-xs text-muted-foreground">Captured values are read from the <code>patch</code> object of the hook&apos;s answer. Nothing in the response is changed by it.</p>
        </>
      )}

      {step.type === 'webhook' && (
        <>
          <TemplateInput
            id={f('url')}
            label="URL"
            value={String(c.url ?? '')}
            onChange={(url) => set({ url })}
            definition={definition}
            tags={variables}
            placeholder="https://hooks.example.com/forms/{topic}"
            help="Variables can be used after the host only: where a request goes is fixed, whatever a response contains."
          />
          <FieldRow id={f('secret')} label="Signing secret" help="Requests carry X-Loomwork-Signature (HMAC-SHA256 of the body). Retried 3 times.">
            <div className="flex gap-2">
              <Input type="password" aria-label="Signing secret" autoComplete="off" value={String(c.secret ?? '')} onChange={(e) => set({ secret: e.target.value })} className="font-mono" />
              <Button
                type="button"
                variant="outline"
                className="h-10 shrink-0"
                onClick={() => {
                  const bytes = new Uint8Array(24);
                  crypto.getRandomValues(bytes);
                  set({ secret: Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('') });
                }}
              >
                <KeyRound className="mr-1 h-4 w-4" /> Generate
              </Button>
            </div>
          </FieldRow>
          <fieldset>
            <legend className="mb-1 text-sm font-medium">Include</legend>
            {['answers', 'meta'].map((k) => (
              <label key={k} className="flex min-h-[36px] items-center gap-2 text-sm">
                <input
                  type="checkbox"
                  className="h-4 w-4 accent-primary"
                  checked={list(c.include ?? ['answers', 'meta']).includes(k)}
                  onChange={(e) => {
                    const cur = list(c.include ?? ['answers', 'meta']);
                    set({ include: e.target.checked ? [...cur, k] : cur.filter((x) => x !== k) });
                  }}
                />
                {k === 'answers' ? 'Answers' : 'Metadata (referrer, UTM, page URL)'}
              </label>
            ))}
          </fieldset>
          <HeadersEditor key={`${step.id}-headers`} idPrefix={f('headers')} value={c.headers} onChange={(headers) => set({ headers })} definition={definition} tags={variables} />
          <JsonBodyEditor key={`${step.id}-body`} id={f('body')} value={c.body} onChange={(body) => set({ body })} definition={definition} tags={variables} />
          <CaptureEditor key={`${step.id}-capture`} idPrefix={f('capture')} value={c.capture} onChange={(capture) => set({ capture })} />
        </>
      )}

      {step.type === 'assign' && (
        <>
          <fieldset className="space-y-2">
            <legend className="mb-1 text-sm font-medium">Assign to</legend>
            <div className="grid grid-cols-2 gap-1" role="radiogroup" aria-label="Assignment mode">
              {[
                ['one', 'One person'],
                ['rr', 'Round robin'],
              ].map(([k, l]) => {
                const rr = list(c.round_robin).length > 0 || c.mode === 'rr';
                const checked = k === 'rr' ? rr : !rr;
                return (
                  <button
                    key={k}
                    type="button"
                    role="radio"
                    aria-checked={checked}
                    className={`h-10 rounded-md border text-sm ${checked ? 'border-primary bg-accent' : 'hover:bg-accent'}`}
                    onClick={() => (k === 'rr' ? set({ mode: 'rr', to: '' }) : set({ mode: 'one', round_robin: [] }))}
                  >
                    {l}
                  </button>
                );
              })}
            </div>
          </fieldset>
          {list(c.round_robin).length > 0 || c.mode === 'rr' ? (
            <FieldRow id={f('rr')} label="Rotate between" help="Each new entry goes to the next person.">
              <ListInput id={f('rr')} label="People to rotate between" type="email" value={list(c.round_robin)} onChange={(round_robin) => set({ round_robin })} />
            </FieldRow>
          ) : (
            <TemplateInput id={f('to')} label="Email" value={String(c.to ?? '')} onChange={(to) => set({ to })} definition={definition} tags={variables} placeholder="lead@example.com" help="An address, or a variable that resolves to one." />
          )}
        </>
      )}

      {step.type === 'update' && (
        <>
          <div className="grid grid-cols-2 gap-2">
            <FieldRow id={f('status')} label="Status">
              <NativeSelect value={String(c.status ?? '')} onChange={(e) => set({ status: e.target.value || undefined })}>
                <option value="">No change</option>
                {(statuses.length ? statuses : DEFAULT_STATUSES).map((s) => (
                  <option key={s} value={s}>
                    {humanize(s)}
                  </option>
                ))}
              </NativeSelect>
            </FieldRow>
            <FieldRow id={f('disposition')} label="Disposition">
              <NativeSelect value={String(c.disposition ?? '')} onChange={(e) => set({ disposition: e.target.value || undefined })}>
                <option value="">No change</option>
                {(dispositions.length ? dispositions : DEFAULT_DISPOSITIONS).map((s) => (
                  <option key={s} value={s}>
                    {humanize(s)}
                  </option>
                ))}
              </NativeSelect>
            </FieldRow>
          </div>
          <FieldRow id={f('tags_add')} label="Add tags">
            <ListInput id={f('tags_add')} label="Tags to add" value={list(c.tags_add)} onChange={(tags_add) => set({ tags_add })} />
          </FieldRow>
          <FieldRow id={f('tags_remove')} label="Remove tags">
            <ListInput id={f('tags_remove')} label="Tags to remove" value={list(c.tags_remove)} onChange={(tags_remove) => set({ tags_remove })} />
          </FieldRow>
          <FieldRow id={f('due')} label="Due in (hours)">
            <Input type="number" inputMode="numeric" min={0} value={c.due_in_hours === undefined ? '' : String(c.due_in_hours)} onChange={(e) => set({ due_in_hours: e.target.value === '' ? undefined : Number(e.target.value) })} />
          </FieldRow>
        </>
      )}

      {step.type === 'branch' && (
        <section className="space-y-3" aria-label="Paths">
          {((c.paths as BranchPath[]) ?? []).map((p, i, all) => (
            <div key={i} className="space-y-2 rounded-md border p-3">
              <div className="flex items-center gap-2">
                <Input aria-label={`Path ${i + 1} name`} value={p.name} onChange={(e) => set({ paths: all.map((x, j) => (j === i ? { ...x, name: e.target.value } : x)) })} className="h-9" />
                <Button type="button" variant="ghost" size="icon" className="h-9 w-9 shrink-0" aria-label={`Remove path ${i + 1}`} onClick={() => set({ paths: all.filter((_, j) => j !== i) })}>
                  <Trash2 className="h-4 w-4" />
                </Button>
              </div>
              <ConditionBuilder
                value={p.when}
                onChange={(when) => set({ paths: all.map((x, j) => (j === i ? { ...x, when: when ?? { all: [] } } : x)) })}
                definition={definition}
                allowMeta
                idPrefix={`${f('path')}-${i}`}
                lead="When"
              />
              {targetSelect(`${f('path')}-${i}-goto`, 'Go to', p.goto, (goto) => set({ paths: all.map((x, j) => (j === i ? { ...x, goto } : x)) }))}
            </div>
          ))}
          <Button
            type="button"
            variant="outline"
            className="h-10 w-full"
            onClick={() => {
              const first = definition.fields.find((x) => !['statement', 'heading', 'section'].includes(x.type));
              const paths = (c.paths as BranchPath[]) ?? [];
              set({ paths: [...paths, { name: `Path ${paths.length + 1}`, when: { all: [{ field: first?.key ?? '$score', op: 'not_empty' }] }, goto: '' }] });
            }}
          >
            <Plus className="mr-1 h-4 w-4" /> Add path
          </Button>
          {targetSelect(f('otherwise'), 'Otherwise go to', c.otherwise, (otherwise) => set({ otherwise }))}
        </section>
      )}

      {step.type === 'review' && (
        <>
          <FieldRow id={f('reviewers')} label="Reviewers" help="Each gets their own email with a link per outcome. Only they can decide, and only as members with the Editor role or above.">
            <ListInput id={f('reviewers')} label="Reviewer emails" value={list(c.reviewers)} onChange={(reviewers) => set({ reviewers })} placeholder="legal@example.com" />
          </FieldRow>
          {addressChips('reviewers')}
          <ReviewerWarning reviewers={c.reviewers} />
          <TemplateInput id={f('instructions')} label="Instructions" value={String(c.instructions ?? '')} onChange={(instructions) => set({ instructions })} definition={definition} tags={variables} multiline />
          <div className="grid grid-cols-2 gap-2">
            <FieldRow id={f('due')} label="Due in (hours)">
              <Input type="number" inputMode="numeric" min={1} value={String(c.due_in_hours ?? '')} onChange={(e) => set({ due_in_hours: e.target.value === '' ? undefined : Number(e.target.value) })} />
            </FieldRow>
            <FieldRow id={f('reminder')} label="Remind every (hours)">
              <Input type="number" inputMode="numeric" min={1} value={String(c.reminder_hours ?? '')} onChange={(e) => set({ reminder_hours: e.target.value === '' ? undefined : Number(e.target.value) })} />
            </FieldRow>
          </div>
          {targetSelect(f('approve'), 'When approved, go to', c.on_approve, (on_approve) => set({ on_approve }))}
          {targetSelect(f('reject'), 'When rejected, go to', c.on_reject, (on_reject) => set({ on_reject }))}
          <ReviewExtras idPrefix={f('review')} step={step} others={others} onChange={(config) => onChange({ ...step, config })} />
        </>
      )}

      {step.type === 'delay' && (
        <FieldRow id={f('hours')} label="Wait (hours)">
          <Input type="number" inputMode="numeric" min={1} value={String(c.hours ?? '')} onChange={(e) => set({ hours: e.target.value === '' ? undefined : Number(e.target.value) })} />
        </FieldRow>
      )}

      {step.type !== 'end' && step.type !== 'branch' && step.type !== 'review' && targetSelect(f('next'), 'Then go to', step.next, (next) => onChange({ ...step, next: next || undefined }))}

      {step.type !== 'end' && (
        <section className="space-y-2">
          <h3 className="text-sm font-semibold">Run only when</h3>
          <ConditionBuilder
            value={step.when}
            onChange={(when) => {
              const { when: _w, ...rest } = step;
              void _w;
              onChange(when ? { ...rest, when } : rest);
            }}
            definition={definition}
            allowMeta
            idPrefix={f('when')}
            addLabel="Always runs · add a condition"
            lead="Run when"
          />
        </section>
      )}

      {step.type !== 'end' && step.type !== 'branch' && (
        <label className="flex min-h-[44px] items-center justify-between gap-3 rounded-md border px-3">
          <span className="text-sm">
            Required
            <span className="block text-xs text-muted-foreground">Stop the pipeline if this step keeps failing.</span>
          </span>
          <Switch checked={step.required === true} onCheckedChange={(on) => onChange({ ...step, required: on || undefined })} aria-label="Required step" />
        </label>
      )}
    </div>
  );
}
