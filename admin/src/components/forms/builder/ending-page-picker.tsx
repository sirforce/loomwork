'use client';

/**
 * The page an ending goes to (spec 080, step 2). The value is the reference a reference field in content keeps,
 * `/v2/pages/<page type>/<slug>/`, so it travels in packages and backups. The list is read as an editor, like
 * the reference field's, so pages that are not published yet can be chosen; they carry a mark, and the form
 * shows the ending in place until the page is live.
 */
import { useCallback, useEffect, useState } from 'react';
import { FileText, Search, X } from 'lucide-react';
import { parseEndingPage } from '@loomwork-cms/forms';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { cmsApi } from '@/lib/cms-api';
import { pagePath } from '@/lib/references';

const MAX_OPTIONS = 300;

export interface EndingPageOption {
  value: string;
  title: string;
  /** `<page type> / <slug>` */
  detail: string;
  published: boolean;
}

/** `landing-page / thank-you`, or `single page / about` */
export function endingPageDetail(value: string): string | null {
  const parsed = parseEndingPage(value);
  return parsed ? `${parsed.page_type === '*' ? 'single page' : parsed.page_type} / ${parsed.slug}` : null;
}

/** The environment's pages an ending can go to. `null` while loading; `failed` when the list could not be read. */
export function useEndingPages(enabled: boolean): { options: EndingPageOption[] | null; failed: boolean; reload: () => void } {
  const [options, setOptions] = useState<EndingPageOption[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [loading, setLoading] = useState(false);
  const load = useCallback(async () => {
    setLoading(true);
    setFailed(false);
    try {
      const found: EndingPageOption[] = [];
      for (let page = 1; page <= MAX_OPTIONS / 100; page++) {
        const response = await cmsApi.listPages(undefined, { page, page_size: 100, preview: 1 });
        for (const p of response.data) {
          // A doc page has no address as a page
          if (p.doc) continue;
          const value = pagePath(p.page_type, p.slug);
          const title = (typeof p.fields?.title === 'string' && p.fields.title) || p.name || p.slug;
          found.push({ value, title: String(title), detail: endingPageDetail(value) ?? p.slug, published: p.status ? p.status === 'published' : Boolean(p.published) });
        }
        if (!response.meta.next_page) break;
      }
      setOptions(found);
    } catch (err) {
      console.error('Failed to load the pages an ending can go to:', err);
      setFailed(true);
    } finally {
      setLoading(false);
    }
  }, []);
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- loading starts when the list is first needed
    if (enabled && options === null && !loading && !failed) void load();
  }, [enabled, options, loading, failed, load]);
  return { options, failed, reload: () => void load() };
}

interface Props {
  id: string;
  /** The ending's `page`, or undefined */
  value: string | undefined;
  onChange: (page: string | undefined) => void;
  pages: ReturnType<typeof useEndingPages>;
}

export function EndingPagePicker({ id, value, onChange, pages }: Props) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const { options, failed, reload } = pages;
  const detail = value === undefined ? null : endingPageDetail(value);
  const chosen = value === undefined ? undefined : options?.find((o) => o.value === value);
  const q = query.trim().toLowerCase();
  const choices = (options ?? []).filter((o) => o.value !== value && (!q || o.title.toLowerCase().includes(q) || o.detail.toLowerCase().includes(q)));
  const pick = (v: string) => {
    onChange(v);
    setOpen(false);
    setQuery('');
  };

  return (
    <div className="space-y-2">
      <p id={`${id}-label`} className="text-sm font-medium">
        Page
      </p>
      {value !== undefined && (
        <div className="flex items-center justify-between gap-2 rounded-lg border bg-muted/30 p-3" aria-labelledby={`${id}-label`} role="group">
          <div className="min-w-0">
            {detail === null ? (
              <p className="text-sm font-medium text-destructive">This is not a page of this site. Choose a page.</p>
            ) : (
              <>
                <div className="flex items-center gap-2">
                  <span className="truncate font-medium">{chosen?.title ?? (options === null && !failed ? 'Loading…' : detail.split(' / ')[1])}</span>
                  {chosen && !chosen.published && <span className="shrink-0 rounded border border-amber-600/50 px-1.5 py-0.5 text-[11px] font-medium text-amber-700 dark:text-amber-400">Not published</span>}
                </div>
                <div className="truncate text-sm text-muted-foreground">{detail}</div>
              </>
            )}
          </div>
          <Button type="button" variant="ghost" size="icon" className="h-11 w-11 shrink-0" aria-label="Remove the page" onClick={() => onChange(undefined)}>
            <X className="h-4 w-4" />
          </Button>
        </div>
      )}
      {value !== undefined && detail !== null && chosen && !chosen.published && (
        <p role="status" className="text-xs font-medium text-amber-700 dark:text-amber-400">
          This page is not published. Until it is, the ending is shown in place of the form.
        </p>
      )}
      {value !== undefined && detail !== null && options !== null && !chosen && (
        <p role="status" className="text-xs font-medium text-amber-700 dark:text-amber-400">
          This page was not found. Until it is there and published, the ending is shown in place of the form.
        </p>
      )}
      {failed && (
        <div className="flex items-center gap-2 text-xs text-muted-foreground">
          <span>The pages could not be loaded.</span>
          <Button type="button" variant="outline" className="min-h-11" onClick={reload}>
            Try again
          </Button>
        </div>
      )}
      <Button type="button" variant="outline" className="min-h-11 w-full justify-start" onClick={() => setOpen(true)}>
        {value === undefined ? <Search className="mr-2 h-4 w-4" /> : <FileText className="mr-2 h-4 w-4" />}
        {value === undefined ? 'Choose a page' : 'Choose a page instead'}
      </Button>

      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Choose a page</DialogTitle>
            <DialogDescription>The respondent goes to this page after sending, and sees the ending at the top of it, once.</DialogDescription>
          </DialogHeader>
          <div className="space-y-4">
            <Input aria-label="Search pages" placeholder="Search by title or slug" value={query} onChange={(e) => setQuery(e.target.value)} className="h-11" />
            <div className="max-h-[300px] space-y-2 overflow-y-auto">
              {options === null && !failed ? (
                <div className="py-4 text-center text-muted-foreground">Loading…</div>
              ) : failed ? (
                <div className="space-y-2 py-4 text-center text-muted-foreground">
                  <p>The pages could not be loaded.</p>
                  <Button type="button" variant="outline" className="min-h-11" onClick={reload}>
                    Try again
                  </Button>
                </div>
              ) : choices.length > 0 ? (
                choices.map((o) => (
                  <button key={o.value} type="button" className="flex min-h-11 w-full items-center justify-between gap-2 rounded-lg border p-3 text-left transition-colors hover:bg-muted/50" onClick={() => pick(o.value)}>
                    <span className="min-w-0">
                      <span className="block truncate font-medium">{o.title}</span>
                      <span className="block truncate text-sm text-muted-foreground">{o.detail}</span>
                    </span>
                    {!o.published && <span className="shrink-0 rounded border border-amber-600/50 px-1.5 py-0.5 text-[11px] font-medium text-amber-700 dark:text-amber-400">Not published</span>}
                  </button>
                ))
              ) : (
                <div className="py-4 text-center text-muted-foreground">{(options ?? []).length === 0 ? 'There are no pages yet.' : q ? 'Nothing matches that search.' : 'There is no other page.'}</div>
              )}
            </div>
            {(options ?? []).length >= MAX_OPTIONS && <p className="text-xs text-muted-foreground">Showing the first {MAX_OPTIONS}. Search narrows what is shown.</p>}
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
}
