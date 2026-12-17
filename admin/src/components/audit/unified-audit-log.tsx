'use client';

/**
 * The tenant's audit timeline (spec 056): Admin entries and each environment's
 * API events in one list, with the source on every row, filters, a detail
 * drawer, older pages, and CSV/JSON export.
 */
import { useCallback, useEffect, useState } from 'react';
import { AlertCircle, Download, Loader2, X } from 'lucide-react';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import type { UnifiedAuditEntry } from '@/lib/audit/unified';

export interface AuditFilterState {
  environmentId: string;
  source: string;
  category: string;
  outcome: string;
  actor: string;
  resourceType: string;
  startDate: string;
  endDate: string;
  search: string;
}

export const EMPTY_FILTERS: AuditFilterState = {
  environmentId: '',
  source: '',
  category: '',
  outcome: '',
  actor: '',
  resourceType: '',
  startDate: '',
  endDate: '',
  search: '',
};

const CATEGORIES = ['AUTH', 'CONTENT', 'MEDIA', 'ADMIN', 'API_KEY', 'WEBHOOK', 'SYSTEM'];
const OUTCOMES = ['SUCCESS', 'FAILURE', 'DENIED'];
const SELECT_CLASS = 'flex min-h-[44px] w-full rounded-md border border-input bg-background px-3 py-2 text-sm';

export function filtersToQuery(filters: AuditFilterState): URLSearchParams {
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(filters)) {
    if (!value) continue;
    // Date inputs give a day; the end date includes the whole day
    if (key === 'endDate') params.set(key, new Date(`${value}T23:59:59.999Z`).toISOString());
    else if (key === 'startDate') params.set(key, new Date(`${value}T00:00:00.000Z`).toISOString());
    else params.set(key, value);
  }
  return params;
}

function outcomeVariant(outcome: string): 'success' | 'warning' | 'danger' {
  return outcome === 'SUCCESS' ? 'success' : outcome === 'DENIED' ? 'warning' : 'danger';
}

interface Props {
  tenantId: string;
  environments: Array<{ id: string; name: string }>;
}

