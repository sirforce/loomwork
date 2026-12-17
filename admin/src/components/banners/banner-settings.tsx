'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Eye, Loader2, Lock, Megaphone, Plus, Save } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { useOptionalTenant } from '@/lib/tenant-context';
import { BannerSaveError, bannersApi, navigationPaths, type StoredSite } from '@/lib/banners/api';
import {
  MAX_BANNERS,
  bannerName,
  cleanBanner,
  duplicateBanner,
  moveBanner,
  newBanner,
  slugifyBannerId,
  uniqueBannerId,
  validateBanners,
  type SiteBanner,
} from '@/lib/banners/model';
import type { SiteTheme } from '@/lib/theme/model';
import { useUnsavedGuard } from '@/lib/theme/use-unsaved-guard';
import { BannerEditor, PATH_SUGGESTIONS_ID } from './banner-editor';
import { BannerList } from './banner-list';
import { BannerPreview } from './banner-preview';

export const BANNERS_LEAVE_MESSAGE = 'You have unsaved banner changes. Leave without saving them?';

interface Item {
  key: string;
  banner: SiteBanner;
  /** Not saved yet: its id may still change (and follows the title until edited by hand). */
  isNew: boolean;
  idTouched: boolean;
}

let keySeq = 0;
const nextKey = () => `b${++keySeq}`;

const toItems = (banners: unknown): Item[] =>
  (Array.isArray(banners) ? (banners as SiteBanner[]) : []).map((banner) => ({ key: nextKey(), banner, isNew: false, idTouched: false }));

const fingerprint = (banners: readonly SiteBanner[]) => JSON.stringify(banners.map(cleanBanner));

interface BannerSettingsProps {
  /** False shows everything read-only (viewers and the demo visitor) */
  canEdit: boolean;
  readOnlyReason?: string | null;
}

