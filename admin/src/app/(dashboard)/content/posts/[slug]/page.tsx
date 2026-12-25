'use client';

import { NONE, toSelectValue, fromSelectValue } from '@/lib/select-value';
import { CopyToEnvironment } from '@/components/content/copy-to-environment';
import { ExportItemButton } from '@/components/transfer/export-item-button';
import { ReviewPanel } from '@/components/content/review-panel';
import { useState, useEffect } from 'react';
import { useParams, useRouter } from 'next/navigation';
import { ArrowLeft, Save, ExternalLink, Loader2, Trash2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { cmsApi, type Post, type Author, type Category, type Tag } from '@/lib/cms-api';
import { TagsInput } from '@/components/content/tags-input';
import { DeleteConfirmDialog } from '@/components/shared/delete-confirm-dialog';
import { WysiwygField } from '@/components/content/fields/wysiwyg-field';
import { MediaField } from '@/components/content/fields/media-field';
import { useAutoSave } from '@/hooks/use-auto-save';
import { EditorGuards } from '@/components/content/editor-guards';
import { UnpublishedChanges } from '@/components/content/unpublished-changes';
import { proxyFetch } from '@/lib/proxy-fetch';
import { ReadOnly } from '@/components/content/read-only';
import { useEditorGuard } from '@/hooks/use-editor-guard';
import { staleFrom } from '@/lib/stale-draft';
import { EditorHistory, RestoredNotice } from '@/components/content/editor-history';
import type { Restored } from '@/components/content/history-panel';
import { POST_FIELDS } from '@/lib/content-history';
import { EditorSchedule, ScheduleButton, ScheduledMark, StillScheduled, TrashScheduleNote, useEditorSchedule } from '@/components/content/editor-schedule';
import { EditorPreviewLinks } from '@/components/content/editor-preview-links';
import { EditorTabs } from '@/components/seo/editor-tabs';
import { SeoPanel } from '@/components/seo/seo-panel';
import { AccessCard } from '@/components/content/access-card';
import { cleanSeo, type SeoFields } from '@/lib/seo';

interface PostData {
  title: string;
  body: string;
  summary: string;
  featured_image: string | null;
  featured_image_alt: string;
  /** Slugs, as the API takes them */
  author: string;
  categories: string[];
  tags: string[];
  seo: SeoFields;
}

/** What a review note on a post can be about (spec 071) */
const POST_NOTE_FIELDS = [
  { path: 'title', label: 'Title' },
  { path: 'summary', label: 'Summary' },
  { path: 'body', label: 'Body' },
  { path: 'featured_image', label: 'Featured image' },
];

export default function PostEditorPage() {
  const params = useParams();
  const router = useRouter();
  const slug = params.slug as string;

  const [post, setPost] = useState<Post | null>(null);
  const [authors, setAuthors] = useState<Author[]>([]);
  const [categories, setCategories] = useState<Category[]>([]);
  const [tags, setTags] = useState<Tag[]>([]);
  const [deleteOpen, setDeleteOpen] = useState(false);
  const [postData, setPostData] = useState<PostData>({
    title: '',
    body: '',
    summary: '',
    featured_image: null,
    featured_image_alt: '',
    author: '',
    categories: [],
    tags: [],
    seo: {},
  });
  const [status, setStatus] = useState<'draft' | 'published'>('draft');
  const [hasUnpublishedChanges, setHasUnpublishedChanges] = useState(false);
  const [loading, setLoading] = useState(true);
  const [loadedAt, setLoadedAt] = useState(0);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // Spec 083: what the History tab just restored, said above the editor once it shows the restored content
  const [restored, setRestored] = useState<Restored | null>(null);
  // Spec 083, step 2: the item's schedule, shared by the Schedule card (which reads and changes it), the mark
  // and the button beside Publish, and the reminder after publishing by hand
  const sched = useEditorSchedule();

  // Spec 076: the version each save started from, the refusal of a stale one, and who else is here
  const POST_TEXT = [
    { key: 'title', label: 'Title' },
    { key: 'summary', label: 'Summary' },
    { key: 'body', label: 'Body' },
    { key: 'featured_image', label: 'Featured image' },
    { key: 'featured_image_alt', label: 'Featured image description' },
  ];
  const postText = (from: { title?: unknown; summary?: unknown; body?: unknown; featured_image?: unknown; featured_image_alt?: unknown }): Record<string, unknown> => ({
    title: from.title,
    summary: from.summary,
    body: from.body,
    featured_image: from.featured_image,
    featured_image_alt: from.featured_image_alt,
  });
  const guard = useEditorGuard({
    item: loading ? null : { type: 'post', slug },
    what: 'post',
    labels: () => POST_TEXT,
    mine: () => postText(postData),
    theirs: async () => postText(await cmsApi.getPost(slug)),
    saveMine: () => handleSave(postData),
    reload: fetchPost,
  });

  useEffect(() => {
    fetchPost();
    fetchAuthors();
    fetchCategories();
    fetchTags();
  }, [slug]);

  async function fetchPost() {
    setLoading(true);
    setError(null);
    try {
      const data = await cmsApi.getPost(slug);
      setPost(data);
      setPostData({
        title: data.title,
        body: data.body,
        summary: data.summary,
        featured_image: data.featured_image,
        featured_image_alt: data.featured_image_alt,
        author: data.author?.slug || '',
        categories: data.categories.map((c) => c.slug),
        tags: (data.tags ?? []).map((t) => t.slug),
        seo: data.seo_fields ?? {},
      });
      setStatus(data.status);
      // A draft saved earlier is still waiting: say so after a reload too
      setHasUnpublishedChanges(data.has_unpublished_changes === true);
      guard.loaded(data.version);
      // What was just read is the starting point for autosave, not a change
      setLoadedAt((n) => n + 1);
    } catch (err) {
      console.error('Failed to fetch post:', err);
      setError('Failed to load post.');
    } finally {
      setLoading(false);
    }
  }

  async function fetchAuthors() {
    try {
      const data = await cmsApi.listAuthors();
      setAuthors(data);
    } catch (err) {
      console.error('Failed to fetch authors:', err);
    }
  }

  async function fetchCategories() {
    try {
      const data = await cmsApi.listCategories();
      setCategories(data);
    } catch (err) {
      console.error('Failed to fetch categories:', err);
    }
  }

  async function fetchTags() {
    try {
      setTags(await cmsApi.listTags());
    } catch (err) {
      console.error('Failed to fetch tags:', err);
    }
  }

  async function handleDelete() {
    setSaving(true);
    try {
      await cmsApi.deletePost(slug);
      router.push('/content/posts');
    } catch (err) {
      console.error('Failed to delete:', err);
      setError('Failed to delete post.');
      setSaving(false);
    }
  }

  async function handleSave(dataToSave: PostData) {
    try {
      await guard.save((base_version) =>
        cmsApi.updatePost(slug, {
          status: 'draft',
          title: dataToSave.title,
          body: dataToSave.body,
          summary: dataToSave.summary,
          featured_image: dataToSave.featured_image || undefined,
          featured_image_alt: dataToSave.featured_image_alt,
          author: dataToSave.author || undefined,
          categories: dataToSave.categories,
          tags: dataToSave.tags,
          seo: cleanSeo(dataToSave.seo, post?.seo_fields ?? {}),
          base_version,
        })
      );
      if (status === 'published') setHasUnpublishedChanges(true);
    } catch (err) {
      console.error('Failed to save:', err);
      throw err;
    }
  }

  const autoSave = useAutoSave(postData, handleSave, {
    debounceMs: 3000,
    enabled: !loading && !guard.blocked,
    loadedKey: loadedAt,
  });

  async function handlePublish() {
    setSaving(true);
    try {
      await guard.save((base_version) =>
        cmsApi.updatePost(slug, {
          title: postData.title,
          body: postData.body,
          summary: postData.summary,
          featured_image: postData.featured_image || undefined,
          featured_image_alt: postData.featured_image_alt,
          author: postData.author || undefined,
          categories: postData.categories,
          tags: postData.tags,
          seo: cleanSeo(postData.seo, post?.seo_fields ?? {}),
          status: 'published',
          base_version,
        })
      );
      setStatus('published');
      // (A schedule that waits is easily forgotten once the item was published by hand)
      sched.remindIfWaiting();
      setHasUnpublishedChanges(false);
      await fetchPost();
    } catch (err) {
      // A newer version was saved meanwhile: the dialog is open, and nothing was published
      if (staleFrom(err)) return;
      console.error('Failed to publish:', err);
      setError('Failed to publish post.');
    } finally {
      setSaving(false);
    }
  }

  async function handleUnpublish() {
    setSaving(true);
    try {
      await guard.save((base_version) => cmsApi.updatePost(slug, { status: 'draft', base_version }));
      setStatus('draft');
      sched.remindIfWaiting();
      await fetchPost();
    } catch (err) {
      if (staleFrom(err)) return;
      console.error('Failed to unpublish:', err);
      setError('Failed to unpublish post.');
    } finally {
      setSaving(false);
    }
  }

  function handleChange<K extends keyof PostData>(key: K, value: PostData[K]) {
    setPostData((prev) => ({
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
        <div className="text-muted-foreground">Loading post...</div>
      </div>
    );
  }

  if (error || !post) {
    return (
      <div className="container mx-auto py-8">
        <Button
          variant="ghost"
          size="sm"
          onClick={() => router.push('/content/posts')}
          className="mb-4"
        >
          <ArrowLeft className="h-4 w-4 mr-2" />
          Back to Posts
        </Button>
        <div className="text-destructive">{error || 'Post not found'}</div>
      </div>
    );
  }

  return (
    <div className="container mx-auto py-8">
      <div className="mb-6">
        <Button
          variant="ghost"
          size="sm"
          onClick={() => router.push('/content/posts')}
          className="mb-4"
        >
          <ArrowLeft className="h-4 w-4 mr-2" />
          Back to Posts
        </Button>

        <div className="flex items-start justify-between">
          <div>
            <h1 className="text-2xl font-bold">{postData.title || slug}</h1>
            <div className="flex items-center gap-2 mt-1 text-sm text-muted-foreground">
              <span>Blog Post</span>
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
            <ReviewPanel item={{ type: 'post', slug }} fields={POST_NOTE_FIELDS} />
            <ExportItemButton selector={`post:${slug}`} />
            <CopyToEnvironment what={{ kind: 'post', slug }} title={slug} />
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
            <Button variant="destructive" onClick={() => setDeleteOpen(true)} disabled={saving || guard.readOnly}>
              <Trash2 className="h-4 w-4 mr-2" />
              Delete
            </Button>
          </div>
        </div>
      </div>

      <RestoredNotice restored={restored} what="post" onDismiss={() => setRestored(null)} />
      <StillScheduled item={{ type: 'post', slug }} what="post" status={status} sched={sched} />
      <EditorGuards guard={guard} />
      {hasUnpublishedChanges && status === 'published' && !guard.stale && (
        <UnpublishedChanges
          item={{ type: 'post', slug }}
          what="post"
          labels={POST_TEXT}
          mine={postText(postData)}
          loadLive={async () => {
            const response = await proxyFetch(`/api/cms/posts/${slug}/`, { credentials: 'include' });
            if (!response.ok) throw new Error('not live');
            return postText(((await response.json()) as { data: Record<string, unknown> }).data);
          }}
          savedAt={autoSave.lastSaved?.getTime()}
          disabled={saving || autoSave.status === 'saving' || guard.blocked}
          onDiscarded={fetchPost}
        />
      )}
      {/* Someone else is editing: the fields of both tabs can be read and not changed (the tabs themselves still open) */}
      <EditorTabs
        history={
          <EditorHistory
            item={{ type: 'post', slug }}
            what="post"
            schema={{ fields: POST_FIELDS }}
            status={status}
            guard={guard}
            saving={saving || autoSave.status === 'saving'}
            unsaved={autoSave.hasUnsavedChanges}
            failed={autoSave.status === 'error'}
            onRestored={async (result) => {
              setRestored(result);
              await fetchPost();
            }}
          />
        }
        seo={
          <ReadOnly when={guard.readOnly}>
          <SeoPanel
            value={postData.seo}
            onChange={(next) => handleChange('seo', next)}
            context={{
              title: postData.title,
              text: postData.body || postData.summary,
              url: post.seo?.url ?? null,
              siteName: post.seo?.open_graph.site_name ?? null,
              image: postData.featured_image,
              imageAlt: postData.featured_image_alt || null,
              resolved: post.seo,
              saved: post.seo_fields ?? {},
              shareCard: { type: 'post', slug },
              variables: { item: { title: postData.title, slug, summary: postData.summary }, site: { name: post.seo?.open_graph.site_name ?? null }, type: { name: 'Post' } },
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
                <div className="space-y-2">
                  <Label>Title</Label>
                  <Input
                    value={postData.title}
                    onChange={(e) => handleChange('title', e.target.value)}
                    placeholder="Post title"
                  />
                </div>

                <div className="space-y-2">
                  <Label>Summary</Label>
                  <textarea
                    value={postData.summary}
                    onChange={(e) => handleChange('summary', e.target.value)}
                    placeholder="Brief summary of the post..."
                    rows={3}
                    className="flex w-full rounded-md border border-input bg-background px-3 py-2 text-sm ring-offset-background placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
                  />
                </div>

                <WysiwygField
                  field={{
                    key: 'body',
                    name: 'Body',
                    type: 'wysiwyg',
                  }}
                  value={postData.body}
                  onChange={(value) => handleChange('body', value as string)}
                />
              </CardContent>
            </Card>

            <Card>
              <CardHeader>
                <CardTitle>Featured Image</CardTitle>
              </CardHeader>
              <CardContent className="space-y-4">
                <MediaField
                  field={{
                    key: 'featured_image',
                    name: 'Image',
                    type: 'media',
                  }}
                  value={postData.featured_image}
                  onChange={(value) => handleChange('featured_image', value as string | null)}
                />

                <div className="space-y-2">
                  <Label>Alt Text</Label>
                  <Input
                    value={postData.featured_image_alt}
                    onChange={(e) => handleChange('featured_image_alt', e.target.value)}
                    placeholder="Describe the image..."
                  />
                </div>
              </CardContent>
            </Card>
          </div>
          </ReadOnly>

          {/* Sidebar */}
          <div className="space-y-6">
            <ReadOnly when={guard.readOnly} className="min-w-0 space-y-6">
            {post && (
              <AccessCard
                value={post.access}
                onSave={async (access) => {
                  await cmsApi.updatePost(slug, { access });
                  setPost({ ...post, access });
                }}
              />
            )}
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

                {post.published && (
                  <div>
                    <Label className="text-sm text-muted-foreground">
                      Published
                    </Label>
                    <p className="text-sm">
                      {new Date(post.published).toLocaleDateString('en-US', {
                        month: 'short',
                        day: 'numeric',
                        year: 'numeric',
                      })}
                    </p>
                  </div>
                )}

                <div>
                  <Label className="text-sm text-muted-foreground">
                    Last updated
                  </Label>
                  <p className="text-sm">
                    {new Date(post.updated).toLocaleDateString('en-US', {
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
            <EditorSchedule item={{ type: 'post', slug }} what="post" status={status} sched={sched} />
            <EditorPreviewLinks item={{ type: 'post', slug }} what="post" />
            <ReadOnly when={guard.readOnly} className="min-w-0 space-y-6">
            <Card>
              <CardHeader>
                <CardTitle>Author</CardTitle>
              </CardHeader>
              <CardContent>
                <Select
                  value={postData.author || undefined}
                  onValueChange={(value) => handleChange('author', value)}
                >
                  <SelectTrigger aria-label="Author">
                    <SelectValue placeholder="Select an author" />
                  </SelectTrigger>
                  <SelectContent>
                    {authors.map((author) => (
                      <SelectItem key={author.slug} value={author.slug}>
                        {author.first_name} {author.last_name}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </CardContent>
            </Card>

            <Card>
              <CardHeader>
                <CardTitle>Category</CardTitle>
              </CardHeader>
              <CardContent>
                <Select
                  value={toSelectValue(postData.categories[0])}
                  onValueChange={(value) => {
                    const slug = fromSelectValue(value);
                    handleChange('categories', slug ? [slug] : []);
                  }}
                >
                  <SelectTrigger>
                    <SelectValue placeholder="Select a category" />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value={NONE}>Uncategorized</SelectItem>
                    {categories.map((cat) => (
                      <SelectItem key={cat.slug} value={cat.slug}>
                        {cat.name}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </CardContent>
            </Card>

            <Card>
              <CardHeader>
                <CardTitle>Tags</CardTitle>
              </CardHeader>
              <CardContent>
                <TagsInput value={postData.tags} onChange={(next) => handleChange('tags', next)} tags={tags} />
              </CardContent>
            </Card>

            {status === 'published' && post.url && (
              <Card>
                <CardContent className="pt-6">
                  <Button variant="outline" className="w-full" asChild>
                    <a href={post.url} target="_blank" rel="noopener noreferrer">
                      <ExternalLink className="h-4 w-4 mr-2" />
                      View Live
                    </a>
                  </Button>
                </CardContent>
              </Card>
            )}
            </ReadOnly>
          </div>
        </div>
      </EditorTabs>

      <DeleteConfirmDialog
        open={deleteOpen}
        onOpenChange={setDeleteOpen}
        onConfirm={handleDelete}
        title="Delete Post"
        description={`This deletes the post "${postData.title || slug}". Sites stop showing it, and its slug can be used again.`}
      >
        <TrashScheduleNote schedule={sched.schedule} />
      </DeleteConfirmDialog>
    </div>
  );
}
