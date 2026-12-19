'use client';

/**
 * The spec 068 settings of a review step: how decisions add up, the step's own outcomes, sending a response back
 * to its respondent, and a warning about reviewers who could not decide here.
 */
import { useEffect, useRef, useState } from 'react';
import { AlertTriangle, Plus, Trash2 } from 'lucide-react';
import { DEFAULT_LINK_DAYS, DEFAULT_MAX_ROUNDS, MAX_CUSTOM_OUTCOMES } from '@loomwork-cms/forms';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Switch } from '@/components/ui/switch';
import { getDisplayedEnvironment } from '@/lib/proxy-fetch';
import { stepTypeInfo } from '@/lib/forms/pipeline';
import type { PipelineStep } from '@/lib/forms/types';
import { FieldRow, NativeSelect } from '../ui';

interface Props {
  idPrefix: string;
  step: PipelineStep;
  others: PipelineStep[];
  onChange: (config: Record<string, unknown>) => void;
}

type RawOutcome = { id?: string; label?: string; goto?: string; comment?: string; style?: string };
const isObj = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v);
const EMAIL = /^[^\s@{}]+@[^\s@{}]+\.[^\s@{}]+$/;

/** A name turned into an id: a letter, then letters, digits or _ */
export function outcomeId(label: string, taken: string[]): string {
  const base = label.toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '').replace(/^[^a-z]+/, '').slice(0, 30) || 'outcome';
  let id = base;
  for (let n = 2; taken.includes(id) || ['approve', 'reject', 'request_changes'].includes(id); n++) id = `${base}_${n}`;
  return id;
}

/**
 * A warning about reviewers who could not decide in this environment: fixed addresses that do not belong to a
 * member with the Editor role or above. Only the Admin UI knows who is a member. It is a warning, not a refusal:
 * the person may be invited later.
 */
export function ReviewerWarning({ reviewers }: { reviewers: unknown }) {
  const fixed = (Array.isArray(reviewers) ? (reviewers as unknown[]) : []).filter((r): r is string => typeof r === 'string' && EMAIL.test(r.trim())).map((r) => r.trim().toLowerCase());
  const asked = [...new Set(fixed)].sort().join(',');
  const [cannot, setCannot] = useState<string[]>([]);
  useEffect(() => {
    const environment = getDisplayedEnvironment();
    let alive = true;
    // A short wait, so that typing an address does not ask about each letter
    const timer = setTimeout(() => {
      if (!asked || !environment) return void (alive && setCannot([]));
      fetch('/api/reviewers', { method: 'POST', headers: { 'Content-Type': 'application/json' }, credentials: 'include', body: JSON.stringify({ environment_id: environment, emails: asked.split(',') }) })
        .then(async (res) => (res.ok ? ((await res.json()) as { cannot?: string[] }) : { cannot: [] }))
        .then((answer) => alive && setCannot(answer.cannot ?? []))
        .catch(() => alive && setCannot([]));
    }, 600);
    return () => {
      alive = false;
      clearTimeout(timer);
    };
  }, [asked]);
  if (cannot.length === 0) return null;
  return (
    <p role="status" className="flex items-start gap-2 rounded-md border border-amber-500/50 bg-amber-500/10 p-2 text-sm">
      <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden />
      <span>
        {cannot.join(', ')} {cannot.length === 1 ? 'is not a member' : 'are not members'} with the Editor role or above in this environment, and could not decide. Invite them under Settings → Team, or the review may be held.
      </span>
    </p>
  );
}

