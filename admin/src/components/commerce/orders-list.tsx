'use client';

/**
 * Commerce → Orders (spec 057): filters (status, fulfilment, provider, dates,
 * search), a table of orders with status badges and a Test badge, totals from
 * minor units, paging, and a CSV export with the same filters.
 */
import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { AlertCircle, ChevronLeft, ChevronRight, Download, Search, ShoppingBag, X } from 'lucide-react';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Skeleton } from '@/components/ui/skeleton';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { EmptyState, NativeSelect, formatDate, humanize } from '@/components/forms/ui';
import { commerceApi } from '@/lib/commerce/api';
import { formatMoney } from '@/lib/commerce/money';
import { providerName } from '@/lib/commerce/providers';
import { FULFILLMENT_STATUSES, ORDER_STATUSES, PROVIDER_IDS, type OrderFilters, type OrderSummary } from '@/lib/commerce/types';
import { FulfillmentBadge, OrderStatusBadge, TestBadge, orderLabel } from './order-ui';
import { useEnvironmentId } from './use-environment-id';

const PAGE_SIZE = 25;


type FilterKey = 'status' | 'fulfillment_status' | 'provider' | 'from' | 'to';

export function OrdersList() {
  const environmentId = useEnvironmentId();
  const [filters, setFilters] = useState<OrderFilters>({});
  const [q, setQ] = useState('');
  const [page, setPage] = useState(1);
  const [data, setData] = useState<{ rows: OrderSummary[]; count: number; next: number | null } | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const t = setTimeout(() => {
      setFilters((f) => ({ ...f, q: q.trim() || undefined }));
      setPage(1);
    }, 300);
    return () => clearTimeout(t);
  }, [q]);

  const load = useCallback(async () => {
    try {
      setError(null);
      const r = await commerceApi.orders({ ...filters, page, page_size: PAGE_SIZE });
      setData({ rows: r.data, count: r.count, next: r.nextPage });
    } catch (e) {
      setError((e as Error).message);
      setData({ rows: [], count: 0, next: null });
    }
  }, [filters, page]);

  useEffect(() => {
    void load();
  }, [load, environmentId]);

  const setFilter = (k: FilterKey, v: string) => {
    setFilters((f) => ({ ...f, [k]: v || undefined }));
    setPage(1);
  };
  const filtered = Boolean(filters.status || filters.fulfillment_status || filters.provider || filters.from || filters.to || filters.q);
  const rows = data?.rows ?? [];
  const from = (page - 1) * PAGE_SIZE + 1;
  const to = Math.min(page * PAGE_SIZE, data?.count ?? 0);

  return (
    <div className="space-y-4">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="text-2xl font-bold">Orders</h1>
          <p className="text-muted-foreground">Orders from hosted checkout in this environment. Payment state comes from the provider’s signed webhooks.</p>
        </div>
        <Button asChild variant="outline" className="h-11 shrink-0">
          <a href={commerceApi.exportUrl(filters)} download>
            <Download className="mr-1.5 h-4 w-4" /> Export CSV
          </a>
        </Button>
      </div>

      <div className="space-y-3 rounded-lg border bg-card p-3">
        <div className="relative">
          <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" aria-hidden />
          <Input type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search order number, email, name or SKU" aria-label="Search orders" className="h-11 pl-9" />
        </div>
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
          <label className="space-y-1 text-sm">
            <span className="font-medium">Status</span>
            <NativeSelect className="h-11" value={filters.status ?? ''} onChange={(e) => setFilter('status', e.target.value)}>
              <option value="">All statuses</option>
              {ORDER_STATUSES.map((s) => (
                <option key={s} value={s}>
                  {humanize(s)}
                </option>
              ))}
            </NativeSelect>
          </label>
          <label className="space-y-1 text-sm">
            <span className="font-medium">Fulfilment</span>
            <NativeSelect className="h-11" value={filters.fulfillment_status ?? ''} onChange={(e) => setFilter('fulfillment_status', e.target.value)}>
              <option value="">Any</option>
              {FULFILLMENT_STATUSES.map((s) => (
                <option key={s} value={s}>
                  {humanize(s)}
                </option>
              ))}
            </NativeSelect>
          </label>
          <label className="space-y-1 text-sm">
            <span className="font-medium">Provider</span>
            <NativeSelect className="h-11" value={filters.provider ?? ''} onChange={(e) => setFilter('provider', e.target.value)}>
              <option value="">All providers</option>
              {PROVIDER_IDS.map((p) => (
                <option key={p} value={p}>
                  {providerName(p)}
                </option>
              ))}
            </NativeSelect>
          </label>
          <label className="space-y-1 text-sm">
            <span className="font-medium">From</span>
            <Input type="date" className="h-11" value={filters.from ?? ''} onChange={(e) => setFilter('from', e.target.value)} />
          </label>
          <label className="space-y-1 text-sm">
            <span className="font-medium">To</span>
            <Input type="date" className="h-11" value={filters.to ?? ''} onChange={(e) => setFilter('to', e.target.value)} />
          </label>
        </div>
        {filtered && (
          <Button
            type="button"
            variant="ghost"
            className="h-11"
            onClick={() => {
              setFilters({});
              setQ('');
              setPage(1);
            }}
          >
            <X className="mr-1 h-4 w-4" /> Clear filters
          </Button>
        )}
      </div>

      {error && (
        <Alert variant="destructive">
          <AlertCircle className="h-4 w-4" />
          <AlertTitle>Could not load orders</AlertTitle>
          <AlertDescription className="space-y-2">
            <p>{error}</p>
            <Button type="button" variant="outline" size="sm" className="min-h-[44px]" onClick={() => void load()}>
              Try again
            </Button>
          </AlertDescription>
        </Alert>
      )}

      {!data ? (
        <div className="space-y-2" aria-busy="true" aria-label="Loading orders">
          {Array.from({ length: 6 }, (_, i) => (
            <Skeleton key={i} className="h-14 w-full" />
          ))}
        </div>
      ) : rows.length === 0 && !error ? (
        filtered ? (
          <EmptyState icon={ShoppingBag} title="No orders match" description="Try other filters or clear them." />
        ) : (
          <EmptyState
            icon={ShoppingBag}
            title="No orders yet"
            description={
              <>
                Orders appear here when shoppers check out. Enable a payment provider in{' '}
                <Link href="/settings/commerce" className="text-primary hover:underline">
                  Commerce settings
                </Link>{' '}
                and add products to the catalog.
              </>
            }
          />
        )
      ) : rows.length > 0 ? (
        <div className="rounded-lg border">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Order</TableHead>
                <TableHead>Customer</TableHead>
                <TableHead>Status</TableHead>
                <TableHead className="hidden md:table-cell">Provider</TableHead>
                <TableHead className="text-right">Total</TableHead>
                <TableHead className="hidden lg:table-cell">Date</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {rows.map((o) => (
                <TableRow key={o.id}>
                  <TableCell className="align-top">
                    <Link href={`/commerce/orders/${encodeURIComponent(o.id)}`} className="inline-flex min-h-[44px] items-center font-medium text-primary hover:underline">
                      {orderLabel(o)}
                    </Link>
                    <div className="text-xs text-muted-foreground lg:hidden">{formatDate(o.createdAt)}</div>
                  </TableCell>
                  <TableCell className="max-w-[14rem] align-top">
                    <div className="truncate font-medium">{o.name ?? o.email ?? '—'}</div>
                    {o.name && o.email && <div className="truncate text-xs text-muted-foreground">{o.email}</div>}
                    <div className="text-xs text-muted-foreground">
                      {o.itemCount} item{o.itemCount === 1 ? '' : 's'}
                    </div>
                  </TableCell>
                  <TableCell className="align-top">
                    <div className="flex flex-wrap gap-1">
                      <OrderStatusBadge status={o.status} />
                      <FulfillmentBadge status={o.fulfillmentStatus} />
                      {o.imported ? <TestBadge label="Imported copy" /> : o.testMode && <TestBadge />}
                    </div>
                  </TableCell>
                  <TableCell className="hidden align-top md:table-cell">{providerName(o.provider)}</TableCell>
                  <TableCell className="whitespace-nowrap text-right align-top font-medium tabular-nums">{formatMoney(o.total, o.currency)}</TableCell>
                  <TableCell className="hidden whitespace-nowrap align-top text-sm text-muted-foreground lg:table-cell">{formatDate(o.createdAt)}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
      ) : null}

      {data && data.count > 0 && (
        <div className="flex items-center justify-between text-sm text-muted-foreground">
          <span>
            {from}–{to} of {data.count}
          </span>
          <div className="flex gap-2">
            <Button type="button" variant="outline" size="icon" className="h-11 w-11" disabled={page <= 1} onClick={() => setPage((p) => p - 1)} aria-label="Previous page">
              <ChevronLeft className="h-4 w-4" />
            </Button>
            <Button type="button" variant="outline" size="icon" className="h-11 w-11" disabled={!data.next} onClick={() => setPage((p) => p + 1)} aria-label="Next page">
              <ChevronRight className="h-4 w-4" />
            </Button>
          </div>
        </div>
      )}
    </div>
  );
}
