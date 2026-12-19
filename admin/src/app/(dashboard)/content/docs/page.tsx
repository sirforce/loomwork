'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { AlertCircle, ArrowDown, ArrowUp, BookMarked, Lock, Pencil, Trash2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Badge } from '@/components/ui/badge';
import { proxyFetch } from '@/lib/proxy-fetch';
import { DOC_SLUG, labelProblem, possibleParents, siblings, siteAddress, slugFrom, versionActions, versionWords, type DocPageRow, type DocVersion, type DocWorkspace } from '@/lib/docs';

const API = '/api/cms/admin/docs';
const JSON_HEADERS = { 'Content-Type': 'application/json' };
const SELECT = 'h-11 rounded-md border border-input bg-background px-3 text-sm';

type Answer = { data?: unknown; message?: string; errors?: Record<string, string[]> };

export default function DocsPage() {
  const [workspaces, setWorkspaces] = useState<DocWorkspace[]>([]);
  const [key, setKey] = useState<string | null>(null);
  const [label, setLabel] = useState<string | null>(null);
  const [pages, setPages] = useState<DocPageRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [confirming, setConfirming] = useState<string | null>(null);
  // Forms
  const [newWorkspace, setNewWorkspace] = useState({ name: '', key: '' });
  const [newVersion, setNewVersion] = useState({ label: '', from: 'latest' });
  const [newPage, setNewPage] = useState({ title: '', slug: '', parent: '' });
  const [maintainers, setMaintainers] = useState('');

  const workspace = workspaces.find((w) => w.key === key) ?? null;
  const version = workspace?.versions.find((v) => v.label === label) ?? null;

  const answer = async (response: Response): Promise<Answer> => (await response.json().catch(() => ({}))) as Answer;
  const said = (got: Answer, fallback: string) => {
    const first = got.errors ? Object.values(got.errors)[0]?.[0] : undefined;
    return first ?? got.message ?? fallback;
  };

  const loadWorkspaces = useCallback(async (): Promise<DocWorkspace[]> => {
    const response = await proxyFetch(`${API}/`, { credentials: 'include' });
    if (!response.ok) {
      setError(response.status === 401 ? 'Your session has expired. Please sign in again.' : 'Could not load the documentation.');
      return [];
    }
    const list = ((await answer(response)).data as DocWorkspace[]) ?? [];
    setWorkspaces(list);
    return list;
  }, []);

  // The answer to an earlier choice must not land on a later one
  const asked = useRef(0);
  const loadPages = useCallback(async (workspaceKey: string, versionLabel: string) => {
    const mine = ++asked.current;
    const response = await proxyFetch(`${API}/${workspaceKey}/versions/${encodeURIComponent(versionLabel)}/pages/`, { credentials: 'include' });
    const list = response.ok ? (((await answer(response)).data as { pages: DocPageRow[] }).pages ?? []) : [];
    if (mine === asked.current) setPages(list);
  }, []);

  useEffect(() => {
    let alive = true;
    void (async () => {
      try {
        const list = await loadWorkspaces();
        if (!alive || !list[0]) return;
        setKey(list[0].key);
        setMaintainers((list[0].maintainers ?? []).join(', '));
        const first = list[0].versions[0];
        if (first) {
          setLabel(first.label);
          await loadPages(list[0].key, first.label);
        }
      } catch {
        if (alive) setError('Could not load the documentation.');
      } finally {
        if (alive) setLoading(false);
      }
    })();
    return () => {
      alive = false;
    };
  }, [loadWorkspaces, loadPages]);

  function choose(nextKey: string, nextLabel?: string | null, list: DocWorkspace[] = workspaces) {
    const next = list.find((w) => w.key === nextKey);
    setKey(nextKey);
    setMaintainers((next?.maintainers ?? []).join(', '));
    const chosen = nextLabel && next?.versions.some((v) => v.label === nextLabel) ? nextLabel : (next?.versions[0]?.label ?? null);
    setLabel(chosen);
    setPages([]);
    setConfirming(null);
    if (chosen) void loadPages(nextKey, chosen);
  }

  /** One change through the API, then the lists again */
  async function act(name: string, method: 'POST' | 'PATCH' | 'DELETE', path: string, body: object | undefined, done: string, then?: { key?: string | null; label?: string | null }): Promise<boolean> {
    setBusy(name);
    setError(null);
    setNotice(null);
    try {
      const response = await proxyFetch(`${API}/${path}`, { method, credentials: 'include', ...(body && { headers: JSON_HEADERS, body: JSON.stringify(body) }) });
      const got = await answer(response);
      if (!response.ok) {
        setError(said(got, 'That did not work. Nothing was changed.'));
        return false;
      }
      const list = await loadWorkspaces();
      const nextKey = then && 'key' in then ? then.key : key;
      if (nextKey && list.some((w) => w.key === nextKey)) choose(nextKey, then?.label ?? label, list);
      else if (list[0]) choose(list[0].key, null, list);
      else {
        setKey(null);
        setLabel(null);
        setPages([]);
      }
      setNotice(done);
      setConfirming(null);
      return true;
    } catch {
      setError('That did not work. Nothing was changed.');
      return false;
    } finally {
      setBusy(null);
    }
  }

  const versionPath = (v: DocVersion) => `${key}/versions/${encodeURIComponent(v.label)}/`;
  const pagePath = (p: DocPageRow) => `${key}/versions/${encodeURIComponent(label ?? '')}/pages/${p.slug}/`;

  async function createWorkspace(e: React.FormEvent) {
    e.preventDefault();
    const wanted = newWorkspace.key || slugFrom(newWorkspace.name);
    if (!newWorkspace.name.trim() || !DOC_SLUG.test(wanted)) return setError('Give the workspace a name, and a key of lowercase letters, digits and dashes.');
    if (await act('workspace', 'POST', '', { name: newWorkspace.name.trim(), key: wanted }, `Workspace "${newWorkspace.name.trim()}" was created.`, { key: wanted })) setNewWorkspace({ name: '', key: '' });
  }

  async function createVersion(e: React.FormEvent) {
    e.preventDefault();
    if (!workspace) return;
    const wanted = newVersion.label.trim();
    const problem = labelProblem(wanted, workspace.versions.map((v) => v.label));
    if (problem) return setError(problem);
    const from = newVersion.from === '' ? null : newVersion.from;
    const copying = from !== null && workspace.versions.length > 0;
    if (await act('version', 'POST', `${workspace.key}/versions/`, { label: wanted, copy_from: copying ? from : null }, copying ? `Version ${wanted} was created as a draft, with a copy of the pages.` : `Version ${wanted} was created as a draft.`, { label: wanted })) {
      setNewVersion({ label: '', from: 'latest' });
    }
  }

  async function createPage(e: React.FormEvent) {
    e.preventDefault();
    if (!workspace || !version) return;
    const title = newPage.title.trim();
    const slug = newPage.slug || slugFrom(title);
    if (!title || !DOC_SLUG.test(slug)) return setError('Give the page a title, and a slug of lowercase letters, digits and dashes.');
    if (await act('page', 'POST', `${workspace.key}/versions/${encodeURIComponent(version.label)}/pages/`, { title, slug, body: '', ...(newPage.parent && { parent: newPage.parent }) }, `"${title}" was added as a draft.`)) {
      setNewPage({ title: '', slug: '', parent: newPage.parent });
    }
  }

  /** Swap a page with the one before or after it under the same parent */
  async function move(page: DocPageRow, by: -1 | 1) {
    const among = siblings(pages, page);
    const other = among[among.indexOf(page) + by];
    if (!other) return;
    // Orders are made distinct first: pages added at different times can share one
    const order = among.map((p) => p.id);
    const at = order.indexOf(page.id);
    [order[at], order[at + by]] = [order[at + by]!, order[at]!];
    setBusy(`move:${page.id}`);
    setError(null);
    try {
      for (const [index, id] of order.entries()) {
        const row = among.find((p) => p.id === id)!;
        if (row.order === index) continue;
        const response = await proxyFetch(`${API}/${pagePath(row)}`, { method: 'PATCH', credentials: 'include', headers: JSON_HEADERS, body: JSON.stringify({ order: index }) });
        if (!response.ok) {
          setError(said(await answer(response), 'The page could not be moved.'));
          break;
        }
      }
      if (key && label) await loadPages(key, label);
    } finally {
      setBusy(null);
    }
  }

  /** Pages whose newest text is not what the site shows: drafts, and published pages with a newer draft */
  const waiting = pages.filter((p) => p.status === 'draft' || p.has_unpublished_changes);
  const editable = version !== null && version.status !== 'archived';

  /** Publish every waiting page, one request each (the same request as publishing one) */
  async function publishAll() {
    if (!key || !label) return;
    setBusy('publish-all');
    setError(null);
    setNotice(null);
    let done = 0;
    try {
      for (const row of waiting) {
        const response = await proxyFetch(`${API}/${pagePath(row)}`, { method: 'PATCH', credentials: 'include', headers: JSON_HEADERS, body: JSON.stringify({ status: 'published' }) });
        if (!response.ok) {
          setError(`"${row.title}" was not published: ${said(await answer(response), 'it was refused')}`);
          break;
        }
        done++;
      }
      await loadPages(key, label);
      setNotice(`${done.toLocaleString('en-US')} ${done === 1 ? 'page was' : 'pages were'} published.`);
    } finally {
      setBusy(null);
    }
  }

  if (loading) return <div className="container mx-auto py-8 text-muted-foreground">Loading…</div>;

  return (
    <div className="container mx-auto max-w-5xl space-y-6 py-8">
      <div>
        <h1 className="flex items-center gap-2 text-2xl font-bold">
          <BookMarked className="h-6 w-6" aria-hidden /> Docs
        </h1>
        <p className="mt-1 text-muted-foreground">
          Documentation in versions. Each workspace has versions, one of them the latest; each version has its own tree of pages. A new version starts as a copy of another, as drafts.
        </p>
      </div>

      {error && (
        <div role="alert" className="flex items-start gap-2 rounded-md border border-destructive/50 bg-destructive/10 p-3 text-sm text-destructive">
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden />
          <span>{error}</span>
        </div>
      )}
      {notice && !error && (
        <div role="status" className="rounded-md border bg-muted/50 p-3 text-sm">
          {notice}
        </div>
      )}

      {workspaces.length > 0 && (
        <div className="flex flex-wrap items-end gap-4">
          <div>
            <Label htmlFor="docs-workspace">Workspace</Label>
            <select id="docs-workspace" className={`${SELECT} mt-1 block`} value={key ?? ''} onChange={(e) => choose(e.target.value)}>
              {workspaces.map((w) => (
                <option key={w.key} value={w.key}>
                  {w.name}
                </option>
              ))}
            </select>
          </div>
          {workspace && workspace.versions.length > 0 && (
            <div>
              <Label htmlFor="docs-version">Version</Label>
              <select id="docs-version" className={`${SELECT} mt-1 block`} value={label ?? ''} onChange={(e) => choose(workspace.key, e.target.value)}>
                {workspace.versions.map((v) => (
                  <option key={v.label} value={v.label}>
                    {v.label}
                    {v.is_latest ? ' (latest)' : v.status !== 'published' ? ` (${v.status})` : ''}
                  </option>
                ))}
              </select>
            </div>
          )}
        </div>
      )}

      {workspace && version && (
        <Card>
          <CardHeader>
            <CardTitle className="flex flex-wrap items-center gap-2">
              Version {version.label}
              <Badge variant={version.is_latest ? 'default' : 'secondary'}>{version.is_latest ? 'Latest' : version.status === 'published' ? 'Published' : version.status === 'draft' ? 'Draft' : 'Archived'}</Badge>
            </CardTitle>
            <CardDescription>
              {versionWords(version)}. Pages live at <code>{siteAddress(workspace.url_pattern, workspace.key, version.label, '…')}</code>
              {version.is_latest && (
                <>
                  {' '}
                  and at <code>{siteAddress(workspace.url_pattern, workspace.key, 'latest', '…')}</code>
                </>
              )}
              .
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="flex flex-wrap gap-2">
              {versionActions(version).map((action) => {
                const path = versionPath(version);
                if (action === 'publish') return <Button key={action} className="min-h-11" disabled={busy !== null} onClick={() => void act('publish', 'PATCH', path, { status: 'published' }, `${workspace.latest ? `Version ${version.label} is published. ${workspace.latest} is still the latest.` : `Version ${version.label} is published, and is the latest.`}${waiting.length ? ` ${waiting.length.toLocaleString('en-US')} of its pages ${waiting.length === 1 ? 'is' : 'are'} still to be published.` : ''}`)}>Publish version</Button>;
                if (action === 'make_latest') return <Button key={action} className="min-h-11" disabled={busy !== null} onClick={() => void act('latest', 'POST', `${path}make-latest/`, undefined, `Version ${version.label} is now the latest.`)}>Make latest</Button>;
                if (action === 'indexable') return <Button key={action} variant="outline" className="min-h-11" disabled={busy !== null} onClick={() => void act('indexable', 'PATCH', path, { indexable: !version.indexable }, version.indexable ? 'Search engines are asked not to index this version.' : 'Search engines may index this version.')}>{version.indexable ? 'Hide from search engines' : 'Open to search engines'}</Button>;
                if (action === 'archive') return <Button key={action} variant="outline" className="min-h-11" disabled={busy !== null} onClick={() => void act('archive', 'PATCH', path, { status: 'archived' }, `Version ${version.label} is archived.`)}>Archive</Button>;
                if (action === 'unpublish' || action === 'restore') return <Button key={action} variant="outline" className="min-h-11" disabled={busy !== null} onClick={() => void act('draft', 'PATCH', path, { status: 'draft' }, `Version ${version.label} is a draft again.`)}>Back to draft</Button>;
                return confirming === `version:${version.label}` ? (
                  <span key={action} className="flex flex-wrap items-center gap-2 text-sm">
                    Delete version {version.label}? Its {pages.length.toLocaleString('en-US')} {pages.length === 1 ? 'page goes' : 'pages go'} to the trash.
                    <Button variant="destructive" className="min-h-11" disabled={busy !== null} onClick={() => void act('delete-version', 'DELETE', path, undefined, `Version ${version.label} was deleted.`, { label: null })}>Delete version</Button>
                    <Button variant="outline" className="min-h-11" onClick={() => setConfirming(null)}>Cancel</Button>
                  </span>
                ) : (
                  <Button key={action} variant="outline" className="min-h-11" disabled={busy !== null} onClick={() => setConfirming(`version:${version.label}`)}>Delete version…</Button>
                );
              })}
              {version.is_latest && <p className="text-sm text-muted-foreground">To archive or unpublish this version, make another version the latest first.</p>}
              {version.status === 'archived' && <p className="text-sm text-muted-foreground">An archived version&apos;s pages cannot be changed. Set it back to draft first.</p>}
            </div>

            {editable && waiting.length > 0 && (
              <div className="flex flex-wrap items-center gap-3 rounded-md border bg-muted/50 p-3 text-sm" data-testid="docs-waiting">
                <span>
                  {waiting.length.toLocaleString('en-US')} of {pages.length.toLocaleString('en-US')} {pages.length === 1 ? 'page' : 'pages'} {waiting.length === 1 ? 'has' : 'have'} text that is not published.
                  {version.status === 'published' ? ' The site shows only what is published.' : ''}
                </span>
                <Button variant="outline" className="min-h-11" disabled={busy !== null} onClick={() => void publishAll()}>
                  Publish {waiting.length === 1 ? 'it' : `all ${waiting.length.toLocaleString('en-US')}`}
                </Button>
              </div>
            )}

            {pages.length === 0 ? (
              <p className="text-sm text-muted-foreground">This version has no pages yet.</p>
            ) : (
              <ul className="divide-y rounded-md border" aria-label={`Pages of version ${version.label}`}>
                {pages.map((page) => {
                  const among = siblings(pages, page);
                  const at = among.indexOf(page);
                  return (
                    <li key={page.id} className="flex flex-wrap items-center justify-between gap-2 p-2" style={{ paddingLeft: `${0.5 + page.depth * 1.5}rem` }}>
                      <div className="min-w-0">
                        <Link href={`/content/pages/*/${page.page_slug}`} className="font-medium underline-offset-4 hover:underline">
                          {page.title}
                        </Link>
                        <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
                          <code>{page.path}</code>
                          <Badge variant={page.status === 'published' ? 'default' : 'secondary'}>{page.status === 'published' ? (page.has_unpublished_changes ? 'Published, with a newer draft' : 'Published') : 'Draft'}</Badge>
                          {page.access.mode === 'restricted' && (
                            <span className="inline-flex items-center gap-1">
                              <Lock className="h-3 w-3" aria-hidden /> Members only
                            </span>
                          )}
                        </div>
                      </div>
                      <div className="flex items-center gap-1">
                        {confirming === `page:${page.id}` ? (
                          <>
                            <span className="text-sm">Move to the trash?</span>
                            <Button variant="destructive" className="min-h-11" disabled={busy !== null} onClick={() => void act('delete-page', 'DELETE', pagePath(page), undefined, `"${page.title}" was moved to the trash.`)}>Delete</Button>
                            <Button variant="outline" className="min-h-11" onClick={() => setConfirming(null)}>Cancel</Button>
                          </>
                        ) : !editable ? null : (
                          <>
                            {(page.status === 'draft' || page.has_unpublished_changes) && (
                              <Button variant="outline" className="min-h-11" aria-label={`Publish ${page.title}`} disabled={busy !== null} onClick={() => void act('publish-page', 'PATCH', pagePath(page), { status: 'published' }, `"${page.title}" was published.`)}>Publish</Button>
                            )}
                            <Button variant="ghost" size="icon" className="h-11 w-11" aria-label={`Move ${page.title} up`} disabled={busy !== null || at === 0} onClick={() => void move(page, -1)}><ArrowUp className="h-4 w-4" /></Button>
                            <Button variant="ghost" size="icon" className="h-11 w-11" aria-label={`Move ${page.title} down`} disabled={busy !== null || at === among.length - 1} onClick={() => void move(page, 1)}><ArrowDown className="h-4 w-4" /></Button>
                            <select aria-label={`Parent of ${page.title}`} className={SELECT} value={page.parent ?? ''} disabled={busy !== null} onChange={(e) => void act('parent', 'PATCH', pagePath(page), { parent: e.target.value || null }, `"${page.title}" was moved.`)}>
                              <option value="">Top level</option>
                              {possibleParents(pages, page).map((p) => (
                                <option key={p.id} value={p.slug}>
                                  Under {p.path}
                                </option>
                              ))}
                            </select>
                            <Button asChild variant="ghost" size="icon" className="h-11 w-11">
                              <Link href={`/content/pages/*/${page.page_slug}`} aria-label={`Edit ${page.title}`}><Pencil className="h-4 w-4" /></Link>
                            </Button>
                            <Button variant="ghost" size="icon" className="h-11 w-11" aria-label={`Delete ${page.title}`} disabled={busy !== null} onClick={() => setConfirming(`page:${page.id}`)}><Trash2 className="h-4 w-4" /></Button>
                          </>
                        )}
                      </div>
                    </li>
                  );
                })}
              </ul>
            )}

            {editable && (
              <form onSubmit={(e) => void createPage(e)} className="flex flex-wrap items-end gap-3 border-t pt-4" aria-label="Add a page">
                <div>
                  <Label htmlFor="doc-page-title">New page</Label>
                  <Input id="doc-page-title" className="mt-1 h-11 w-64" maxLength={255} placeholder="Title" value={newPage.title} onChange={(e) => setNewPage({ ...newPage, title: e.target.value })} />
                </div>
                <div>
                  <Label htmlFor="doc-page-slug">Slug</Label>
                  <Input id="doc-page-slug" className="mt-1 h-11 w-48" maxLength={100} placeholder={slugFrom(newPage.title) || 'from the title'} value={newPage.slug} onChange={(e) => setNewPage({ ...newPage, slug: e.target.value })} />
                </div>
                <div>
                  <Label htmlFor="doc-page-parent">Under</Label>
                  <select id="doc-page-parent" className={`${SELECT} mt-1 block`} value={newPage.parent} onChange={(e) => setNewPage({ ...newPage, parent: e.target.value })}>
                    <option value="">Top level</option>
                    {pages.map((p) => (
                      <option key={p.id} value={p.slug}>
                        {p.path}
                      </option>
                    ))}
                  </select>
                </div>
                <Button type="submit" className="min-h-11" disabled={busy !== null}>Add page</Button>
              </form>
            )}
          </CardContent>
        </Card>
      )}

      {workspace && (
        <Card>
          <CardHeader>
            <CardTitle>New version of {workspace.name}</CardTitle>
            <CardDescription>It starts as a draft: nothing changes on the site until you publish it and make it the latest. Versions are managed by the workspace&apos;s maintainers and by Admins.</CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            <form onSubmit={(e) => void createVersion(e)} className="flex flex-wrap items-end gap-3" aria-label="New version">
              <div>
                <Label htmlFor="doc-version-label">Label</Label>
                <Input id="doc-version-label" className="mt-1 h-11 w-40" maxLength={40} placeholder="2.0" value={newVersion.label} onChange={(e) => setNewVersion({ ...newVersion, label: e.target.value })} />
              </div>
              {workspace.versions.length > 0 && (
                <div>
                  <Label htmlFor="doc-version-from">Start from</Label>
                  <select id="doc-version-from" className={`${SELECT} mt-1 block`} value={newVersion.from} onChange={(e) => setNewVersion({ ...newVersion, from: e.target.value })}>
                    {workspace.latest && <option value="latest">A copy of the latest ({workspace.latest})</option>}
                    {workspace.versions.filter((v) => v.label !== workspace.latest).map((v) => (
                      <option key={v.label} value={v.label}>
                        A copy of {v.label}
                      </option>
                    ))}
                    <option value="">No pages</option>
                  </select>
                </div>
              )}
              <Button type="submit" className="min-h-11" disabled={busy !== null}>Create version</Button>
            </form>

            <form
              onSubmit={(e) => {
                e.preventDefault();
                const list = maintainers.split(/[\s,;]+/).map((m) => m.trim()).filter(Boolean);
                void act('maintainers', 'PATCH', `${workspace.key}/`, { maintainers: list }, list.length ? 'The maintainers were saved.' : 'This workspace has no maintainers now: Admins manage its versions.');
              }}
              className="flex flex-wrap items-end gap-3 border-t pt-4"
              aria-label="Who maintains this workspace"
            >
              <div className="min-w-0 flex-1">
                <Label htmlFor="doc-maintainers">Maintainers</Label>
                <Input id="doc-maintainers" type="text" inputMode="email" className="mt-1 h-11" placeholder="ada@example.com, lin@example.com" value={maintainers} onChange={(e) => setMaintainers(e.target.value)} />
                <p className="mt-1 text-xs text-muted-foreground">Editors who may create, publish and switch versions here. Email addresses of members of this environment. Only Admins can change this list.</p>
              </div>
              <Button type="submit" variant="outline" className="min-h-11" disabled={busy !== null}>Save maintainers</Button>
            </form>

            {workspace.versions.length === 0 &&
              (confirming === `workspace:${workspace.key}` ? (
                <div className="flex flex-wrap items-center gap-2 border-t pt-4 text-sm">
                  Delete the workspace &quot;{workspace.name}&quot;?
                  <Button variant="destructive" className="min-h-11" disabled={busy !== null} onClick={() => void act('delete-workspace', 'DELETE', `${workspace.key}/`, undefined, `Workspace "${workspace.name}" was deleted.`, { key: null })}>Delete workspace</Button>
                  <Button variant="outline" className="min-h-11" onClick={() => setConfirming(null)}>Cancel</Button>
                </div>
              ) : (
                <div className="border-t pt-4">
                  <Button variant="outline" className="min-h-11" onClick={() => setConfirming(`workspace:${workspace.key}`)}>Delete this workspace…</Button>
                </div>
              ))}
          </CardContent>
        </Card>
      )}

      <Card>
        <CardHeader>
          <CardTitle>{workspaces.length === 0 ? 'Start your documentation' : 'New workspace'}</CardTitle>
          <CardDescription>A workspace is one set of documentation, such as a product&apos;s manual or an API reference. Only Admins can create one.</CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          <form onSubmit={(e) => void createWorkspace(e)} className="flex flex-wrap items-end gap-3" aria-label="New workspace">
            <div>
              <Label htmlFor="doc-workspace-name">Name</Label>
              <Input id="doc-workspace-name" className="mt-1 h-11 w-64" maxLength={100} placeholder="API docs" value={newWorkspace.name} onChange={(e) => setNewWorkspace({ ...newWorkspace, name: e.target.value })} />
            </div>
            <div>
              <Label htmlFor="doc-workspace-key">Key</Label>
              <Input id="doc-workspace-key" className="mt-1 h-11 w-48" maxLength={60} placeholder={slugFrom(newWorkspace.name) || 'from the name'} value={newWorkspace.key} onChange={(e) => setNewWorkspace({ ...newWorkspace, key: e.target.value })} />
            </div>
            <Button type="submit" className="min-h-11" disabled={busy !== null}>Create workspace</Button>
          </form>
          <div className="border-t pt-4">
            <p className="text-sm text-muted-foreground">Want pages reviewed before they go live? This adds a two-stage review (content, then technical) to this environment&apos;s workflows. Send a page for review from its editor.</p>
            <Button variant="outline" className="mt-2 min-h-11" disabled={busy !== null} onClick={() => void act('workflow', 'POST', 'review-workflow/', undefined, 'The documentation review workflow is installed.')}>Install the documentation review</Button>
          </div>
        </CardContent>
      </Card>
    </div>
  );
}