export function UnifiedAuditLog({ tenantId, environments }: Props) {
  const [filters, setFilters] = useState<AuditFilterState>(EMPTY_FILTERS);
  const [draft, setDraft] = useState<AuditFilterState>(EMPTY_FILTERS);
  const [entries, setEntries] = useState<UnifiedAuditEntry[]>([]);
  const [nextBefore, setNextBefore] = useState<string | null>(null);
  const [apiErrors, setApiErrors] = useState<Array<{ environmentId: string; name: string; error: string }>>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [selected, setSelected] = useState<UnifiedAuditEntry | null>(null);

  const load = useCallback(
    async (before?: string) => {
      setLoading(true);
      setError(null);
      try {
        const params = filtersToQuery(filters);
        params.set('limit', '50');
        if (before) params.set('before', before);
        const res = await fetch(`/api/tenants/${tenantId}/audit-logs?${params.toString()}`);
        const data = await res.json();
        if (!res.ok) throw new Error(data.error ?? 'Failed to load the audit log');
        setEntries((prev) => (before ? [...prev, ...data.entries] : data.entries));
        setNextBefore(data.nextBefore);
        setApiErrors(data.apiErrors ?? []);
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Failed to load the audit log');
      } finally {
        setLoading(false);
      }
    },
    [tenantId, filters]
  );

  useEffect(() => {
    void load();
  }, [load]);

  async function exportLog(format: 'csv' | 'json') {
    const params = filtersToQuery(filters);
    params.set('format', format);
    const res = await fetch(`/api/tenants/${tenantId}/audit-logs?${params.toString()}`);
    if (!res.ok) {
      setError('Export failed');
      return;
    }
    const blob = await res.blob();
    const url = window.URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `audit-log-${new Date().toISOString().slice(0, 10)}.${format}`;
    document.body.appendChild(a);
    a.click();
    window.URL.revokeObjectURL(url);
    document.body.removeChild(a);
  }

  const set = (key: keyof AuditFilterState) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) =>
    setDraft((d) => ({ ...d, [key]: e.target.value }));
  const hasFilters = Object.values(filters).some(Boolean);

  return (
    <div className="space-y-4">
      <form
        className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4"
        onSubmit={(e) => {
          e.preventDefault();
          setFilters(draft);
        }}
      >
        <div className="space-y-1">
          <Label htmlFor="audit-environment">Environment</Label>
          <select id="audit-environment" className={SELECT_CLASS} value={draft.environmentId} onChange={set('environmentId')}>
            <option value="">All environments</option>
            {environments.map((env) => (
              <option key={env.id} value={env.id}>
                {env.name}
              </option>
            ))}
          </select>
        </div>
        <div className="space-y-1">
          <Label htmlFor="audit-source">Source</Label>
          <select id="audit-source" className={SELECT_CLASS} value={draft.source} onChange={set('source')}>
            <option value="">Admin and API</option>
            <option value="admin">Admin only</option>
            <option value="api">API only</option>
          </select>
        </div>
        <div className="space-y-1">
          <Label htmlFor="audit-category">Category</Label>
          <select id="audit-category" className={SELECT_CLASS} value={draft.category} onChange={set('category')}>
            <option value="">All categories</option>
            {CATEGORIES.map((c) => (
              <option key={c} value={c}>
                {c.replace('_', ' ').toLowerCase()}
              </option>
            ))}
          </select>
        </div>
        <div className="space-y-1">
          <Label htmlFor="audit-outcome">Outcome</Label>
          <select id="audit-outcome" className={SELECT_CLASS} value={draft.outcome} onChange={set('outcome')}>
            <option value="">All outcomes</option>
            {OUTCOMES.map((o) => (
              <option key={o} value={o}>
                {o.toLowerCase()}
              </option>
            ))}
          </select>
        </div>
        <div className="space-y-1">
          <Label htmlFor="audit-actor">Actor</Label>
          <Input id="audit-actor" type="search" className="min-h-[44px]" placeholder="Email or key" value={draft.actor} onChange={set('actor')} />
        </div>
        <div className="space-y-1">
          <Label htmlFor="audit-resource">Resource type</Label>
          <Input id="audit-resource" className="min-h-[44px]" placeholder="page, api_key, member…" value={draft.resourceType} onChange={set('resourceType')} />
        </div>
        <div className="space-y-1">
          <Label htmlFor="audit-from">From</Label>
          <Input id="audit-from" type="date" className="min-h-[44px]" value={draft.startDate} onChange={set('startDate')} />
        </div>
        <div className="space-y-1">
          <Label htmlFor="audit-to">To</Label>
          <Input id="audit-to" type="date" className="min-h-[44px]" value={draft.endDate} onChange={set('endDate')} />
        </div>
        <div className="space-y-1 sm:col-span-2">
          <Label htmlFor="audit-search">Search</Label>
          <Input id="audit-search" type="search" className="min-h-[44px]" placeholder="Action, resource, path" value={draft.search} onChange={set('search')} />
        </div>
        <div className="flex flex-wrap items-end gap-2 sm:col-span-2">
          <Button type="submit" className="min-h-[44px]">
            Apply filters
          </Button>
          {hasFilters && (
            <Button
              type="button"
              variant="ghost"
              className="min-h-[44px]"
              onClick={() => {
                setDraft(EMPTY_FILTERS);
                setFilters(EMPTY_FILTERS);
              }}
            >
              <X className="mr-1 h-4 w-4" /> Clear
            </Button>
          )}
          <Button type="button" variant="outline" className="min-h-[44px]" onClick={() => exportLog('csv')}>
            <Download className="mr-1 h-4 w-4" /> CSV
          </Button>
          <Button type="button" variant="outline" className="min-h-[44px]" onClick={() => exportLog('json')}>
            <Download className="mr-1 h-4 w-4" /> JSON
          </Button>
        </div>
      </form>

      {apiErrors.length > 0 && (
        <Alert>
          <AlertCircle className="h-4 w-4" />
          <AlertDescription>
            API events could not be loaded for {apiErrors.map((e) => e.name).join(', ')}. The list shows what could be read.
          </AlertDescription>
        </Alert>
      )}
      {error && (
        <Alert variant="destructive">
          <AlertCircle className="h-4 w-4" />
          <AlertDescription>{error}</AlertDescription>
        </Alert>
      )}

      <ul className="divide-y rounded-md border" aria-label="Audit entries">
        {entries.map((entry) => (
          <li key={entry.id}>
            <button
              type="button"
              className="flex min-h-[44px] w-full flex-col gap-1 px-3 py-2 text-left hover:bg-muted/50 sm:flex-row sm:items-center sm:gap-3"
              onClick={() => setSelected(entry)}
            >
              <span className="w-44 shrink-0 text-xs text-muted-foreground">{new Date(entry.timestamp).toLocaleString()}</span>
              <span className="flex shrink-0 gap-1">
                <Badge variant={entry.source === 'api' ? 'secondary' : 'outline'}>{entry.source === 'api' ? 'API' : 'Admin'}</Badge>
                {entry.environmentName && <Badge variant="outline">{entry.environmentName}</Badge>}
              </span>
              <span className="min-w-0 flex-1 truncate font-mono text-sm">{entry.action}</span>
              <span className="min-w-0 truncate text-sm text-muted-foreground">{entry.actorLabel ?? entry.actorType.toLowerCase()}</span>
              <Badge variant={outcomeVariant(entry.outcome)}>{entry.outcome.toLowerCase()}</Badge>
            </button>
          </li>
        ))}
        {!loading && entries.length === 0 && <li className="px-3 py-6 text-center text-sm text-muted-foreground">No audit entries match.</li>}
      </ul>

      {loading && (
        <div className="flex justify-center py-4">
          <Loader2 className="h-6 w-6 animate-spin text-muted-foreground" />
        </div>
      )}
      {!loading && nextBefore && (
        <div className="flex justify-center">
          <Button variant="outline" className="min-h-[44px]" onClick={() => load(nextBefore)}>
            Older entries
          </Button>
        </div>
      )}

      <Dialog open={!!selected} onOpenChange={(open) => !open && setSelected(null)}>
        <DialogContent className="max-h-[85vh] overflow-y-auto sm:max-w-2xl">
          {selected && (
            <>
              <DialogHeader>
                <DialogTitle className="font-mono text-base">{selected.action}</DialogTitle>
                <DialogDescription>
                  {selected.source === 'api' ? 'API' : 'Admin'}
                  {selected.environmentName && `, ${selected.environmentName}`} · {new Date(selected.timestamp).toLocaleString()}
                </DialogDescription>
              </DialogHeader>
              <dl className="grid grid-cols-[8rem_1fr] gap-x-3 gap-y-2 text-sm">
                {(
                  [
                    ['Outcome', selected.outcome.toLowerCase()],
                    ['Category', selected.category.toLowerCase()],
                    ['Actor', [selected.actorType.toLowerCase(), selected.actorLabel].filter(Boolean).join(': ')],
                    ['Actor id', selected.actorId],
                    ['Resource', [selected.resourceType, selected.resourceName ?? selected.resourceId].filter(Boolean).join(': ')],
                    ['Request', [selected.method, selected.path, selected.status].filter(Boolean).join(' ')],
                    ['IP address', selected.ipAddress],
                    ['User agent', selected.userAgent],
                    ['Request id', selected.requestId],
                  ] as Array<[string, string | null]>
                )
                  .filter(([, v]) => v)
                  .map(([k, v]) => (
                    <div key={k} className="contents">
                      <dt className="text-muted-foreground">{k}</dt>
                      <dd className="break-all">{v}</dd>
                    </div>
                  ))}
              </dl>
              {selected.metadata && Object.keys(selected.metadata as object).length > 0 ? (
                <pre className="overflow-x-auto rounded bg-muted p-3 text-xs">{JSON.stringify(selected.metadata, null, 2)}</pre>
              ) : null}
            </>
          )}
        </DialogContent>
      </Dialog>
    </div>
  );
}