/** Settings → Banners (spec 061): notices at the top of the site or of chosen pages, saved to `site.banners`. */
export function BannerSettings({ canEdit, readOnlyReason }: BannerSettingsProps) {
  const tenant = useOptionalTenant();
  const environmentId = tenant?.currentEnvironment?.id;
  const envName = tenant?.currentEnvironment?.name ?? 'this environment';

  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [site, setSite] = useState<StoredSite>({});
  const [items, setItems] = useState<Item[]>([]);
  const [saved, setSaved] = useState('[]');
  const [selectedKey, setSelectedKey] = useState<string | null>(null);
  const [locales, setLocales] = useState<{ locales: string[]; defaultLocale: string | null }>({ locales: [], defaultLocale: null });
  const [sitemapPaths, setSitemapPaths] = useState<string[]>([]);
  const [submitted, setSubmitted] = useState(false);
  const [generalErrors, setGeneralErrors] = useState<string[]>([]);
  const [saving, setSaving] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [now, setNow] = useState(() => new Date());
  const [previewLocale, setPreviewLocale] = useState<string | null>(null);
  const editorRef = useRef<HTMLDivElement>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setLoadError(null);
    try {
      const [stored, envLocales] = await Promise.all([bannersApi.getSite(), bannersApi.getLocales()]);
      const next = toItems(stored.banners);
      setSite(stored);
      setItems(next);
      setSaved(fingerprint(next.map((i) => i.banner)));
      setSelectedKey(next[0]?.key ?? null);
      const fallback = Array.isArray(stored.locales) ? (stored.locales as string[]) : [];
      setLocales(
        envLocales.locales.length
          ? envLocales
          : { locales: fallback, defaultLocale: typeof stored.default_locale === 'string' ? stored.default_locale : fallback[0] ?? null }
      );
      setNow(new Date());
    } catch (e) {
      setLoadError(e instanceof Error ? e.message : 'Could not load the site settings');
    } finally {
      setLoading(false);
    }
    // Suggestions arrive when they arrive; the page is usable without them
    bannersApi
      .getSitemapPaths()
      .then(setSitemapPaths)
      .catch(() => setSitemapPaths([]));
  }, []);

  useEffect(() => {
    void load();
  }, [load, environmentId]);

  // Keep the status chips honest while the page stays open
  useEffect(() => {
    const t = setInterval(() => setNow(new Date()), 30_000);
    return () => clearInterval(t);
  }, []);

  const banners = useMemo(() => items.map((i) => i.banner), [items]);
  const dirty = fingerprint(banners) !== saved;
  useUnsavedGuard(canEdit && dirty, BANNERS_LEAVE_MESSAGE);

  const errorsByIndex = useMemo(() => (submitted ? validateBanners(banners) : {}), [submitted, banners]);
  const knownPaths = useMemo(() => [...new Set([...sitemapPaths, ...navigationPaths(site)])].sort(), [sitemapPaths, site]);

  const selectedIndex = items.findIndex((i) => i.key === selectedKey);
  const selected = selectedIndex >= 0 ? items[selectedIndex] : null;

  const touch = () => {
    setNotice(null);
    setGeneralErrors([]);
  };

  const updateSelected = (patch: Partial<SiteBanner>) => {
    if (!selected) return;
    touch();
    setItems((list) =>
      list.map((item) => {
        if (item.key !== selected.key) return item;
        const banner = { ...item.banner, ...patch };
        if (item.isNew && !item.idTouched && ('title' in patch || 'message' in patch)) {
          const base = slugifyBannerId(banner.title?.trim() || banner.message);
          if (base) banner.id = uniqueBannerId(base, list.filter((x) => x.key !== item.key).map((x) => x.banner.id));
        }
        return { ...item, banner };
      })
    );
  };

  const changeId = (id: string) => {
    if (!selected) return;
    touch();
    setItems((list) => list.map((item) => (item.key === selected.key ? { ...item, idTouched: true, banner: { ...item.banner, id } } : item)));
  };

  const select = (key: string) => {
    setSelectedKey(key);
    setPreviewLocale(null);
  };

  const add = () => {
    touch();
    const banner = newBanner(banners.map((b) => b.id));
    const item: Item = { key: nextKey(), banner, isNew: true, idTouched: false };
    setItems((list) => [...list, item]);
    select(item.key);
    requestAnimationFrame?.(() => editorRef.current?.scrollIntoView?.({ behavior: 'smooth', block: 'start' }));
  };

  const duplicate = (key: string) => {
    const index = items.findIndex((i) => i.key === key);
    if (index < 0 || items.length >= MAX_BANNERS) return;
    touch();
    const copy: Item = { key: nextKey(), banner: duplicateBanner(items[index].banner, banners.map((b) => b.id)), isNew: true, idTouched: true };
    setItems((list) => [...list.slice(0, index + 1), copy, ...list.slice(index + 1)]);
    select(copy.key);
  };

  const remove = (key: string) => {
    const index = items.findIndex((i) => i.key === key);
    if (index < 0) return;
    const name = bannerName(items[index].banner);
    if (!window.confirm(`Delete the banner "${name}"? It leaves the site when you save.`)) return;
    touch();
    const next = items.filter((i) => i.key !== key);
    setItems(next);
    if (selectedKey === key) setSelectedKey(next[Math.min(index, next.length - 1)]?.key ?? null);
  };

  const move = (from: number, to: number) => {
    touch();
    setItems((list) => moveBanner(list, from, to));
  };

  async function save() {
    setSubmitted(true);
    setGeneralErrors([]);
    setNotice(null);
    const errors = validateBanners(banners);
    const firstBad = Object.keys(errors).map(Number).sort((a, b) => a - b)[0];
    if (firstBad !== undefined) {
      setSelectedKey(items[firstBad].key);
      setGeneralErrors([
        Object.keys(errors).length === 1
          ? `"${bannerName(banners[firstBad])}" needs fixing before the banners can be saved.`
          : `${Object.keys(errors).length} banners need fixing before they can be saved.`,
      ]);
      return;
    }
    setSaving(true);
    try {
      const stored = await bannersApi.saveBanners(banners);
      const next = Array.isArray(stored.banners) ? toItems(stored.banners) : items.map((i) => ({ ...i, isNew: false, idTouched: false }));
      const selectedId = selected?.banner.id;
      setSite(stored);
      setItems(next);
      setSaved(fingerprint(next.map((i) => i.banner)));
      setSelectedKey(next.find((i) => i.banner.id === selectedId)?.key ?? next[0]?.key ?? null);
      setSubmitted(false);
      setNow(new Date());
      setNotice(`Banners saved for ${envName}. Sites show the change on their next render.`);
    } catch (e) {
      setGeneralErrors(e instanceof BannerSaveError && e.errors.length ? e.errors : [e instanceof Error ? e.message : 'Failed to save']);
    } finally {
      setSaving(false);
    }
  }

  if (loading) return <p className="text-muted-foreground">Loading…</p>;

  const siteName = typeof site.name === 'string' && site.name ? site.name : 'Your site';
  const theme = (site.theme ?? null) as SiteTheme | null;
  const full = items.length >= MAX_BANNERS;
  const translationLocales = selected
    ? Object.entries(selected.banner.translations ?? {})
        .filter(([, t]) => t.message?.trim() || t.title?.trim())
        .map(([l]) => l)
    : [];

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="max-w-2xl">
          <h1 className="text-3xl font-bold">Banners</h1>
          <p className="text-muted-foreground">
            Notices at the top of the site in <strong>{envName}</strong>, site-wide or on chosen pages, with optional start and end times. Several
            banners stack in the order below. Nothing on the site changes until you save.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {selected && (
            <Button variant="ghost" className="min-h-[44px] xl:hidden" asChild>
              <a href="#banner-preview-panel">
                <Eye className="mr-2 h-4 w-4" aria-hidden /> Jump to preview
              </a>
            </Button>
          )}
          {canEdit && dirty && (
            <span className="rounded-full bg-amber-500/15 px-2.5 py-1 text-xs font-medium text-amber-800 dark:text-amber-300" role="status">
              Unsaved changes
            </span>
          )}
          {canEdit && (
            <Button type="button" className="min-h-[44px]" onClick={save} disabled={saving || !dirty}>
              {saving ? <Loader2 className="mr-2 h-4 w-4 animate-spin" aria-hidden /> : <Save className="mr-2 h-4 w-4" aria-hidden />}
              Save banners
            </Button>
          )}
        </div>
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

      <datalist id={PATH_SUGGESTIONS_ID}>
        {knownPaths.map((p) => (
          <option key={p} value={p} />
        ))}
        {knownPaths
          .filter((p) => p !== '/')
          .map((p) => `${p}/*`)
          .filter((p, i, all) => all.indexOf(p) === i)
          .slice(0, 50)
          .map((p) => (
            <option key={p} value={p} />
          ))}
      </datalist>

      <div className="grid gap-6 xl:grid-cols-[minmax(0,1fr)_minmax(0,460px)]">
        <div className="min-w-0 space-y-6">
          <Card>
            <CardHeader className="flex flex-row flex-wrap items-start justify-between gap-3 space-y-0">
              <div className="space-y-1.5">
                <CardTitle>Banners</CardTitle>
                <CardDescription>
                  Up to {MAX_BANNERS}, shown in this order. Drag to reorder, or use the arrows.
                </CardDescription>
              </div>
              <Button type="button" variant="outline" className="min-h-[44px]" onClick={add} disabled={!canEdit || full}>
                <Plus className="mr-2 h-4 w-4" aria-hidden /> Add banner
              </Button>
            </CardHeader>
            <CardContent className="space-y-3">
              {items.length === 0 ? (
                <div className="flex flex-col items-center gap-2 rounded-lg border border-dashed p-8 text-center text-sm text-muted-foreground">
                  <Megaphone className="h-6 w-6" aria-hidden />
                  <p>No banners yet. Add one for a holiday closure, a sale or a maintenance window.</p>
                </div>
              ) : (
                <BannerList
                  items={items.map((i, index) => ({ key: i.key, banner: i.banner, hasErrors: !!errorsByIndex[index] }))}
                  selectedKey={selectedKey}
                  canEdit={canEdit}
                  now={now}
                  onSelect={select}
                  onMove={move}
                  onDuplicate={duplicate}
                  onDelete={remove}
                />
              )}
              {full && <p className="text-xs text-muted-foreground">That&apos;s the maximum of {MAX_BANNERS}. Delete one to add another.</p>}
            </CardContent>
          </Card>

          {selected && (
            <Card ref={editorRef}>
              <CardHeader>
                <CardTitle>
                  <span className="sr-only">Editing: </span>
                  {bannerName(selected.banner) || 'New banner'}
                </CardTitle>
                <CardDescription>Every change shows in the preview straight away.</CardDescription>
              </CardHeader>
              <CardContent>
                <BannerEditor
                  key={selected.key}
                  banner={selected.banner}
                  errors={errorsByIndex[selectedIndex] ?? {}}
                  disabled={!canEdit}
                  idEditable={canEdit && selected.isNew}
                  locales={locales.locales}
                  defaultLocale={locales.defaultLocale}
                  knownPaths={knownPaths}
                  onChange={updateSelected}
                  onIdChange={changeId}
                />
              </CardContent>
            </Card>
          )}
        </div>

        {selected && (
          <aside id="banner-preview-panel" className="min-w-0 scroll-mt-4" aria-label="Preview">
            <div className="space-y-3 xl:sticky xl:top-0">
              <BannerPreview banner={selected.banner} theme={theme} siteName={siteName} locale={previewLocale} />
              {translationLocales.length > 0 && (
                <div className="flex flex-wrap items-center gap-2 text-sm">
                  <label htmlFor="banner-preview-locale" className="text-muted-foreground">
                    Preview text
                  </label>
                  <select
                    id="banner-preview-locale"
                    className="min-h-[44px] rounded-md border bg-background px-2"
                    value={previewLocale ?? ''}
                    onChange={(e) => setPreviewLocale(e.target.value || null)}
                  >
                    <option value="">Default</option>
                    {translationLocales.map((l) => (
                      <option key={l} value={l}>
                        {l}
                      </option>
                    ))}
                  </select>
                </div>
              )}
              <p className="text-xs text-muted-foreground">
                As the starters draw it, in the site&apos;s theme colours. On the site it sits under the demo bar and above the header; the buttons need
                JavaScript, and without it the banner simply shows.
              </p>
            </div>
          </aside>
        )}
      </div>
    </div>
  );
}
