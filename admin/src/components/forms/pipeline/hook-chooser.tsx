'use client';

/**
 * Chooses what a pipeline's `hook` step asks (spec 067): one of the environment's HTTP gates, or a code hook
 * that takes `forms:step:before_run`. The list is the Admin-only hooks overview; someone who cannot read it
 * sees what is chosen and is told who can change it.
 */
import { useEffect, useState } from 'react';
import { proxyFetch } from '@/lib/proxy-fetch';
import type { HooksOverview } from '@/lib/hooks-settings';
import { FieldRow, NativeSelect } from '../ui';

interface Props {
  id: string;
  gate: string;
  module: string;
  onChange: (ref: { gate: string } | { module: string }) => void;
}

type Choice = { value: string; label: string };

export function HookChooser({ id, gate, module, onChange }: Props) {
  const [choices, setChoices] = useState<Choice[] | null>(null);
  const [forbidden, setForbidden] = useState(false);

  useEffect(() => {
    let alive = true;
    void (async () => {
      try {
        const response = await proxyFetch('/api/cms/admin/hooks/', { credentials: 'include' });
        if (!alive) return;
        if (!response.ok) {
          setForbidden(true);
          return;
        }
        const { data } = (await response.json()) as { data: HooksOverview };
        setChoices([
          ...data.gates.map((g) => ({ value: `gate:${g.id}`, label: `${g.name} (HTTP gate${g.is_active ? '' : ', switched off'})` })),
          ...data.code_hooks.filter((h) => h.kind === 'gate' && h.events.includes('forms:step:before_run')).map((h) => ({ value: `module:${h.name}`, label: `${h.name} (code hook)` })),
        ]);
      } catch {
        if (alive) setForbidden(true);
      }
    })();
    return () => {
      alive = false;
    };
  }, []);

  const current = module ? `module:${module}` : gate ? `gate:${gate}` : '';
  if (forbidden) {
    return (
      <FieldRow id={id} label="Hook to ask" help="Admins and Owners choose the hook (Settings → Hooks).">
        <p id={id} className="rounded-md border bg-muted/40 px-3 py-2 text-sm">{module ? `Code hook ${module}` : gate ? 'An HTTP gate is chosen' : 'None chosen yet'}</p>
      </FieldRow>
    );
  }
  return (
    <FieldRow id={id} label="Hook to ask" help="HTTP gates are set up under Settings → Hooks. A gate needs no event for this: the step names it.">
      <NativeSelect
        id={id}
        value={current}
        onChange={(e) => {
          const [kind, ...rest] = e.target.value.split(':');
          const value = rest.join(':');
          onChange(kind === 'module' ? { module: value } : { gate: value });
        }}
      >
        <option value="">{choices === null ? 'Loading…' : 'Choose a hook'}</option>
        {(choices ?? []).map((c) => (
          <option key={c.value} value={c.value}>{c.label}</option>
        ))}
        {current && choices !== null && !choices.some((c) => c.value === current) && <option value={current}>{module || gate} (missing)</option>}
      </NativeSelect>
    </FieldRow>
  );
}
