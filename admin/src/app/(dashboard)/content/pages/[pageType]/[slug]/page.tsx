'use client';

import { ExportItemButton } from '@/components/transfer/export-item-button';
import { CopyToEnvironment } from '@/components/content/copy-to-environment';
import { ReviewPanel } from '@/components/content/review-panel';
import { noteFields } from '@/lib/content-notes';
import { useState, useEffect } from 'react';
import { useParams, useRouter } from 'next/navigation';
import { ArrowLeft, Save, ExternalLink, Loader2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Label } from '@/components/ui/label';
import { RefusedContent } from '@/components/content/refused-content';
import { problemAt, refusalFrom, type Refusal } from '@/lib/content-refusal';
import { cmsApi, type Page, type PageType } from '@/lib/cms-api';
import { renderField } from '@/components/content/fields';
import { useAutoSave } from '@/hooks/use-auto-save';
import { EditorGuards } from '@/components/content/editor-guards';
import { UnpublishedChanges } from '@/components/content/unpublished-changes';
import { proxyFetch } from '@/lib/proxy-fetch';
import { ReadOnly } from '@/components/content/read-only';
import { useEditorGuard } from '@/hooks/use-editor-guard';
import { staleFrom } from '@/lib/stale-draft';
import { EditorHistory, RestoredNotice } from '@/components/content/editor-history';
import type { Restored } from '@/components/content/history-panel';
import { EditorSchedule, ScheduleButton, ScheduledMark, StillScheduled, useEditorSchedule } from '@/components/content/editor-schedule';
import { EditorPreviewLinks } from '@/components/content/editor-preview-links';
import { EditorTabs } from '@/components/seo/editor-tabs';
import { SeoPanel } from '@/components/seo/seo-panel';
import { AccessCard } from '@/components/content/access-card';
import { cleanSeo, type SeoFields } from '@/lib/seo';

