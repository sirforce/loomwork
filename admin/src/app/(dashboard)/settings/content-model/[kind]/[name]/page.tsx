'use client';

import { useState } from 'react';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import { Problem } from '@/components/content-model/controls';
import { ModelEditor, type Tab } from '@/components/content-model/model-editor';
import { useEditingPresence } from '@/hooks/use-editing-presence';
import { useModel } from '@/hooks/use-model';
import { kindOf, ownChangePending } from '@/lib/content-model/client';
import type { PresenceItem } from '@/lib/editing-presence';

/** One page type, collection or component (spec 079, 4.3) */
export default function ModelThingPage() {
  const params = useParams<{ kind: string; name: string }>();
  const kind = kindOf(params?.kind ?? '');
  const name = decodeURIComponent(params?.name ?? '');
  const { model, error, loads, reload, canEdit, known, visitor, environment } = useModel();
  const thing = kind && model?.[kind.kind].find((t) => t.key === name);
  // The editor is made anew after every save: where the person was, and what was just done, are kept here
  const where = `${params?.kind}/${params?.name}`;
  const [kept, setKept] = useState<{ where: string; tab: Tab; said: string | null }>({ where, tab: 'fields', said: null });
  // Of another type than the one shown now: forgotten
  const { tab, said } = kept.where === where ? kept : { tab: 'fields' as Tab, said: null };
  const setTab = (next: Tab) => setKept({ where, tab: next, said });
  const setSaid = (next: string | null) => setKept((had) => ({ where, tab: had.where === where ? had.tab : 'fields', said: next }));
  // Who else has it open (spec 079 §6). Kept here, not in the editor: that one is made anew after every save, and
  // the person did not leave and come back
  const item: PresenceItem | null = thing ? { type: 'model', kind: thing.kind, id: thing.id } : null;
  const version = thing ? thing.version : undefined;
  const presence = useEditingPresence(item, { enabled: known && !visitor, myVersion: version, mayEdit: canEdit });
  // News of a save is news while it is newer than what is shown, and not this tab's own save on its way back
  const savedByOther = presence.savedByOther && presence.savedByOther.version > (version ?? 0) && !ownChangePending() ? presence.savedByOther : null;
  const back = <Link href={`/settings/content-model${kind ? `?show=${kind.kind}` : ''}`} className="inline-flex min-h-[44px] items-center text-sm underline">All {kind?.many.toLowerCase() ?? 'content types'}</Link>;
  if (error && !model) return <div className="space-y-4">{back}<Problem error={error} onRetry={() => void reload()} /></div>;
  if (kind && (!model || !known)) return <p className="text-muted-foreground">Loading…</p>;
  if (!thing || !model) return <div className="space-y-2">{back}<p>There is no {kind?.one ?? 'such type'} “{name}” in {environment?.name ?? 'this environment'}.</p></div>;
  return (
    <div className="space-y-2">
      {back}
      {error !== null && <Problem error={error} onRetry={() => void reload()} />}
      <ModelEditor key={`${thing.id}:${loads}`} thing={thing} model={model} canEdit={canEdit} presence={{ ...presence, savedByOther }} environment={environment} reload={reload} tab={tab} onTab={setTab} said={said} say={setSaid} />
    </div>
  );
}
