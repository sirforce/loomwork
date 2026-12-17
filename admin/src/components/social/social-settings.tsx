'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import { Loader2, Lock, Plus, Save, Share2, Undo2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { useOptionalTenant } from '@/lib/tenant-context';
import { SocialSaveError, socialApi, type StoredSite } from '@/lib/social/api';
import {
  MAX_SOCIAL,
  cleanProfile,
  cleanSharing,
  moveItem,
  resolveSharing,
  validateSocial,
  viaProblem,
  type SharingDraft,
  type SocialProfile,
} from '@/lib/social/model';
import { useUnsavedGuard } from '@/lib/theme/use-unsaved-guard';
import { ProfileList } from './profile-list';
import { SharingOptions } from './sharing-options';
import { SocialPreview } from './social-preview';

export const SOCIAL_LEAVE_MESSAGE = 'You have unsaved social link changes. Leave without saving them?';

interface Item {
  key: string;
  profile: SocialProfile;
}

let keySeq = 0;
const nextKey = () => `p${++keySeq}`;

const toItems = (social: unknown): Item[] =>
  (Array.isArray(social) ? (social as SocialProfile[]) : []).map((profile) => ({ key: nextKey(), profile }));

const fingerprint = (social: readonly SocialProfile[], sharing: SharingDraft) =>
  JSON.stringify({ social: social.map(cleanProfile), sharing: cleanSharing(sharing) });

interface SocialSettingsProps {
  /** False shows everything read-only (viewers and the demo visitor) */
  canEdit: boolean;
  readOnlyReason?: string | null;
}

