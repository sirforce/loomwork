'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { AlertCircle, FileInput, Trash2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Label } from '@/components/ui/label';
import { Badge } from '@/components/ui/badge';
import { proxyFetch } from '@/lib/proxy-fetch';
import { STATUS_WORDS, fileProblem, fileSize, notes, willImport, type ContentImport, type ImportItem } from '@/lib/content-import';

const API = '/api/cms/admin/imports';
const JSON_HEADERS = { 'Content-Type': 'application/json' };
const when = (iso: string) => new Date(iso).toLocaleString('en-US', { dateStyle: 'medium', timeStyle: 'short' });

interface ExistingAuthor {
  slug: string;
  first_name: string;
  last_name: string;
}

export default function ImportPage() {
  const [imports, setImports] = useState<ContentImport[]>([]);
  const [current, setCurrent] = useState<ContentImport | null>(null);
  const [items, setItems] = useState<ImportItem[]>([]);
  const [authors, setAuthors] = useState<ExistingAuthor[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  // Choices for the import that is ready
  const [keepStatus, setKeepStatus] = useState(false);
  const [withMedia, setWithMedia] = useState(true);
  const [withRedirects, setWithRedirects] = useState(true);
  const [mapping, setMapping] = useState<Record<string, string>>({});
  const fileInput = useRef<HTMLInputElement>(null);

  const answer = async (response: Response): Promise<{ data?: unknown; message?: string }> => (await response.json().catch(() => ({}))) as { data?: unknown; message?: string };

  const loadList = useCallback(async () => {
    const response = await proxyFetch(`${API}/?page_size=20`, { credentials: 'include' });
    if (!response.ok) {
      setError(response.status === 403 ? 'Only Admins and Owners can import content.' : response.status === 401 ? 'Your session has expired. Please sign in again.' : 'Could not load imports.');
      return;
    }
    setImports(((await answer(response)).data as ContentImport[]) ?? []);
  }, []);

  const loadItems = useCallback(async (id: string) => {
    const all: ImportItem[] = [];
    for (const status of ['failed', 'skipped']) {
      const response = await proxyFetch(`${API}/${id}/items/?status=${status}&page_size=100`, { credentials: 'include' });
      if (response.ok) all.push(...(((await answer(response)).data as ImportItem[]) ?? []));
    }
    setItems(all);
  }, []);

  useEffect(() => {
    let alive = true;
    void (async () => {
      try {
        await loadList();
        const response = await proxyFetch('/api/cms/authors/', { credentials: 'include' });
        if (alive && response.ok) setAuthors(((await answer(response)).data as ExistingAuthor[]) ?? []);
      } catch {
        if (alive) setError('Could not load imports.');
      } finally {
        if (alive) setLoading(false);
      }
    })();
    return () => {
      alive = false;
    };
  }, [loadList]);

  // While an import waits or runs, ask how far it is
  const running = current?.status === 'queued' || current?.status === 'running';
  const currentId = current?.id;
  useEffect(() => {
    if (!running || !currentId) return;
    const timer = setInterval(() => {
      void (async () => {
        const response = await proxyFetch(`${API}/${currentId}/`, { credentials: 'include' });
        if (!response.ok) return;
        const next = (await answer(response)).data as ContentImport;
        setCurrent(next);
        if (next.status !== 'queued' && next.status !== 'running') {
          await loadItems(next.id);
          await loadList();
        }
      })();
    }, 2000);
    return () => clearInterval(timer);
  }, [running, currentId, loadItems, loadList]);

  function show(next: ContentImport) {
    setCurrent(next);
    setItems([]);
    setKeepStatus(false);
    setWithMedia(true);
    setWithRedirects(true);
    // Start from who the report would match each author to
    setMapping(Object.fromEntries(next.report.authors.filter((a) => a.match).map((a) => [a.login, a.match!.slug])));
    if (next.status !== 'ready') void loadItems(next.id);
  }

  async function upload(file: File) {
    const problem = fileProblem(file);
    if (problem) return setError(problem);
    setBusy('upload');
    setError(null);
    try {
      const response = await proxyFetch(`${API}/blog/?filename=${encodeURIComponent(file.name.slice(0, 200))}`, { method: 'POST', credentials: 'include', headers: { 'Content-Type': 'application/xml' }, body: file });
      const got = await answer(response);
      if (!response.ok || !got.data) return setError(got.message ?? 'The file could not be read. Nothing was changed.');
      show(got.data as ContentImport);
      await loadList();
    } catch {
      setError('The file could not be sent. Nothing was changed.');
    } finally {
      setBusy(null);
      if (fileInput.current) fileInput.current.value = '';
    }
  }

  async function act(name: string, method: 'POST' | 'DELETE', path: string, body?: object) {
    setBusy(name);
    setError(null);
    try {
      const response = await proxyFetch(`${API}/${path}`, { method, credentials: 'include', ...(body && { headers: JSON_HEADERS, body: JSON.stringify(body) }) });
      const got = await answer(response);
      if (!response.ok) return setError(got.message ?? 'That did not work. Nothing was changed.');
      if (method === 'DELETE') setCurrent(null);
      else if (got.data) setCurrent(got.data as ContentImport);
      await loadList();
    } catch {
      setError('That did not work. Nothing was changed.');
    } finally {
      setBusy(null);
    }
  }

  const report = current?.report;

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold">Import</h1>
        <p className="text-muted-foreground max-w-2xl">
          Bring a site in from a blog export file: the XML file a blog&apos;s own &ldquo;export&rdquo; tool writes. You see what would happen first; nothing is changed until you start the import.
        </p>
      </div>

      {error && (
        <div className="flex items-start gap-2 rounded-md border border-destructive/50 bg-destructive/10 p-3 text-sm text-destructive" role="alert">
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
          <span>{error}</span>
        </div>
      )}

      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <FileInput className="h-5 w-5" aria-hidden="true" />
            Blog export file
          </CardTitle>
          <CardDescription>An .xml file up to 100 MB. It is read and not kept.</CardDescription>
        </CardHeader>
        <CardContent>
          <Label htmlFor="export-file" className="sr-only">Export file</Label>
          <input
            id="export-file"
            ref={fileInput}
            type="file"
            accept=".xml,application/xml,text/xml"
            className="block min-h-11 w-full text-sm file:mr-3 file:min-h-11 file:rounded-md file:border file:bg-background file:px-3 file:text-sm"
            disabled={busy !== null}
            onChange={(e) => {
              const file = e.target.files?.[0];
              if (file) void upload(file);
            }}
          />
          {busy === 'upload' && <p className="mt-2 text-sm text-muted-foreground" role="status">Reading the file…</p>}
        </CardContent>
      </Card>

      {current && report && (
        <Card data-testid="import-current">
          <CardHeader>
            <CardTitle className="flex flex-wrap items-center gap-2">
              {report.site.title || report.site.host}
              <Badge variant={current.status === 'completed' ? 'default' : 'secondary'}>{STATUS_WORDS[current.status]}</Badge>
            </CardTitle>
            <CardDescription>
              From {report.site.host}
              {current.file_name ? ` · ${current.file_name}` : ''} · {fileSize(current.file_bytes)}
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-5 text-sm">
            <div>
              <h3 className="font-medium">What is in it</h3>
              <p>{willImport(report).join(', ') || 'Nothing that can be imported.'}</p>
              {notes(report).length > 0 && (
                <ul className="mt-2 list-disc space-y-1 pl-5 text-muted-foreground">
                  {notes(report).map((line) => (
                    <li key={line}>{line}</li>
                  ))}
                </ul>
              )}
            </div>

            {report.slug_conflicts.count > 0 && (
              <div>
                <h3 className="font-medium">Addresses already in use here ({report.slug_conflicts.count.toLocaleString('en-US')})</h3>
                <ul className="mt-1 space-y-1 text-muted-foreground">
                  {report.slug_conflicts.first.slice(0, 20).map((c) => (
                    <li key={`${c.type}:${c.becomes}`}>
                      {c.title}: <code>{c.slug}</code> is taken, so it becomes <code>{c.becomes}</code>
                    </li>
                  ))}
                </ul>
              </div>
            )}

            {report.redirects.first.length > 0 && (
              <details>
                <summary className="min-h-11 cursor-pointer font-medium">Redirects that will be made ({report.redirects.to_create.toLocaleString('en-US')})</summary>
                <ul className="mt-1 space-y-1 text-muted-foreground">
                  {report.redirects.first.slice(0, 50).map((r) => (
                    <li key={r.from}>
                      <code>{r.from}</code> → <code>{r.to}</code>
                    </li>
                  ))}
                </ul>
              </details>
            )}

            {report.problems.count > 0 && (
              <div>
                <h3 className="font-medium">Cannot be imported ({report.problems.count.toLocaleString('en-US')})</h3>
                <ul className="mt-1 space-y-1 text-muted-foreground">
                  {report.problems.first.slice(0, 20).map((p) => (
                    <li key={`${p.type}:${p.source_id}`}>
                      {p.title}: {p.reason}
                    </li>
                  ))}
                </ul>
              </div>
            )}

            {current.status === 'ready' && (
              <>
                {report.authors.length > 0 && (
                  <fieldset className="space-y-2">
                    <legend className="font-medium">Authors</legend>
                    {report.authors.map((a) => (
                      <div key={a.login} className="flex flex-wrap items-center gap-2">
                        <Label htmlFor={`author-${a.login}`} className="min-w-40 font-normal">
                          {a.name} <span className="text-muted-foreground">({a.posts.toLocaleString('en-US')})</span>
                        </Label>
                        <select
                          id={`author-${a.login}`}
                          className="min-h-11 rounded-md border bg-background px-3 text-sm"
                          value={mapping[a.login] ?? ''}
                          onChange={(e) => setMapping((m) => ({ ...m, [a.login]: e.target.value }))}
                        >
                          <option value="">Add as a new author</option>
                          {authors.map((existing) => (
                            <option key={existing.slug} value={existing.slug}>
                              Use {existing.first_name} {existing.last_name}
                            </option>
                          ))}
                        </select>
                      </div>
                    ))}
                  </fieldset>
                )}

                <fieldset className="space-y-1">
                  <legend className="font-medium">How</legend>
                  <label className="flex min-h-11 items-center gap-3">
                    <input type="checkbox" className="h-4 w-4" checked={keepStatus} onChange={(e) => setKeepStatus(e.target.checked)} />
                    <span>Publish what was published on the old site, with its original dates (otherwise everything arrives as a draft)</span>
                  </label>
                  <label className="flex min-h-11 items-center gap-3">
                    <input type="checkbox" className="h-4 w-4" checked={withMedia} onChange={(e) => setWithMedia(e.target.checked)} />
                    <span>Fetch images and files from {report.site.host}</span>
                  </label>
                  <label className="flex min-h-11 items-center gap-3">
                    <input type="checkbox" className="h-4 w-4" checked={withRedirects} onChange={(e) => setWithRedirects(e.target.checked)} />
                    <span>Redirect old addresses to the new ones</span>
                  </label>
                </fieldset>
              </>
            )}

            {current.status !== 'ready' && (
              <div className="space-y-2" aria-live="polite">
                <div className="h-2 w-full overflow-hidden rounded bg-muted" role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={current.progress.percent} aria-label="Import progress">
                  <div className="h-full bg-primary transition-all" style={{ width: `${current.progress.percent}%` }} />
                </div>
                <p>
                  {current.progress.processed.toLocaleString('en-US')} of {current.progress.total.toLocaleString('en-US')}: {current.progress.created.toLocaleString('en-US')} added, {current.progress.updated.toLocaleString('en-US')} updated or matched,{' '}
                  {current.progress.skipped.toLocaleString('en-US')} skipped, {current.progress.failed.toLocaleString('en-US')} failed, {current.progress.redirects.toLocaleString('en-US')} redirects
                </p>
                {current.error && <p className="text-destructive">{current.error}</p>}
                {current.status === 'cancelled' && <p className="text-muted-foreground">What was imported before you cancelled is still there. Starting again carries on with the rest.</p>}
              </div>
            )}

            {items.length > 0 && (
              <div>
                <h3 className="font-medium">Skipped and failed</h3>
                <ul className="mt-1 space-y-1">
                  {items.map((item) => (
                    <li key={item.id}>
                      <Badge variant={item.status === 'failed' ? 'destructive' : 'secondary'}>{item.status}</Badge> {item.kind}: {item.title ?? item.source_id}
                      {item.message ? <span className="text-muted-foreground"> · {item.message}</span> : null}
                    </li>
                  ))}
                </ul>
              </div>
            )}

            <div className="flex flex-wrap gap-2">
              {(current.status === 'ready' || current.status === 'cancelled' || (current.status === 'failed' && current.progress.total > 0)) && (
                <Button
                  type="button"
                  className="min-h-11"
                  disabled={busy !== null || current.progress.total === 0}
                  onClick={() =>
                    act('start', 'POST', `${current.id}/start/`, current.status !== 'ready' && current.options
                      ? current.options
                      // "Add as a new author" is said as such (null): left out, the author would be matched to one here
                      : { status: keepStatus ? 'keep' : 'draft', media: withMedia, redirects: withRedirects, authors: Object.fromEntries(report.authors.map((a) => [a.login, mapping[a.login] || null])) })
                  }
                >
                  {current.status === 'ready' ? 'Start the import' : 'Carry on'}
                </Button>
              )}
              {running && (
                <Button type="button" variant="outline" className="min-h-11" disabled={busy !== null} onClick={() => act('cancel', 'POST', `${current.id}/cancel/`)}>
                  Cancel
                </Button>
              )}
              {!running && (
                <Button type="button" variant="outline" className="min-h-11" disabled={busy !== null} onClick={() => act('delete', 'DELETE', `${current.id}/`)}>
                  <Trash2 className="mr-2 h-4 w-4" aria-hidden="true" />
                  {current.status === 'ready' ? 'Discard' : 'Delete this report'}
                </Button>
              )}
            </div>
          </CardContent>
        </Card>
      )}

      <Card>
        <CardHeader>
          <CardTitle>Imports</CardTitle>
          <CardDescription>An import that is never started is deleted after 7 days; a finished report after 30.</CardDescription>
        </CardHeader>
        <CardContent>
          {loading ? (
            <p className="text-sm text-muted-foreground">Loading…</p>
          ) : imports.length === 0 ? (
            <p className="text-sm text-muted-foreground">No imports yet.</p>
          ) : (
            <ul className="divide-y text-sm">
              {imports.map((row) => (
                <li key={row.id} className="flex flex-wrap items-center justify-between gap-2 py-2">
                  <span>
                    {row.site.title || row.site.host} <span className="text-muted-foreground">· {when(row.created_at)}</span>
                  </span>
                  <span className="flex items-center gap-2">
                    <Badge variant="secondary">{STATUS_WORDS[row.status]}</Badge>
                    <Button type="button" variant="outline" size="sm" className="min-h-11" onClick={() => show(row)}>
                      Open
                    </Button>
                  </span>
                </li>
              ))}
            </ul>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
