'use client';

import { useCallback, useEffect, useState } from 'react';
import { Loader2, Pencil, Plus, Search, Trash2 } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Switch } from '@/components/ui/switch';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { seoApi, type Redirect } from '@/lib/seo';
import { useTenant } from '@/lib/tenant-context';

const STATUSES = [
  { value: 301, label: '301 Moved permanently' },
  { value: 308, label: '308 Permanent (keeps method)' },
  { value: 302, label: '302 Found (temporary)' },
  { value: 307, label: '307 Temporary (keeps method)' },
  { value: 410, label: '410 Gone' },
];

interface Draft {
  id?: string;
  from: string;
  to: string;
  status: number;
  is_active: boolean;
}

const EMPTY: Draft = { from: '', to: '', status: 301, is_active: true };

export default function RedirectsPage() {
  const { currentEnvironment } = useTenant();
  const [redirects, setRedirects] = useState<Redirect[]>([]);
  const [count, setCount] = useState(0);
  const [page, setPage] = useState(1);
  const [nextPage, setNextPage] = useState<number | null>(null);
  const [q, setQ] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [draft, setDraft] = useState<Draft | null>(null);
  const [saving, setSaving] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState<Redirect | null>(null);

  const refresh = useCallback(async () => {
    setLoading(true);
    try {
      const res = await seoApi.listRedirects(q || undefined, page);
      setRedirects(res.data);
      setCount(res.meta.count);
      setNextPage(res.meta.next_page);
      setError(null);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Failed to load redirects');
    } finally {
      setLoading(false);
    }
  }, [q, page]);

  useEffect(() => {
    const t = setTimeout(refresh, 250);
    return () => clearTimeout(t);
  }, [refresh, currentEnvironment?.id]);

  async function saveDraft() {
    if (!draft) return;
    setSaving(true);
    setError(null);
    try {
      const body = { from: draft.from, to: draft.status === 410 ? '' : draft.to, status: draft.status, is_active: draft.is_active };
      if (draft.id) await seoApi.updateRedirect(draft.id, body);
      else await seoApi.createRedirect(body);
      setDraft(null);
      await refresh();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Failed to save redirect');
    } finally {
      setSaving(false);
    }
  }

  async function toggle(r: Redirect, active: boolean) {
    try {
      await seoApi.updateRedirect(r.id, { is_active: active });
      setRedirects((list) => list.map((x) => (x.id === r.id ? { ...x, is_active: active } : x)));
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Failed to update redirect');
    }
  }

  async function remove() {
    if (!deleteTarget) return;
    try {
      await seoApi.deleteRedirect(deleteTarget.id);
      setDeleteTarget(null);
      await refresh();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Failed to delete redirect');
    }
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h1 className="text-3xl font-bold">Redirects</h1>
          <p className="text-muted-foreground">
            Old URLs that send visitors and search engines somewhere else. Published pages and posts that change slug get one
            automatically. Sites read them from <code className="text-xs">/v2/seo/redirects/</code>.
          </p>
        </div>
        <Button onClick={() => setDraft({ ...EMPTY })}>
          <Plus className="mr-2 h-4 w-4" /> Add redirect
        </Button>
      </div>

      {error && <p className="rounded-md border border-destructive/40 p-3 text-sm text-destructive">{error}</p>}

      <Card>
        <CardHeader>
          <CardTitle>{count} redirect{count === 1 ? '' : 's'}</CardTitle>
          <CardDescription>Use * in “From” to match any rest of the path, and * in “To” to reuse it.</CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="relative max-w-sm">
            <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" aria-hidden />
            <Input
              type="search"
              aria-label="Search redirects"
              placeholder="Search paths"
              className="pl-9"
              value={q}
              onChange={(e) => {
                setPage(1);
                setQ(e.target.value);
              }}
            />
          </div>

          {loading ? (
            <p className="text-sm text-muted-foreground">Loading…</p>
          ) : redirects.length === 0 ? (
            <p className="text-sm text-muted-foreground">{q ? 'No redirects match.' : 'No redirects yet.'}</p>
          ) : (
            <div className="overflow-x-auto">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>From</TableHead>
                    <TableHead>To</TableHead>
                    <TableHead>Status</TableHead>
                    <TableHead className="text-right">Hits</TableHead>
                    <TableHead>Active</TableHead>
                    <TableHead className="sr-only">Actions</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {redirects.map((r) => (
                    <TableRow key={r.id}>
                      <TableCell className="font-mono text-xs">{r.from}</TableCell>
                      <TableCell className="font-mono text-xs">{r.status === 410 ? <span className="text-muted-foreground">gone</span> : r.to}</TableCell>
                      <TableCell>
                        <Badge variant={r.status === 410 ? 'secondary' : 'outline'}>{r.status}</Badge>
                      </TableCell>
                      <TableCell className="text-right tabular-nums">{r.hits}</TableCell>
                      <TableCell>
                        <Switch checked={r.is_active} onCheckedChange={(v) => toggle(r, v)} aria-label={`Active: ${r.from}`} />
                      </TableCell>
                      <TableCell className="text-right">
                        <Button variant="ghost" size="sm" aria-label={`Edit ${r.from}`} onClick={() => setDraft({ id: r.id, from: r.from, to: r.to, status: r.status, is_active: r.is_active })}>
                          <Pencil className="h-4 w-4" />
                        </Button>
                        <Button variant="ghost" size="sm" aria-label={`Delete ${r.from}`} onClick={() => setDeleteTarget(r)}>
                          <Trash2 className="h-4 w-4" />
                        </Button>
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>
          )}

          {(page > 1 || nextPage) && (
            <div className="flex justify-end gap-2">
              <Button variant="outline" size="sm" disabled={page <= 1} onClick={() => setPage((p) => p - 1)}>
                Previous
              </Button>
              <Button variant="outline" size="sm" disabled={!nextPage} onClick={() => setPage((p) => p + 1)}>
                Next
              </Button>
            </div>
          )}
        </CardContent>
      </Card>

      <Dialog open={!!draft} onOpenChange={(open) => !open && setDraft(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{draft?.id ? 'Edit redirect' : 'Add redirect'}</DialogTitle>
            <DialogDescription>Paths start with /. “To” can also be a full URL.</DialogDescription>
          </DialogHeader>
          {draft && (
            <div className="space-y-4">
              <div className="space-y-2">
                <Label htmlFor="redirect-from">From</Label>
                <Input id="redirect-from" value={draft.from} maxLength={2048} placeholder="/old-page" onChange={(e) => setDraft({ ...draft, from: e.target.value })} />
              </div>
              <div className="space-y-2">
                <Label>Status</Label>
                <Select value={String(draft.status)} onValueChange={(v) => setDraft({ ...draft, status: Number(v) })}>
                  <SelectTrigger aria-label="Status">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {STATUSES.map((s) => (
                      <SelectItem key={s.value} value={String(s.value)}>
                        {s.label}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              {draft.status !== 410 && (
                <div className="space-y-2">
                  <Label htmlFor="redirect-to">To</Label>
                  <Input id="redirect-to" value={draft.to} maxLength={2048} placeholder="/new-page" onChange={(e) => setDraft({ ...draft, to: e.target.value })} />
                </div>
              )}
              <label className="flex min-h-[44px] items-center gap-2 text-sm">
                <Switch checked={draft.is_active} onCheckedChange={(v) => setDraft({ ...draft, is_active: v })} aria-label="Active" />
                Active
              </label>
            </div>
          )}
          <DialogFooter>
            <Button variant="outline" onClick={() => setDraft(null)}>
              Cancel
            </Button>
            <Button onClick={saveDraft} disabled={saving || !draft?.from}>
              {saving && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
              Save
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={!!deleteTarget} onOpenChange={(open) => !open && setDeleteTarget(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Delete redirect?</DialogTitle>
            <DialogDescription>
              Visitors to <code>{deleteTarget?.from}</code> will get a not-found page.
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="outline" onClick={() => setDeleteTarget(null)}>
              Cancel
            </Button>
            <Button variant="destructive" onClick={remove}>
              Delete
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