/** Settings → Social (spec 062): profiles for the footer and pages (`site.social`) and share buttons (`site.sharing`). */
export function SocialSettings({ canEdit, readOnlyReason }: SocialSettingsProps) {
  const tenant = useOptionalTenant();
  const environmentId = tenant?.currentEnvironment?.id;
  const envName = tenant?.currentEnvironment?.name ?? 'this environment';

  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [site, setSite] = useState<StoredSite>({});
  const [items, setItems] = useState<Item[]>([]);
  const [sharing, setSharing] = useState<SharingDraft>(() => resolveSharing(null));
  const [saved, setSaved] = useState('');
  const [submitted, setSubmitted] = useState(false);
  const [generalErrors, setGeneralErrors] = useState<string[]>([]);
  const [serverProfileErrors, setServerProfileErrors] = useState<Record<number, string>>({});
  const [serverViaError, setServerViaError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);

  const reset = useCallback((stored: StoredSite) => {
    const next = toItems(stored.social);
    const nextSharing = resolveSharing(stored.sharing);
    setSite(stored);
    setItems(next);
    setSharing(nextSharing);
    setSaved(fingerprint(next.map((i) => i.profile), nextSharing));
    setSubmitted(false);
    setServerProfileErrors({});
    setServerViaError(null);
  }, []);

  const load = useCallback(async () => {
    setLoading(true);
    setLoadError(null);
    try {
      reset(await socialApi.getSite());
    } catch (e) {
      setLoadError(e instanceof Error ? e.message : 'Could not load the site settings');
    } finally {
      setLoading(false);
    }
  }, [reset]);

  useEffect(() => {
    void load();
  }, [load, environmentId]);

  const social = useMemo(() => items.map((i) => i.profile), [items]);
  const dirty = !loading && fingerprint(social, sharing) !== saved;
  useUnsavedGuard(canEdit && dirty, SOCIAL_LEAVE_MESSAGE);

  const errors = useMemo(() => validateSocial(social), [social]);
  const viaError = viaProblem(sharing.via) ?? serverViaError;
  // Problems show once there is something to check (or after a save attempt); an empty new row waits for the save
  const rowError = (index: number): string | null =>
    serverProfileErrors[index] ?? (errors[index] && (submitted || social[index].url.trim()) ? errors[index] : null);

  const touch = () => {
    setNotice(null);
    setGeneralErrors([]);
    setServerProfileErrors({});
    setServerViaError(null);
  };

  const change = (index: number, patch: Partial<SocialProfile>) => {
    touch();
    setItems((list) => list.map((item, i) => (i === index ? { ...item, profile: { ...item.profile, ...patch } } : item)));
  };

  const add = () => {
    if (items.length >= MAX_SOCIAL) return;
    touch();
    setItems((list) => [...list, { key: nextKey(), profile: { network: 'instagram', url: '' } }]);
  };

  const remove = (index: number) => {
    touch();
    setItems((list) => list.filter((_, i) => i !== index));
  };

  const move = (from: number, to: number) => {
    touch();
    setItems((list) => moveItem(list, from, to));
  };

  const changeSharing = (next: SharingDraft) => {
    touch();
    setSharing(next);
  };

  const discard = () => {
    touch();
    const stored = site;
    reset(stored);
  };

  async function save() {
    setSubmitted(true);
    setNotice(null);
    const problems = Object.keys(errors).filter((k) => k !== 'count').length;
    const blocking: string[] = [];
    if (problems) blocking.push(problems === 1 ? 'One profile needs fixing before you can save.' : `${problems} profiles need fixing before you can save.`);
    if (errors.count) blocking.push(errors.count);
    if (viaProblem(sharing.via)) blocking.push('The share via handle needs fixing before you can save.');
    if (blocking.length) {
      setGeneralErrors(blocking);
      return;
    }
    setGeneralErrors([]);
    setSaving(true);
    try {
      const stored = await socialApi.save(social, sharing);
      reset(stored);
      setNotice(`Social settings saved for ${envName}. Sites show the change on their next render.`);
    } catch (e) {
      if (e instanceof SocialSaveError) {
        setServerProfileErrors(e.details.profiles);
        setServerViaError(e.details.via);
        setGeneralErrors(e.details.messages.length ? e.details.messages : [e.message]);
      } else setGeneralErrors([e instanceof Error ? e.message : 'Failed to save']);
    } finally {
      setSaving(false);
    }
  }

  if (loading) return <p className="text-muted-foreground">Loading…</p>;

  const siteName = typeof site.name === 'string' && site.name ? site.name : 'Your site';
  const full = items.length >= MAX_SOCIAL;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="max-w-2xl">
          <h1 className="text-3xl font-bold">Social</h1>
          <p className="text-muted-foreground">
            Your social media profiles, shown as links in the footer of the site in <strong>{envName}</strong>, and the share buttons on posts and
            other pages. Nothing on the site changes until you save.
          </p>
        </div>
        {canEdit && (
          <div className="flex flex-wrap items-center gap-2">
            {dirty && (
              <span className="rounded-full bg-amber-500/15 px-2.5 py-1 text-xs font-medium text-amber-800 dark:text-amber-300" role="status">
                Unsaved changes
              </span>
            )}
            <Button type="button" variant="outline" className="min-h-[44px]" onClick={discard} disabled={saving || !dirty}>
              <Undo2 className="mr-2 h-4 w-4" aria-hidden /> Discard
            </Button>
            <Button type="button" className="min-h-[44px]" onClick={save} disabled={saving || !dirty}>
              {saving ? <Loader2 className="mr-2 h-4 w-4 animate-spin" aria-hidden /> : <Save className="mr-2 h-4 w-4" aria-hidden />}
              Save social settings
            </Button>
          </div>
        )}
      </div>

      {readOnlyReason && (
        <p className="flex items-center gap-2 rounded-md border bg-muted/50 p-3 text-sm text-muted-foreground">
          <Lock className="h-4 w-4 shrink-0" aria-hidden />
          {readOnlyReason}
        </p>
      )}
      {loadError && (
        <div role="alert" className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-destructive/40 p-3 text-sm text-destructive">
          {loadError}
          <Button type="button" size="sm" variant="outline" className="min-h-[44px]" onClick={() => void load()}>
            Try again
          </Button>
        </div>
      )}
      {generalErrors.length > 0 && (
        <div role="alert" className="rounded-md border border-destructive/40 bg-destructive/5 p-3 text-sm text-destructive">
          <ul className="list-inside list-disc space-y-0.5">
            {generalErrors.map((m) => (
              <li key={m}>{m}</li>
            ))}
          </ul>
        </div>
      )}
      {notice && (
        <p role="status" className="rounded-md border border-emerald-500/40 bg-emerald-500/5 p-3 text-sm text-emerald-800 dark:text-emerald-300">
          {notice}
        </p>
      )}

      <div className="grid gap-6 xl:grid-cols-[minmax(0,1fr)_minmax(0,420px)]">
        <div className="min-w-0 space-y-6">
          <Card>
            <CardHeader className="flex flex-row flex-wrap items-start justify-between gap-3 space-y-0">
              <div className="space-y-1.5">
                <CardTitle>Profiles</CardTitle>
                <CardDescription>Up to {MAX_SOCIAL}, shown in this order. Use the arrows to reorder.</CardDescription>
              </div>
              <Button type="button" variant="outline" className="min-h-[44px]" onClick={add} disabled={!canEdit || full}>
                <Plus className="mr-2 h-4 w-4" aria-hidden /> Add profile
              </Button>
            </CardHeader>
            <CardContent className="space-y-3">
              {items.length === 0 ? (
                <div className="flex flex-col items-center gap-2 rounded-lg border border-dashed p-8 text-center text-sm text-muted-foreground">
                  <Share2 className="h-6 w-6" aria-hidden />
                  <p>No social profiles yet. Add Instagram, YouTube, an email address or any other place people can find you.</p>
                </div>
              ) : (
                <ProfileList
                  rows={items.map((item, index) => ({ key: item.key, profile: item.profile, error: rowError(index) }))}
                  disabled={!canEdit}
                  onChange={change}
                  onMove={move}
                  onRemove={remove}
                />
              )}
              {full && <p className="text-xs text-muted-foreground">That&apos;s the maximum of {MAX_SOCIAL}. Remove one to add another.</p>}
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle>Share buttons</CardTitle>
              <CardDescription>Let visitors share a post or page. Sites that use the starters show them under the content.</CardDescription>
            </CardHeader>
            <CardContent>
              <SharingOptions sharing={sharing} viaError={viaError} disabled={!canEdit} onChange={changeSharing} />
            </CardContent>
          </Card>
        </div>

        <aside className="min-w-0" aria-label="Preview">
          <div className="xl:sticky xl:top-0">
            <SocialPreview siteName={siteName} social={social} sharing={sharing} />
          </div>
        </aside>
      </div>
    </div>
  );
}