export function ReviewExtras({ idPrefix, step, others, onChange }: Props) {
  const c = step.config ?? {};
  const set = (patch: Record<string, unknown>) => onChange({ ...c, ...patch });
  const unset = (key: string) => {
    const { [key]: _gone, ...rest } = c;
    onChange(rest);
  };
  const mode = c.mode === 'all' ? 'all' : isObj(c.mode) ? 'quorum' : 'any';
  const quorum = isObj(c.mode) && typeof c.mode.quorum === 'number' ? c.mode.quorum : 2;
  const outcomes: RawOutcome[] = Array.isArray(c.outcomes) ? (c.outcomes as RawOutcome[]).filter(isObj) : [];
  const changes = isObj(c.request_changes) ? c.request_changes : null;
  const setOutcome = (n: number, patch: RawOutcome) => set({ outcomes: outcomes.map((o, i) => (i === n ? { ...o, ...patch } : o)) });
  const targets = (value: string | undefined, onSelect: (v: string) => void, id: string, label: string) => (
    <NativeSelect id={id} aria-label={label} value={value ?? ''} onChange={(e) => onSelect(e.target.value)}>
      <option value="">The following step</option>
      {others.map((s) => (
        <option key={s.id} value={s.id}>{s.name || stepTypeInfo(s.type).label} ({s.id})</option>
      ))}
    </NativeSelect>
  );

  // An outcome's id follows its label only while it is new (added since the designer was opened). A saved id is
  // what branches, variables and emailed links of waiting reviews refer to: renaming the label leaves it alone.
  const fresh = useRef(new Set<string>());
  const added = (id: string) => {
    fresh.current.add(id);
    return id;
  };
  const renamed = (o: RawOutcome, label: string, taken: string[]): { id?: string } => {
    if (o.id && !fresh.current.has(o.id)) return {};
    if (o.id) fresh.current.delete(o.id);
    return { id: added(outcomeId(label, taken)) };
  };

  return (
    <>
      <FieldRow id={`${idPrefix}-mode`} label="Who has to decide" help="Each reviewer's decision is recorded. A rejection ends the review when the approvals needed can no longer be reached.">
        <div className="flex gap-2">
          <NativeSelect id={`${idPrefix}-mode`} value={mode} onChange={(e) => (e.target.value === 'any' ? unset('mode') : set({ mode: e.target.value === 'all' ? 'all' : { quorum } }))}>
            <option value="any">Any one reviewer</option>
            <option value="all">Every reviewer</option>
            <option value="quorum">A number of reviewers</option>
          </NativeSelect>
          {mode === 'quorum' && <Input type="number" inputMode="numeric" min={1} max={50} aria-label="Approvals needed" className="w-24" value={String(quorum)} onChange={(e) => set({ mode: { quorum: Math.max(1, Math.min(50, Number(e.target.value) || 1)) } })} />}
        </div>
      </FieldRow>

      <fieldset className="space-y-2">
        <legend className="text-sm font-medium">More outcomes</legend>
        <p className="text-xs text-muted-foreground">Approve and Reject are always there. An outcome of your own ends the review at once and goes where you say.</p>
        {outcomes.map((o, n) => (
          <div key={n} className="space-y-2 rounded-md border p-2">
            <div className="flex gap-2">
              <Input aria-label={`Outcome ${n + 1} label`} placeholder="Escalate to the board" maxLength={60} value={o.label ?? ''} onChange={(e) => setOutcome(n, { label: e.target.value, ...renamed(o, e.target.value, outcomes.filter((_x, i) => i !== n).map((x) => x.id ?? '')) })} />
              <Button type="button" variant="ghost" className="h-10 w-10 shrink-0 p-0" aria-label={`Remove outcome ${n + 1}`} onClick={() => (outcomes.length === 1 ? unset('outcomes') : set({ outcomes: outcomes.filter((_x, i) => i !== n) }))}>
                <Trash2 className="h-4 w-4" />
              </Button>
            </div>
            <div className="grid grid-cols-2 gap-2">
              {targets(o.goto, (goto) => setOutcome(n, { goto: goto || undefined } as RawOutcome), `${idPrefix}-outcome-${n}-goto`, `Outcome ${n + 1}: go to`)}
              <NativeSelect aria-label={`Outcome ${n + 1}: comment`} value={o.comment ?? 'optional'} onChange={(e) => setOutcome(n, { comment: e.target.value })}>
                <option value="optional">Comment optional</option>
                <option value="required">Comment required</option>
                <option value="none">No comment</option>
              </NativeSelect>
            </div>
            <p className="font-mono text-xs text-muted-foreground">{`{review.${step.id}.decision}`} is “{o.id || '…'}”</p>
          </div>
        ))}
        {outcomes.length < MAX_CUSTOM_OUTCOMES && (
          <Button type="button" variant="outline" className="h-10" onClick={() => set({ outcomes: [...outcomes, { id: added(outcomeId('outcome', outcomes.map((x) => x.id ?? ''))), label: '', comment: 'optional', style: 'neutral' }] })}>
            <Plus className="mr-1 h-4 w-4" /> Add an outcome
          </Button>
        )}
      </fieldset>

      <fieldset className="space-y-2">
        <label className="flex min-h-11 items-center gap-3 text-sm">
          <Switch checked={!!changes} onCheckedChange={(on) => (on ? set({ request_changes: { max_rounds: DEFAULT_MAX_ROUNDS } }) : unset('request_changes'))} aria-label="Reviewers can request changes" />
          <span>
            Reviewers can request changes
            <span className="block text-xs text-muted-foreground">The respondent is emailed the reviewer&apos;s comment and a link that reopens the form with their answers. The review continues when they send it again.</span>
          </span>
        </label>
        {changes && (
          <div className="grid grid-cols-2 gap-2">
            <FieldRow id={`${idPrefix}-rounds`} label="At most (times)">
              <Input id={`${idPrefix}-rounds`} type="number" inputMode="numeric" min={1} max={10} value={String(changes.max_rounds ?? DEFAULT_MAX_ROUNDS)} onChange={(e) => set({ request_changes: { ...changes, max_rounds: Math.max(1, Math.min(10, Number(e.target.value) || 1)) } })} />
            </FieldRow>
            <FieldRow id={`${idPrefix}-after`} label="After that, go to">
              {targets(typeof changes.after_limit === 'string' ? changes.after_limit : undefined, (after) => { const { after_limit: _a, ...rest } = changes; set({ request_changes: after ? { ...rest, after_limit: after } : rest }); }, `${idPrefix}-after`, 'After the limit, go to')}
            </FieldRow>
          </div>
        )}
      </fieldset>

      <FieldRow id={`${idPrefix}-days`} label="Email links work for (days)" help="Each reviewer is emailed their own link per outcome. Opening one asks for a confirmation; it decides nothing by itself.">
        <Input id={`${idPrefix}-days`} type="number" inputMode="numeric" min={1} max={30} value={String(c.link_expires_days ?? DEFAULT_LINK_DAYS)} onChange={(e) => set({ link_expires_days: Math.max(1, Math.min(30, Number(e.target.value) || DEFAULT_LINK_DAYS)) })} />
      </FieldRow>
    </>
  );
}
