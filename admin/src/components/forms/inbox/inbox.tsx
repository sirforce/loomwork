'use client';

/**
 * The entries inbox: filters and search, a table (cards on phones) with bulk
 * actions, star and read state, and CSV/JSON export with the same filters.
 */
import { useCallback, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { AlertCircle, ChevronLeft, ChevronRight, Download, Filter, Inbox as InboxIcon, Mail, MailOpen, Search, ShieldAlert, ShieldCheck, Star, Tag, UserCheck, X } from 'lucide-react';
import { displayValue, type FormDefinition } from '@loomwork-cms/forms';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Skeleton } from '@/components/ui/skeleton';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '@/components/ui/dropdown-menu';
import { toast } from '@/components/ui/toaster';
import { formsApi } from '@/lib/forms/api';
import { DEFAULT_DISPOSITIONS, DEFAULT_STATUSES, type Submission, type SubmissionFilters, type SubmissionPatch } from '@/lib/forms/types';
import { useFormWorkspace } from '../form-workspace';
import { EmptyState, NativeSelect, StatusBadge, formatDate, humanize, relativeTime } from '../ui';
import { cn } from '@/lib/utils';
import { canExportFormEntries, useViewerAccess } from '@/lib/viewer-access';

const PAGE_SIZE = 25;

/** A short summary of an entry: its name and email, then the first other answers. */
export function summarize(def: FormDefinition, s: Submission): { title: string; detail: string } {
  const answered = def.fields.filter((f) => s.answers[f.key] !== undefined && !['statement', 'heading', 'section', 'hidden'].includes(f.type));
  const name = answered.find((f) => f.type === 'name' || /name/i.test(f.key));
  const email = answered.find((f) => f.type === 'email');
  const title = name ? displayValue(name, s.answers[name.key]) : email ? displayValue(email, s.answers[email.key]) : `Entry ${s.id.slice(0, 8)}`;
  const rest = answered.filter((f) => f !== name && f !== email && f.type !== 'file').slice(0, 2);
  const detail = [name && email ? displayValue(email, s.answers[email.key]) : null, ...rest.map((f) => displayValue(f, s.answers[f.key]))].filter(Boolean).join(' · ');
  return { title: title || '(no answers)', detail };
}