export default function PageEditorPage() {
  const params = useParams();
  const router = useRouter();
  const pageType = params.pageType as string;
  const slug = params.slug as string;

  const [page, setPage] = useState<Page | null>(null);
  const [pageTypeSchema, setPageTypeSchema] = useState<PageType | null>(null);
  const [fields, setFields] = useState<Record<string, unknown>>({});
  const [seo, setSeo] = useState<SeoFields>({});
  // As read: only what changed since is sent (see cleanSeo)
  const [loadedSeo, setLoadedSeo] = useState<SeoFields>({});
  const [status, setStatus] = useState<'draft' | 'published'>('draft');
  const [hasUnpublishedChanges, setHasUnpublishedChanges] = useState(false);
  const [loading, setLoading] = useState(true);
  const [loadedAt, setLoadedAt] = useState(0);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // Spec 079: what the API refused to save or publish, and why. The text being edited stays on the screen
  const [refused, setRefused] = useState<Refusal | null>(null);
  // Spec 083: what the History tab just restored, said above the editor once it shows the restored content
  const [restored, setRestored] = useState<Restored | null>(null);
  // Spec 083, step 2: the item's schedule, shared by the Schedule card (which reads and changes it), the mark
  // and the button beside Publish, and the reminder after publishing by hand
  const sched = useEditorSchedule();

  // Spec 076: the version each save started from, the refusal of a stale one, and who else is here
  const guard = useEditorGuard({
    item: loading ? null : { type: 'page', pageType, slug },
    what: 'page',
    labels: () => (pageTypeSchema?.fields ?? []).map((f) => ({ key: f.key, label: f.name ?? f.key })),
    mine: () => fields,
    theirs: async () => (await cmsApi.getPage(pageType, slug)).fields ?? {},
    saveMine: () => handleSave({ fields, seo }),
    reload: fetchPage,
  });

  useEffect(() => {
    fetchPage();
    if (pageType !== '*') {
      fetchPageType();
    }
  }, [pageType, slug]);

  async function fetchPage() {
    setLoading(true);
    setError(null);
    try {
      const data = await cmsApi.getPage(pageType, slug);
      setPage(data);
      setFields(data.fields || {});
      setSeo(data.seo_fields ?? {});
      setLoadedSeo(data.seo_fields ?? {});
      setStatus(data.status || (data.published ? 'published' : 'draft'));
      // A draft saved earlier is still waiting: say so after a reload too
      setHasUnpublishedChanges(data.has_unpublished_changes === true);
      guard.loaded(data.version);
      // What was just read is the starting point for autosave, not a change
      setLoadedAt((n) => n + 1);
    } catch (err) {
      console.error('Failed to fetch page:', err);
      setError('Failed to load page.');
    } finally {
      setLoading(false);
    }
  }

  async function fetchPageType() {
    try {
      const types = await cmsApi.listPageTypes();
      const type = types.find((t) => t.slug === pageType);
      if (type) {
        setPageTypeSchema(type);
      }
    } catch (err) {
      console.error('Failed to fetch page type:', err);
    }
  }

  async function handleSave(dataToSave: { fields: Record<string, unknown>; seo: SeoFields }) {
    try {
      // Always a draft version: Publish is the only action that changes what is live
      await guard.save((base_version) =>
        cmsApi.updatePage(pageType, slug, {
          status: 'draft',
          fields: dataToSave.fields,
          seo: cleanSeo(dataToSave.seo, loadedSeo),
          base_version,
        })
      );
      if (status === 'published') setHasUnpublishedChanges(true);
      setRefused(null);
    } catch (err) {
      setRefused(refusalFrom(err));
      console.error('Failed to save:', err);
      throw err;
    }
  }

  const autoSave = useAutoSave({ fields, seo }, handleSave, {
    debounceMs: 3000,
    enabled: !loading && !guard.blocked,
    loadedKey: loadedAt,
  });

  async function handlePublish() {
    setSaving(true);
    try {
      await guard.save((base_version) =>
        cmsApi.updatePage(pageType, slug, {
          status: 'published',
          fields,
          seo: cleanSeo(seo, loadedSeo),
          base_version,
        })
      );
      setStatus('published');
      // (A schedule that waits is easily forgotten once the item was published by hand)
      sched.remindIfWaiting();
      setHasUnpublishedChanges(false);
      setRefused(null);
      await fetchPage();
    } catch (err) {
      // A newer version was saved meanwhile: the dialog is open, and nothing was published
      if (staleFrom(err)) return;
      const refusal = refusalFrom(err);
      if (refusal) return setRefused(refusal);
      console.error('Failed to publish:', err);
      setError('Failed to publish page.');
    } finally {
      setSaving(false);
    }
  }

  async function handleUnpublish() {
    setSaving(true);
    try {
      await guard.save((base_version) => cmsApi.updatePage(pageType, slug, { status: 'draft', base_version }));
      setStatus('draft');
      sched.remindIfWaiting();
      await fetchPage();
    } catch (err) {
      if (staleFrom(err)) return;
      console.error('Failed to unpublish:', err);
      setError('Failed to unpublish page.');
    } finally {
      setSaving(false);
    }
  }

  function handleFieldChange(key: string, value: unknown) {
    setFields((prev) => ({
      ...prev,
      [key]: value,
    }));
  }

  function formatLastSaved(date: Date | null) {
    if (!date) return '';
    const now = new Date();
    const diff = now.getTime() - date.getTime();
    const seconds = Math.floor(diff / 1000);
    const minutes = Math.floor(seconds / 60);

    if (seconds < 60) return 'Just now';
    if (minutes < 60) return `${minutes} minute${minutes > 1 ? 's' : ''} ago`;
    return date.toLocaleTimeString();
  }

  if (loading) {
    return (
      <div className="container mx-auto py-8">
        <div className="text-muted-foreground">Loading page...</div>
      </div>
    );
  }

  if (error || !page) {
    return (
      <div className="container mx-auto py-8">
        <Button
          variant="ghost"
          size="sm"
          onClick={() => router.push('/content/pages')}
          className="mb-4"
        >
          <ArrowLeft className="h-4 w-4 mr-2" />
          Back to Pages
        </Button>
        <div className="text-destructive">{error || 'Page not found'}</div>
      </div>
    );
  }

  // Default fields if no page type schema. A doc page (spec 075) has its own three.
  const schemaFields =
    pageTypeSchema?.fields ||
    (page.doc
      ? [
          { key: 'title', name: 'Title', type: 'short_text' as const, required: true },
          { key: 'summary', name: 'Summary', type: 'long_text' as const },
          { key: 'body', name: 'Body', type: 'wysiwyg' as const },
        ]
      : [
          { key: 'title', name: 'Title', type: 'short_text' as const, required: true },
          { key: 'content', name: 'Content', type: 'wysiwyg' as const },
        ]);
  const backTo = page.doc ? '/content/docs' : '/content/pages';

  return (
    <div className="container mx-auto py-8">
      <div className="mb-6">
        <Button
          variant="ghost"
          size="sm"
          onClick={() => router.push(backTo)}
          className="mb-4"
        >
          <ArrowLeft className="h-4 w-4 mr-2" />
          {page.doc ? 'Back to Docs' : 'Back to Pages'}
        </Button>

        <div className="flex items-start justify-between">
          <div>
            <h1 className="text-2xl font-bold">{(page.doc && typeof fields.title === 'string' && fields.title) || page.name || slug}</h1>
            <div className="flex items-center gap-2 mt-1 text-sm text-muted-foreground">
              <span>{page.doc ? `Docs: ${page.doc.workspace} ${page.doc.version} / ${page.doc.path}` : pageType === '*' ? 'Single Page' : pageType}</span>
              <span>·</span>
              {autoSave.status === 'saving' && (
                <span className="flex items-center gap-1">
                  <Loader2 className="h-3 w-3 animate-spin" />
                  Saving...
                </span>
              )}
              {autoSave.status === 'saved' && (
                <span>Last saved {formatLastSaved(autoSave.lastSaved)}</span>
              )}
              {autoSave.status === 'error' && (
                <span className="text-destructive">Save failed</span>
              )}
            </div>
          </div>
          <div className="flex items-center gap-2">
            <ReviewPanel item={{ type: 'page', pageType, slug }} fields={noteFields(schemaFields)} />
            <ExportItemButton selector={`page:${pageType}/${slug}`} />
            <CopyToEnvironment what={{ kind: 'page', pageType, slug }} title={slug} />
            <Button
              variant="outline"
              onClick={() => autoSave.saveNow()}
              disabled={saving || autoSave.status === 'saving' || guard.blocked}
            >
              <Save className="h-4 w-4 mr-2" />
              Save
            </Button>
            <ScheduleButton sched={sched} disabled={saving} />
            <ScheduledMark schedule={sched.schedule} />
            {hasUnpublishedChanges && status === 'published' && (
              <span className="rounded-md bg-amber-100 px-2 py-1 text-xs font-medium text-amber-900 dark:bg-amber-950 dark:text-amber-100" data-testid="unpublished-changes">
                Unpublished changes
              </span>
            )}
            {(status === 'draft' || hasUnpublishedChanges) && (
              <Button onClick={handlePublish} disabled={saving || autoSave.status === 'saving' || guard.blocked}>
                {status === 'draft' ? 'Publish' : 'Publish changes'}
              </Button>
            )}
            {status === 'published' && (
              <Button variant="outline" onClick={handleUnpublish} disabled={saving || guard.blocked}>
                Unpublish
              </Button>
            )}
          </div>
        </div>
      </div>

      <RestoredNotice restored={restored} what="page" onDismiss={() => setRestored(null)} />
      <StillScheduled item={{ type: 'page', pageType, slug }} what="page" status={status} sched={sched} />
      <EditorGuards guard={guard} />
      <RefusedContent refusal={refused} />
      {hasUnpublishedChanges && status === 'published' && !guard.stale && (
        <UnpublishedChanges
          item={{ type: 'page', pageType, slug }}
          what="page"
          labels={schemaFields.map((f) => ({ key: f.key, label: f.name ?? f.key }))}
          mine={fields}
          loadLive={async () => {
            const response = await proxyFetch(`/api/cms/pages/${pageType}/${slug}/?levels=1`, { credentials: 'include' });
            if (!response.ok) throw new Error('not live');
            return ((await response.json()) as { data: { fields?: Record<string, unknown> } }).data.fields ?? {};
          }}
          savedAt={autoSave.lastSaved?.getTime()}
          disabled={saving || autoSave.status === 'saving' || guard.blocked}
          onDiscarded={fetchPage}
        />
      )}
      {/* Someone else is editing: the fields of both tabs can be read and not changed (the tabs themselves still open) */}
      <EditorTabs
        history={
          <EditorHistory
            item={{ type: 'page', pageType, slug }}
            what="page"
            schema={{ fields: schemaFields, components: pageTypeSchema?.components ?? {} }}
            status={status}
            guard={guard}
            saving={saving || autoSave.status === 'saving'}
            unsaved={autoSave.hasUnsavedChanges}
            failed={autoSave.status === 'error'}
            onRestored={async (result) => {
              setRestored(result);
              await fetchPage();
            }}
          />
        }
        seo={
          <ReadOnly when={guard.readOnly}>
          <SeoPanel
            value={seo}
            onChange={setSeo}
            context={{
              title: String(fields.title || page.seo?.title || slug),
              text: Object.values(fields).filter((v): v is string => typeof v === 'string').join('\n'),
              url: page.seo?.url ?? null,
              siteName: page.seo?.open_graph.site_name ?? null,
              image: null,
              imageAlt: null,
              resolved: page.seo,
              saved: loadedSeo,
              shareCard: { type: 'page', pageType, slug },
              variables: { item: { title: String(fields.title || slug), slug, fields }, site: { name: page.seo?.open_graph.site_name ?? null }, type: { name: pageTypeSchema?.name ?? null } },
            }}
          />
          </ReadOnly>
        }
      >
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
          {/* Main Content */}
          <ReadOnly when={guard.readOnly} testId="editor-fields" className="min-w-0 lg:col-span-2">
          <div className="lg:col-span-2 space-y-6">
            <Card>
              <CardHeader>
                <CardTitle>Content</CardTitle>
              </CardHeader>
              <CardContent className="space-y-6">
                {schemaFields.map((field) => (
                  <div key={field.key}>
                    {renderField(
                      field,
                      fields[field.key],
                      (value) => handleFieldChange(field.key, value),
                      problemAt(refused, field.key),
                      false,
                      // Components (sections of a component picker) are defined once per page type
                      { components: pageTypeSchema?.components ?? {} }
                    )}
                  </div>
                ))}
              </CardContent>
            </Card>
          </div>
          </ReadOnly>

          {/* Sidebar */}
          <div className="space-y-6">
            <ReadOnly when={guard.readOnly} className="min-w-0 space-y-6">
            <AccessCard
              value={page.access}
              onSave={async (access) => {
                await cmsApi.updatePage(pageType, slug, { access });
                setPage({ ...page, access });
              }}
            />
            <Card>
              <CardHeader>
                <CardTitle>Status</CardTitle>
              </CardHeader>
              <CardContent className="space-y-4">
                <div className="flex items-center gap-2">
                  <Badge variant={status === 'published' ? 'default' : 'secondary'}>
                    {status}
                  </Badge>
                  {hasUnpublishedChanges && status === 'published' && (
                    <p className="mt-2 text-sm text-muted-foreground" data-testid="status-unpublished">
                      Live, with saved changes that are not on the site yet.
                    </p>
                  )}
                </div>

                {page.published && (
                  <div>
                    <Label className="text-sm text-muted-foreground">
                      Last published
                    </Label>
                    <p className="text-sm">
                      {new Date(page.published).toLocaleDateString('en-US', {
                        month: 'short',
                        day: 'numeric',
                        year: 'numeric',
                        hour: 'numeric',
                        minute: '2-digit',
                      })}
                    </p>
                  </div>
                )}

                <div>
                  <Label className="text-sm text-muted-foreground">
                    Last updated
                  </Label>
                  <p className="text-sm">
                    {new Date(page.updated).toLocaleDateString('en-US', {
                      month: 'short',
                      day: 'numeric',
                      year: 'numeric',
                      hour: 'numeric',
                      minute: '2-digit',
                    })}
                  </p>
                </div>
              </CardContent>
            </Card>

            </ReadOnly>
            {/* Not an edit of the content: it stays usable while someone else is editing (spec 083) */}
            <EditorSchedule item={{ type: 'page', pageType, slug }} what="page" status={status} sched={sched} />
            <EditorPreviewLinks item={{ type: 'page', pageType, slug }} what="page" />
            <ReadOnly when={guard.readOnly} className="min-w-0 space-y-6">
            <Card>
              <CardHeader>
                <CardTitle>Page Info</CardTitle>
              </CardHeader>
              <CardContent className="space-y-4">
                <div>
                  <Label className="text-sm text-muted-foreground">Slug</Label>
                  <p className="text-sm font-mono">{slug}</p>
                </div>

                <div>
                  <Label className="text-sm text-muted-foreground">Page Type</Label>
                  <p className="text-sm">{page.doc ? `Docs: ${page.doc.workspace} ${page.doc.version} / ${page.doc.path}` : pageType === '*' ? 'Single Page' : pageType}</p>
                </div>

                {/* The page on the site itself: its address there, from the site settings and the type's URL pattern */}
                {status === 'published' &&
                  (/^https?:\/\//i.test(page.seo?.url ?? '') ? (
                    <Button variant="outline" className="w-full" asChild>
                      <a href={page.seo!.url!} target="_blank" rel="noopener noreferrer">
                        <ExternalLink className="h-4 w-4 mr-2" />
                        View Live
                      </a>
                    </Button>
                  ) : (
                    <p className="text-sm text-muted-foreground" data-testid="no-live-address">
                      To link to this page on your site, set the site address under Settings → SEO.
                    </p>
                  ))}
              </CardContent>
            </Card>
            </ReadOnly>
          </div>
        </div>
      </EditorTabs>
    </div>
  );
}
