'use client';

import { ExportItemButton } from '@/components/transfer/export-item-button';
import { CopyToEnvironment } from '@/components/content/copy-to-environment';
import { ReviewPanel } from '@/components/content/review-panel';
import { noteFields } from '@/lib/content-notes';
import { useState, useEffect } from 'react';
import { useParams, useRouter } from 'next/navigation';
import { ArrowLeft, Save, Trash2, Loader2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { RefusedContent } from '@/components/content/refused-content';
import { problemAt, refusalFrom, type Refusal } from '@/lib/content-refusal';
import { cmsApi, type Collection, type CollectionItem } from '@/lib/cms-api';
import { renderField } from '@/components/content/fields';
import { useAutoSave } from '@/hooks/use-auto-save';
import { EditorGuards } from '@/components/content/editor-guards';
import { UnpublishedChanges } from '@/components/content/unpublished-changes';
import { proxyFetch } from '@/lib/proxy-fetch';
import { ReadOnly } from '@/components/content/read-only';
import { useEditorGuard } from '@/hooks/use-editor-guard';
import { staleFrom } from '@/lib/stale-draft';
import { DeleteConfirmDialog } from '@/components/shared/delete-confirm-dialog';
import { EditorHistory, RestoredNotice } from '@/components/content/editor-history';
import type { Restored } from '@/components/content/history-panel';
import { EditorSchedule, ScheduleButton, ScheduledMark, StillScheduled, TrashScheduleNote, useEditorSchedule } from '@/components/content/editor-schedule';
import { EditorPreviewLinks } from '@/components/content/editor-preview-links';
import { EditorTabs } from '@/components/seo/editor-tabs';
import { SeoPanel } from '@/components/seo/seo-panel';
import { AccessCard } from '@/components/content/access-card';
import { cleanSeo, type SeoFields } from '@/lib/seo';

export default function CollectionItemEditorPage() {
  const params = useParams();
  const router = useRouter();
  const collectionKey = params.key as string;
  const itemId = parseInt(params.itemId as string, 10);

  const [collection, setCollection] = useState<Collection | null>(null);
  const [item, setItem] = useState<CollectionItem | null>(null);
  const [fields, setFields] = useState<Record<string, unknown>>({});
  const [seo, setSeo] = useState<SeoFields>({});
  // As read: only what changed since is sent (see cleanSeo)
  const [loadedSeo, setLoadedSeo] = useState<SeoFields>({});
  const [status, setStatus] = useState<'draft' | 'published'>('published');
  const [hasUnpublishedChanges, setHasUnpublishedChanges] = useState(false);
  const [loading, setLoading] = useState(true);
  const [loadedAt, setLoadedAt] = useState(0);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // Spec 079: what the API refused to save or publish, and why. The text being edited stays on the screen
  const [refused, setRefused] = useState<Refusal | null>(null);
  const [deleteOpen, setDeleteOpen] = useState(false);
  // Spec 083: what the History tab just restored, said above the editor once it shows the restored content
  const [restored, setRestored] = useState<Restored | null>(null);
  // Spec 083, step 2: the item's schedule, shared by the Schedule card (which reads and changes it), the mark
  // and the button beside Publish, and the reminder after publishing by hand
  const sched = useEditorSchedule();

  // Spec 076: the version each save started from, the refusal of a stale one, and who else is here
  const guard = useEditorGuard({
    item: loading ? null : { type: 'collection_item', collection: collectionKey, item: Number(itemId) },
    what: 'item',
    labels: () => (collection?.fields ?? []).map((f) => ({ key: f.key, label: f.name ?? f.key })),
    mine: () => fields,
    theirs: async () => {
      const { meta: _meta, ...theirs } = await cmsApi.getCollectionItem(collectionKey, itemId);
      return theirs;
    },
    saveMine: () => handleSave({ fields, seo }),
    reload: fetchItem,
  });

  useEffect(() => {
    fetchCollection();
    fetchItem();
  }, [collectionKey, itemId]);

  async function fetchCollection() {
    try {
      const data = await cmsApi.getCollection(collectionKey);
      setCollection(data);
    } catch (err) {
      console.error('Failed to fetch collection:', err);
    }
  }

  async function fetchItem() {
    setLoading(true);
    setError(null);
    try {
      const data = await cmsApi.getCollectionItem(collectionKey, itemId);
      setItem(data);
      // Extract fields (everything except meta)
      const { meta, ...itemFields } = data;
      setFields(itemFields);
      setSeo(meta.seo_fields ?? {});
      setLoadedSeo(meta.seo_fields ?? {});
      setStatus(meta.status ?? 'published');
      setHasUnpublishedChanges(meta.has_unpublished_changes === true);
      guard.loaded(meta.version);
      // What was just read is the starting point for autosave, not a change
      setLoadedAt((n) => n + 1);
    } catch (err) {
      console.error('Failed to fetch item:', err);
      setError('Failed to load item.');
    } finally {
      setLoading(false);
    }
  }

  async function handleSave(dataToSave: { fields: Record<string, unknown>; seo: SeoFields }) {
    try {
      // Always a draft version: Publish is the only action that changes what is live
      await guard.save((base_version) =>
        cmsApi.updateCollectionItem(collectionKey, itemId, {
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
        cmsApi.updateCollectionItem(collectionKey, itemId, {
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
      await fetchItem();
    } catch (err) {
      // A newer version was saved meanwhile: the dialog is open, and nothing was published
      if (staleFrom(err)) return;
      const refusal = refusalFrom(err);
      if (refusal) return setRefused(refusal);
      console.error('Failed to publish:', err);
      setError('Failed to publish item.');
    } finally {
      setSaving(false);
    }
  }

  async function handleUnpublish() {
    setSaving(true);
    try {
      await guard.save((base_version) => cmsApi.updateCollectionItem(collectionKey, itemId, { status: 'draft', base_version }));
      setStatus('draft');
      sched.remindIfWaiting();
      setHasUnpublishedChanges(false);
      await fetchItem();
    } catch (err) {
      if (staleFrom(err)) return;
      console.error('Failed to unpublish:', err);
      setError('Failed to unpublish item.');
    } finally {
      setSaving(false);
    }
  }

  async function handleDelete() {
    setSaving(true);
    try {
      await cmsApi.deleteCollectionItem(collectionKey, itemId);
      router.push(`/content/collections/${collectionKey}`);
    } catch (err) {
      console.error('Failed to delete:', err);
      setError('Failed to delete item.');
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
        <div className="text-muted-foreground">Loading item...</div>
      </div>
    );
  }

  if (error || !item) {
    return (
      <div className="container mx-auto py-8">
        <Button
          variant="ghost"
          size="sm"
          onClick={() => router.push(`/content/collections/${collectionKey}`)}
          className="mb-4"
        >
          <ArrowLeft className="h-4 w-4 mr-2" />
          Back to {collection?.name || collectionKey}
        </Button>
        <div className="text-destructive">{error || 'Item not found'}</div>
      </div>
    );
  }

  return (
    <div className="container mx-auto py-8">
      <div className="mb-6">
        <Button
          variant="ghost"
          size="sm"
          onClick={() => router.push(`/content/collections/${collectionKey}`)}
          className="mb-4"
        >
          <ArrowLeft className="h-4 w-4 mr-2" />
          Back to {collection?.name || collectionKey}
        </Button>

        <div className="flex items-start justify-between">
          <div>
            <div className="flex items-center gap-2">
              <h1 className="text-2xl font-bold">
                {String(fields.name || fields.title || `Item ${itemId}`)}
              </h1>
              <Badge variant="outline">#{itemId}</Badge>
            </div>
            <div className="flex items-center gap-2 mt-1 text-sm text-muted-foreground">
              <span>{collection?.name || collectionKey}</span>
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
            {Number.isInteger(Number(itemId)) && (
              <ReviewPanel item={{ type: 'collection_item', collection: collectionKey, item: Number(itemId) }} fields={noteFields(collection?.fields)} />
            )}
            <ExportItemButton selector={`collection_item:${collectionKey}/${itemId}`} />
            <CopyToEnvironment what={{ kind: 'item', collection: collectionKey, id: itemId }} title={`${collectionKey} #${itemId}`} />
            <Button
              variant="outline"
              onClick={() => autoSave.saveNow()}
              disabled={saving || autoSave.status === 'saving' || guard.blocked}
            >
              <Save className="h-4 w-4 mr-2" />
              Save
            </Button>
            <Badge variant={status === 'published' ? 'default' : 'secondary'} data-testid="item-status">
              {status}
            </Badge>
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
            <Button
              variant="destructive"
              onClick={() => setDeleteOpen(true)}
              disabled={saving || guard.readOnly}
            >
              <Trash2 className="h-4 w-4 mr-2" />
              Delete
            </Button>
          </div>
        </div>
      </div>

      <RestoredNotice restored={restored} what="item" onDismiss={() => setRestored(null)} />
      <StillScheduled item={{ type: 'collection_item', collection: collectionKey, item: Number(itemId) }} what="item" status={status} sched={sched} />
      <EditorGuards guard={guard} />
      <RefusedContent refusal={refused} />
      {hasUnpublishedChanges && status === 'published' && !guard.stale && (
        <UnpublishedChanges
          item={{ type: 'collection_item', collection: collectionKey, item: Number(itemId) }}
          what="item"
          labels={(collection?.fields ?? []).map((f) => ({ key: f.key, label: f.name ?? f.key }))}
          mine={fields}
          loadLive={async () => {
            // (Items are read as a list; the live one is found by its number)
            for (let page = 1; page <= 10; page++) {
              const response = await proxyFetch(`/api/cms/content/${collectionKey}/?page_size=100&page=${page}&levels=1`, { credentials: 'include' });
              if (!response.ok) break;
              const body = (await response.json()) as { meta: { next_page: number | null }; data: Record<string, Array<{ meta: { id: number } } & Record<string, unknown>>> };
              const found = (body.data[collectionKey] ?? []).find((i) => i.meta.id === Number(itemId));
              if (found) {
                const { meta: _meta, ...live } = found;
                return live;
              }
              if (!body.meta.next_page) break;
            }
            throw new Error('not live');
          }}
          savedAt={autoSave.lastSaved?.getTime()}
          disabled={saving || autoSave.status === 'saving' || guard.blocked}
          onDiscarded={fetchItem}
        />
      )}
      {/* Someone else is editing: the fields of both tabs can be read and not changed (the tabs themselves still open) */}
      <EditorTabs
        history={
          <EditorHistory
            item={{ type: 'collection_item', collection: collectionKey, item: Number(itemId) }}
            what="item"
            schema={{ fields: collection?.fields ?? [] }}
            status={status}
            guard={guard}
            saving={saving || autoSave.status === 'saving'}
            unsaved={autoSave.hasUnsavedChanges}
            failed={autoSave.status === 'error'}
            onRestored={async (result) => {
              setRestored(result);
              await fetchItem();
            }}
          />
        }
        seo={
          <ReadOnly when={guard.readOnly}>
          <SeoPanel
            value={seo}
            onChange={setSeo}
            context={{
              title: String(fields.name || fields.title || item.meta.seo?.title || `Item ${itemId}`),
              text: Object.values(fields).filter((v): v is string => typeof v === 'string').join('\n'),
              url: item.meta.seo?.url ?? null,
              siteName: item.meta.seo?.open_graph.site_name ?? null,
              image: null,
              imageAlt: null,
              resolved: item.meta.seo,
              shareCard: Number.isInteger(Number(itemId)) ? { type: 'collection_item', collection: collectionKey, item: Number(itemId) } : undefined,
              saved: loadedSeo,
              // The title as the API picks it for a collection item
              variables: { item: { title: String(fields.title || fields.name || fields.question || fields.heading || `${collectionKey} #${itemId}`), slug: typeof fields.slug === 'string' ? fields.slug : null, fields }, site: { name: item.meta.seo?.open_graph.site_name ?? null }, type: { name: collection?.name ?? null } },
            }}
          />
          </ReadOnly>
        }
      >
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
          {/* Main Content */}
          <ReadOnly when={guard.readOnly} testId="editor-fields" className="min-w-0 lg:col-span-2">
          <div className="lg:col-span-2">
            <Card>
              <CardHeader>
                <CardTitle>Fields</CardTitle>
              </CardHeader>
              <CardContent className="space-y-6">
                {collection?.fields.map((field) => (
                  <div key={field.key}>
                    {renderField(
                      field,
                      fields[field.key],
                      (value) => handleFieldChange(field.key, value),
                      problemAt(refused, field.key)
                    )}
                  </div>
                ))}
                {(!collection?.fields || collection.fields.length === 0) && (
                  <p className="text-muted-foreground">
                    No fields defined for this collection
                  </p>
                )}
              </CardContent>
            </Card>
          </div>
          </ReadOnly>

          {/* Sidebar */}
          <div className="space-y-6">
            <ReadOnly when={guard.readOnly} className="min-w-0 space-y-6">
            {item && (
              <AccessCard
                value={item.meta.access}
                onSave={async (access) => {
                  await cmsApi.updateCollectionItem(collectionKey, Number(itemId), { access });
                  setItem({ ...item, meta: { ...item.meta, access } });
                }}
              />
            )}
            </ReadOnly>
            {/* Not an edit of the content: it stays usable while someone else is editing (spec 083) */}
            <EditorSchedule item={{ type: 'collection_item', collection: collectionKey, item: Number(itemId) }} what="item" status={status} sched={sched} />
            <EditorPreviewLinks item={{ type: 'collection_item', collection: collectionKey, item: Number(itemId) }} what="item" />
            <ReadOnly when={guard.readOnly} className="min-w-0 space-y-6">
            <Card>
              <CardHeader>
                <CardTitle>Item Info</CardTitle>
              </CardHeader>
              <CardContent className="space-y-4">
                <div>
                  <p className="text-sm text-muted-foreground">ID</p>
                  <p className="text-sm font-mono">{itemId}</p>
                </div>
                <div>
                  <p className="text-sm text-muted-foreground">Collection</p>
                  <p className="text-sm">{collection?.name || collectionKey}</p>
                </div>
              </CardContent>
            </Card>
            </ReadOnly>
          </div>
        </div>
      </EditorTabs>

      <DeleteConfirmDialog
        open={deleteOpen}
        onOpenChange={setDeleteOpen}
        onConfirm={handleDelete}
        title="Delete Item"
        description={`This will permanently delete item #${itemId} from the ${collection?.name || collectionKey} collection.`}
        confirmText={String(itemId)}
      >
        <TrashScheduleNote schedule={sched.schedule} />
      </DeleteConfirmDialog>
    </div>
  );
}