export function Inbox() {
  const { form } = useFormWorkspace();
  const router = useRouter();
  const statuses = form.settings.workflow?.statuses ?? DEFAULT_STATUSES;
  const dispositions = form.settings.workflow?.dispositions ?? DEFAULT_DISPOSITIONS;
  const [filters, setFilters] = useState<SubmissionFilters>({ spam: 'false', sort: '-created_at' });
  const [q, setQ] = useState('');
  const [page, setPage] = useState(1);
  const [data, setData] = useState<{ rows: Submission[]; count: number; next: number | null } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [showFilters, setShowFilters] = useState(false);

  // Debounce search
  useEffect(() => {
    const t = setTimeout(() => {
      setFilters((f) => ({ ...f, q: q || undefined }) as SubmissionFilters);
      setPage(1);
    }, 300);
    return () => clearTimeout(t);
  }, [q]);

  const load = useCallback(async () => {
    try {
      setError(null);
      const r = await formsApi.submissions(form.id, { ...filters, page, page_size: PAGE_SIZE });
      setData({ rows: r.data, count: r.count, next: r.nextPage });
    } catch (e) {
      setError((e as Error).message);
      setData({ rows: [], count: 0, next: null });
    }
  }, [form.id, filters, page]);

  useEffect(() => {
    void load();
  }, [load]);
  useEffect(() => setSelected(new Set()), [filters, page]);

  const setFilter = (k: keyof SubmissionFilters, v: string) => {
    setFilters((f) => ({ ...f, [k]: v || undefined }));
    setPage(1);
  };
  const activeFilters = (['status', 'disposition', 'assignee', 'tag', 'from', 'to'] as const).filter((k) => filters[k]).length + (filters.spam !== 'false' ? 1 : 0);
  const rows = data?.rows ?? [];
  const allChecked = rows.length > 0 && rows.every((r) => selected.has(r.id));
  const tags = useMemo(() => [...new Set(rows.flatMap((r) => r.tags))].sort(), [rows]);

  const patchLocal = (ids: string[], set: SubmissionPatch) =>
    setData((d) => d && { ...d, rows: d.rows.map((r) => (ids.includes(r.id) ? applyPatch(r, set) : r)) });

  async function bulk(set: SubmissionPatch, message: string) {
    const ids = [...selected];
    if (!ids.length) return;
    patchLocal(ids, set);
    try {
      await formsApi.bulkUpdate(form.id, ids, set);
      toast.success(message.replace('{n}', String(ids.length)));
      setSelected(new Set());
      if (set.spam !== undefined || set.status !== undefined || set.disposition !== undefined) void load();
    } catch (e) {
      toast.error('Bulk update failed', { description: (e as Error).message });
      void load();
    }
  }

  async function toggleStar(s: Submission) {
    patchLocal([s.id], { starred: !s.starred });
    try {
      await formsApi.updateSubmission(s.id, { starred: !s.starred });
    } catch (e) {
      patchLocal([s.id], { starred: s.starred });
      toast.error('Could not update the star', { description: (e as Error).message });
    }
  }

  const exportUrl = (format: 'csv' | 'json') => formsApi.exportUrl(form.id, format, filters);
  // The read-only demo visitor can't export (the proxy refuses it), so don't offer it
  const canExport = canExportFormEntries(useViewerAccess());
  const from = (page - 1) * PAGE_SIZE + 1;
  const to = Math.min(page * PAGE_SIZE, data?.count ?? 0);

  return (
    <div className="space-y-4 p-4 sm:p-6">
      <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
        <div className="relative flex-1">
          <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" aria-hidden />
          <Input type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search answers, emails, notes" aria-label="Search entries" className="h-11 pl-9" />
        </div>
        <div className="flex gap-2">
          <NativeSelect aria-label="Status" className="h-11 sm:w-40" value={filters.status ?? ''} onChange={(e) => setFilter('status', e.target.value)}>
            <option value="">All statuses</option>
            {statuses.map((s) => (
              <option key={s} value={s}>
                {humanize(s)}
              </option>
            ))}
          </NativeSelect>
          <Button type="button" variant={activeFilters ? 'secondary' : 'outline'} className="h-11" aria-expanded={showFilters} aria-controls="inbox-filters" onClick={() => setShowFilters((v) => !v)}>
            <Filter className="mr-1.5 h-4 w-4" /> Filters{activeFilters ? ` (${activeFilters})` : ''}
          </Button>
          {canExport && (
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button type="button" variant="outline" className="h-11">
                <Download className="mr-1.5 h-4 w-4" /> Export
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end">
              <DropdownMenuItem asChild>
                <a href={exportUrl('csv')} download>
                  CSV (spreadsheet)
                </a>
              </DropdownMenuItem>
              <DropdownMenuItem asChild>
                <a href={exportUrl('json')} download>
                  JSON
                </a>
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
          )}
        </div>
      </div>

      {showFilters && (
        <div id="inbox-filters" className="grid gap-3 rounded-lg border bg-card p-3 sm:grid-cols-2 lg:grid-cols-3">
          <label className="space-y-1 text-sm">
            <span className="font-medium">Disposition</span>
            <NativeSelect value={filters.disposition ?? ''} onChange={(e) => setFilter('disposition', e.target.value)}>
              <option value="">Any</option>
              {dispositions.map((d) => (
                <option key={d} value={d}>
                  {humanize(d)}
                </option>
              ))}
            </NativeSelect>
          </label>
          <label className="space-y-1 text-sm">
            <span className="font-medium">Assignee</span>
            <Input type="email" inputMode="email" value={filters.assignee ?? ''} onChange={(e) => setFilter('assignee', e.target.value)} placeholder="name@example.com" />
          </label>
          <label className="space-y-1 text-sm">
            <span className="font-medium">Tag</span>
            <Input value={filters.tag ?? ''} onChange={(e) => setFilter('tag', e.target.value)} list="inbox-tags" />
            <datalist id="inbox-tags">
              {tags.map((t) => (
                <option key={t} value={t} />
              ))}
            </datalist>
          </label>
          <label className="space-y-1 text-sm">
            <span className="font-medium">Spam</span>
            <NativeSelect value={filters.spam ?? ''} onChange={(e) => setFilter('spam', e.target.value)}>
              <option value="false">Hide spam</option>
              <option value="true">Only spam</option>
              <option value="">Include spam</option>
            </NativeSelect>
          </label>
          <label className="space-y-1 text-sm">
            <span className="font-medium">From</span>
            <Input type="date" value={filters.from ?? ''} onChange={(e) => setFilter('from', e.target.value)} />
          </label>
          <label className="space-y-1 text-sm">
            <span className="font-medium">To</span>
            <Input type="date" value={filters.to ?? ''} onChange={(e) => setFilter('to', e.target.value)} />
          </label>
          <label className="space-y-1 text-sm">
            <span className="font-medium">Sort</span>
            <NativeSelect value={filters.sort ?? '-created_at'} onChange={(e) => setFilter('sort', e.target.value)}>
              <option value="-created_at">Newest first</option>
              <option value="created_at">Oldest first</option>
              <option value="due_at">Due soonest</option>
              <option value="-score">Highest score</option>
            </NativeSelect>
          </label>
          <div className="flex items-end">
            <Button
              type="button"
              variant="ghost"
              className="h-10"
              onClick={() => {
                setFilters({ spam: 'false', sort: '-created_at' });
                setQ('');
                setPage(1);
              }}
            >
              <X className="mr-1 h-4 w-4" /> Clear filters
            </Button>
          </div>
        </div>
      )}

      {selected.size > 0 && (
        <div role="region" aria-label="Bulk actions" className="sticky top-0 z-10 flex flex-wrap items-center gap-2 rounded-lg border border-primary/40 bg-accent p-2 text-sm text-accent-foreground shadow-sm">
          <span className="px-2 font-medium">{selected.size} selected</span>
          <NativeSelect aria-label="Set status" className="h-10 w-auto" value="" onChange={(e) => e.target.value && void bulk({ status: e.target.value }, `Moved {n} to ${humanize(e.target.value)}`)}>
            <option value="">Set status…</option>
            {statuses.map((s) => (
              <option key={s} value={s}>
                {humanize(s)}
              </option>
            ))}
          </NativeSelect>
          <NativeSelect aria-label="Set disposition" className="h-10 w-auto" value="" onChange={(e) => e.target.value && void bulk({ disposition: e.target.value }, `Marked {n} as ${humanize(e.target.value)}`)}>
            <option value="">Set disposition…</option>
            {dispositions.map((s) => (
              <option key={s} value={s}>
                {humanize(s)}
              </option>
            ))}
          </NativeSelect>
          <Button
            type="button"
            variant="outline"
            size="sm"
            className="h-10"
            onClick={() => {
              const who = window.prompt('Assign to (email)');
              if (who !== null) void bulk({ assignee: who.trim() || null }, who.trim() ? `Assigned {n} to ${who.trim()}` : 'Unassigned {n}');
            }}
          >
            <UserCheck className="mr-1 h-4 w-4" /> Assign
          </Button>
          <Button
            type="button"
            variant="outline"
            size="sm"
            className="h-10"
            onClick={() => {
              const tag = window.prompt('Add tag')?.trim();
              if (!tag) return;
              const ids = [...selected];
              const rowsById = new Map(rows.map((r) => [r.id, r]));
              // Tags are per entry; send each its own list
              Promise.all(ids.map((id) => formsApi.updateSubmission(id, { tags: [...new Set([...(rowsById.get(id)?.tags ?? []), tag])] })))
                .then(() => {
                  toast.success(`Tagged ${ids.length} with "${tag}"`);
                  void load();
                })
                .catch((e) => toast.error('Tagging failed', { description: (e as Error).message }));
            }}
          >
            <Tag className="mr-1 h-4 w-4" /> Tag
          </Button>
          <Button type="button" variant="outline" size="sm" className="h-10" onClick={() => void bulk({ read: true }, 'Marked {n} as read')}>
            <MailOpen className="mr-1 h-4 w-4" /> Read
          </Button>
          <Button type="button" variant="outline" size="sm" className="h-10" onClick={() => void bulk({ read: false }, 'Marked {n} as unread')}>
            <Mail className="mr-1 h-4 w-4" /> Unread
          </Button>
          {filters.spam === 'true' ? (
            <Button type="button" variant="outline" size="sm" className="h-10" onClick={() => void bulk({ spam: false }, 'Marked {n} as not spam')}>
              <ShieldCheck className="mr-1 h-4 w-4" /> Not spam
            </Button>
          ) : (
            <Button type="button" variant="outline" size="sm" className="h-10 text-destructive" onClick={() => void bulk({ spam: true }, 'Marked {n} as spam')}>
              <ShieldAlert className="mr-1 h-4 w-4" /> Spam
            </Button>
          )}
          <Button type="button" variant="ghost" size="sm" className="ml-auto h-10" onClick={() => setSelected(new Set())}>
            Clear
          </Button>
        </div>
      )}

      {error && (
        <div role="alert" className="flex items-center gap-2 rounded-lg border border-destructive/40 bg-destructive/5 p-3 text-sm">
          <AlertCircle className="h-4 w-4 text-destructive" /> {error}
          <Button variant="outline" size="sm" className="ml-auto" onClick={() => void load()}>
            Retry
          </Button>
        </div>
      )}

      {data === null ? (
        <div className="space-y-2" aria-busy="true" aria-label="Loading entries">
          {[0, 1, 2, 3, 4].map((i) => (
            <Skeleton key={i} className="h-14 w-full" />
          ))}
        </div>
      ) : rows.length === 0 && !error ? (
        <EmptyState
          icon={InboxIcon}
          title={activeFilters || filters.q ? 'No entries match' : 'No entries yet'}
          description={activeFilters || filters.q ? 'Try clearing a filter.' : form.status === 'published' ? 'Entries appear here as soon as people respond.' : 'Publish the form to start collecting responses.'}
        />
      ) : (
        <>
          {/* Desktop table */}
          <div className="hidden overflow-x-auto rounded-lg border bg-card md:block">
            <table className="w-full text-sm">
              <caption className="sr-only">Entries for {form.name}</caption>
              <thead className="border-b bg-muted/50 text-left text-xs uppercase tracking-wide text-muted-foreground">
                <tr>
                  <th scope="col" className="w-10 px-3 py-2">
                    <input type="checkbox" className="h-4 w-4 accent-primary" aria-label="Select all on this page" checked={allChecked} onChange={(e) => setSelected(e.target.checked ? new Set(rows.map((r) => r.id)) : new Set())} />
                  </th>
                  <th scope="col" className="w-10 px-1 py-2">
                    <span className="sr-only">Starred</span>
                  </th>
                  <th scope="col" className="px-3 py-2">Entry</th>
                  <th scope="col" className="px-3 py-2">Status</th>
                  <th scope="col" className="px-3 py-2">Disposition</th>
                  <th scope="col" className="px-3 py-2">Assignee</th>
                  <th scope="col" className="px-3 py-2 text-right">Received</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((s) => {
                  const { title, detail } = summarize(form.definition, s);
                  return (
                    <tr key={s.id} className={cn('border-b last:border-0 hover:bg-accent/40', selected.has(s.id) && 'bg-accent/60')}>
                      <td className="px-3 py-2">
                        <input
                          type="checkbox"
                          className="h-4 w-4 accent-primary"
                          aria-label={`Select ${title}`}
                          checked={selected.has(s.id)}
                          onChange={(e) => setSelected((cur) => {
                            const next = new Set(cur);
                            if (e.target.checked) next.add(s.id);
                            else next.delete(s.id);
                            return next;
                          })}
                        />
                      </td>
                      <td className="px-1 py-2">
                        <StarButton starred={s.starred} onClick={() => void toggleStar(s)} label={title} />
                      </td>
                      <td className="max-w-[22rem] px-3 py-2">
                        <Link href={`/content/forms/${form.id}/entries/${s.id}`} className={cn('block truncate hover:underline', !s.read && 'font-semibold')}>
                          {!s.read && <span className="mr-1.5 inline-block h-2 w-2 rounded-full bg-primary align-middle" aria-label="Unread" />}
                          {title}
                        </Link>
                        <span className="block truncate text-xs text-muted-foreground">
                          {detail}
                          {s.tags.length > 0 && <span className="ml-1">{s.tags.map((t) => `#${t}`).join(' ')}</span>}
                        </span>
                      </td>
                      <td className="px-3 py-2">
                        <span className="flex items-center gap-1">
                          <StatusBadge status={s.status} />
                          {s.spam && <StatusBadge status="spam" />}
                        </span>
                      </td>
                      <td className="px-3 py-2 text-muted-foreground">{s.disposition ? humanize(s.disposition) : '—'}</td>
                      <td className="max-w-[12rem] truncate px-3 py-2 text-muted-foreground">{s.assignee ?? '—'}</td>
                      <td className="whitespace-nowrap px-3 py-2 text-right text-muted-foreground" title={formatDate(s.createdAt)}>
                        {relativeTime(s.createdAt)}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>

          {/* Phone cards */}
          <ul className="space-y-2 md:hidden" aria-label="Entries">
            {rows.map((s) => {
              const { title, detail } = summarize(form.definition, s);
              return (
                <li key={s.id} className={cn('flex items-start gap-2 rounded-lg border bg-card p-3', selected.has(s.id) && 'border-primary')}>
                  <input
                    type="checkbox"
                    className="mt-3 h-5 w-5 accent-primary"
                    aria-label={`Select ${title}`}
                    checked={selected.has(s.id)}
                    onChange={(e) => setSelected((cur) => {
                      const next = new Set(cur);
                      if (e.target.checked) next.add(s.id);
                      else next.delete(s.id);
                      return next;
                    })}
                  />
                  <button type="button" className="min-h-[44px] min-w-0 flex-1 text-left" onClick={() => router.push(`/content/forms/${form.id}/entries/${s.id}`)}>
                    <span className={cn('block truncate', !s.read && 'font-semibold')}>{title}</span>
                    <span className="block truncate text-xs text-muted-foreground">{detail}</span>
                    <span className="mt-1.5 flex flex-wrap items-center gap-1.5 text-xs text-muted-foreground">
                      <StatusBadge status={s.status} />
                      {s.spam && <StatusBadge status="spam" />}
                      {s.disposition && <span>{humanize(s.disposition)}</span>}
                      <span>· {relativeTime(s.createdAt)}</span>
                    </span>
                  </button>
                  <StarButton starred={s.starred} onClick={() => void toggleStar(s)} label={title} />
                </li>
              );
            })}
          </ul>

          <nav aria-label="Pages" className="flex items-center justify-between text-sm text-muted-foreground">
            <span>
              {data.count ? `${from}–${to} of ${data.count.toLocaleString()}` : ''}
            </span>
            <span className="flex gap-1">
              <Button type="button" variant="outline" size="icon" className="h-11 w-11" aria-label="Previous page" disabled={page <= 1} onClick={() => setPage((p) => p - 1)}>
                <ChevronLeft className="h-4 w-4" />
              </Button>
              <Button type="button" variant="outline" size="icon" className="h-11 w-11" aria-label="Next page" disabled={!data.next} onClick={() => setPage((p) => p + 1)}>
                <ChevronRight className="h-4 w-4" />
              </Button>
            </span>
          </nav>
        </>
      )}
    </div>
  );
}

function StarButton({ starred, onClick, label }: { starred: boolean; onClick: () => void; label: string }) {
  return (
    <button
      type="button"
      aria-pressed={starred}
      aria-label={starred ? `Unstar ${label}` : `Star ${label}`}
      onClick={onClick}
      className="flex h-11 w-11 items-center justify-center rounded-md text-muted-foreground hover:bg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring md:h-9 md:w-9"
    >
      <Star className={cn('h-4 w-4', starred && 'fill-brand-saffron text-brand-saffron')} />
    </button>
  );
}

export function applyPatch(s: Submission, p: SubmissionPatch): Submission {
  return {
    ...s,
    ...(p.status !== undefined && { status: p.status }),
    ...(p.disposition !== undefined && { disposition: p.disposition }),
    ...(p.assignee !== undefined && { assignee: p.assignee }),
    ...(p.tags !== undefined && { tags: p.tags }),
    ...(p.due_at !== undefined && { dueAt: p.due_at }),
    ...(p.spam !== undefined && { spam: p.spam }),
    ...(p.starred !== undefined && { starred: p.starred }),
    ...(p.read !== undefined && { read: p.read }),
  };
}
