'use client';

/**
 * One order (spec 057): lines and totals, customer and shipping address, the
 * provider reference with a link to the provider dashboard, the timeline,
 * fulfilment status and internal notes.
 */
import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { AlertCircle, ArrowLeft, ExternalLink, Loader2 } from 'lucide-react';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Skeleton } from '@/components/ui/skeleton';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { toast } from '@/components/ui/toaster';
import { NativeSelect, Textarea, formatDate, humanize } from '@/components/forms/ui';
import { CommerceApiError, commerceApi } from '@/lib/commerce/api';
import { formatMoney } from '@/lib/commerce/money';
import { providerDashboardUrl, providerName } from '@/lib/commerce/providers';
import { FULFILLMENT_STATUSES, type Address, type FulfillmentStatus, type Order } from '@/lib/commerce/types';
import { FulfillmentBadge, OrderStatusBadge, TestBadge, eventLabel, orderLabel } from './order-ui';

function AddressLines({ address }: { address: Address }) {
  const cityLine = [address.city, address.region, address.postalCode].filter(Boolean).join(', ');
  return (
    <address className="space-y-0.5 text-sm not-italic">
      {[address.name, address.line1, address.line2, cityLine, address.country, address.phone].filter(Boolean).map((line, i) => (
        <div key={i}>{line}</div>
      ))}
    </address>
  );
}

function TotalRow({ label, value, kind, strong }: { label: string; value: string; kind: string; strong?: boolean }) {
  return (
    <div className={strong ? 'flex justify-between border-t pt-2 text-base font-semibold' : 'flex justify-between text-sm'}>
      <dt className={strong ? undefined : 'text-muted-foreground'}>{label}</dt>
      <dd className="tabular-nums" data-total={kind}>
        {value}
      </dd>
    </div>
  );
}

export function OrderDetail({ id }: { id: string }) {
  const [order, setOrder] = useState<Order | null>(null);
  const [error, setError] = useState<{ status: number; message: string } | null>(null);
  const [notes, setNotes] = useState('');
  const [savingNotes, setSavingNotes] = useState(false);
  const [savingFulfillment, setSavingFulfillment] = useState(false);

  const load = useCallback(async () => {
    try {
      setError(null);
      const o = await commerceApi.order(id);
      setOrder(o);
      setNotes(o.notes);
    } catch (e) {
      setError({ status: e instanceof CommerceApiError ? e.status : 0, message: (e as Error).message });
    }
  }, [id]);

  useEffect(() => {
    void load();
  }, [load]);

  async function setFulfillment(next: FulfillmentStatus) {
    if (!order || next === order.fulfillmentStatus) return;
    const previous = order;
    setOrder({ ...order, fulfillmentStatus: next });
    setSavingFulfillment(true);
    try {
      const updated = await commerceApi.updateOrder(order.id, { fulfillment_status: next });
      setOrder(updated);
      toast.success(`Marked ${humanize(next).toLowerCase()}`);
    } catch (e) {
      setOrder(previous);
      toast.error('Could not update fulfilment', { description: (e as Error).message });
    } finally {
      setSavingFulfillment(false);
    }
  }

  async function saveNotes() {
    if (!order) return;
    setSavingNotes(true);
    try {
      const updated = await commerceApi.updateOrder(order.id, { notes });
      setOrder(updated);
      setNotes(updated.notes);
      toast.success('Notes saved');
    } catch (e) {
      toast.error('Could not save notes', { description: (e as Error).message });
    } finally {
      setSavingNotes(false);
    }
  }

  const back = (
    <Button asChild variant="ghost" size="sm" className="min-h-[44px] -ml-2">
      <Link href="/commerce/orders">
        <ArrowLeft className="mr-1.5 h-4 w-4" /> Back to orders
      </Link>
    </Button>
  );

  if (error) {
    return (
      <div className="space-y-4">
        {back}
        <Alert variant="destructive">
          <AlertCircle className="h-4 w-4" />
          <AlertTitle>{error.status === 404 ? 'Order not found' : 'Could not load the order'}</AlertTitle>
          <AlertDescription className="space-y-2">
            {error.status === 404 ? <p>It may belong to another environment, or the link is wrong.</p> : <p>{error.message}</p>}
            {error.status !== 404 && (
              <Button type="button" variant="outline" size="sm" className="min-h-[44px]" onClick={() => void load()}>
                Try again
              </Button>
            )}
          </AlertDescription>
        </Alert>
      </div>
    );
  }

  if (!order) {
    return (
      <div className="space-y-4" aria-busy="true" aria-label="Loading order">
        {back}
        <Skeleton className="h-9 w-48" />
        <div className="grid gap-6 lg:grid-cols-3">
          <Skeleton className="h-72 lg:col-span-2" />
          <Skeleton className="h-72" />
        </div>
      </div>
    );
  }

  const money = (minor: number | null) => formatMoney(minor, order.currency);
  const dashboard = providerDashboardUrl(order);
  const dirtyNotes = notes !== order.notes;

  return (
    <div className="space-y-6">
      <div className="space-y-2">
        {back}
        <div className="flex flex-wrap items-center gap-2">
          <h1 className="text-2xl font-bold">Order {orderLabel(order).slice(1)}</h1>
          <OrderStatusBadge status={order.status} />
          <FulfillmentBadge status={order.fulfillmentStatus} />
          {order.imported ? <TestBadge label="Imported copy" /> : order.testMode && <TestBadge label="Test mode" />}
        </div>
        <p className="text-sm text-muted-foreground">
          Placed {formatDate(order.createdAt)}
          {order.paidAt && ` · paid ${formatDate(order.paidAt)}`} · {providerName(order.provider)}
        </p>
        {order.imported ? (
          <p className="text-sm text-muted-foreground" data-testid="imported-order">
            Copied from another environment by a restore. It is a record only: it has no link to the payment provider and cannot be fulfilled,
            refunded or changed here.
          </p>
        ) : (
          order.testMode && <p className="text-sm text-muted-foreground">Paid in the provider’s test mode: no real money moved.</p>
        )}
      </div>

      <div className="grid gap-6 lg:grid-cols-3">
        <div className="space-y-6 lg:col-span-2">
          <Card>
            <CardHeader>
              <CardTitle className="text-lg">Items</CardTitle>
            </CardHeader>
            <CardContent className="space-y-4">
              <div className="overflow-x-auto">
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>Product</TableHead>
                      <TableHead className="text-right">Price</TableHead>
                      <TableHead className="text-right">Qty</TableHead>
                      <TableHead className="text-right">Total</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {order.lines.map((line, i) => (
                      <TableRow key={`${line.sku}-${i}`}>
                        <TableCell>
                          <div className="font-medium">{line.title}</div>
                          {line.variantTitle && <div className="text-xs text-muted-foreground">{line.variantTitle}</div>}
                          <div className="font-mono text-xs text-muted-foreground">{line.sku}</div>
                        </TableCell>
                        <TableCell className="text-right tabular-nums">{money(line.unitPrice)}</TableCell>
                        <TableCell className="text-right tabular-nums">{line.quantity}</TableCell>
                        <TableCell className="text-right tabular-nums">{money(line.total)}</TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </div>
              <dl className="ml-auto max-w-xs space-y-1.5">
                <TotalRow label="Subtotal" kind="subtotal" value={money(order.subtotal)} />
                {order.shipping !== null && <TotalRow label="Shipping" kind="shipping" value={money(order.shipping)} />}
                {order.tax !== null && <TotalRow label="Tax" kind="tax" value={money(order.tax)} />}
                <TotalRow label={`Total (${order.currency})`} kind="total" value={money(order.total)} strong />
              </dl>
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle className="text-lg">Timeline</CardTitle>
            </CardHeader>
            <CardContent>
              {order.events.length === 0 ? (
                <p className="text-sm text-muted-foreground">No events yet.</p>
              ) : (
                <ol aria-label="Timeline" className="relative space-y-4 border-l pl-5">
                  {order.events.map((event) => (
                    <li key={event.id} className="relative">
                      <span className="absolute -left-[25px] top-1.5 h-2.5 w-2.5 rounded-full border-2 border-background bg-primary" aria-hidden />
                      <p className="text-sm font-medium">{eventLabel(event.type)}</p>
                      {event.message && <p className="text-sm text-muted-foreground">{event.message}</p>}
                      <p className="text-xs text-muted-foreground">
                        {formatDate(event.createdAt)}
                        {event.actor && ` · ${event.actor}`}
                      </p>
                    </li>
                  ))}
                </ol>
              )}
            </CardContent>
          </Card>
        </div>

        <div className="space-y-6">
          <Card>
            <CardHeader>
              <CardTitle className="text-lg">Fulfilment</CardTitle>
            </CardHeader>
            <CardContent className="space-y-2">
              <label className="block space-y-1 text-sm">
                <span className="font-medium">Fulfilment status</span>
                <NativeSelect className="h-11" value={order.fulfillmentStatus} disabled={savingFulfillment || order.imported === true} onChange={(e) => void setFulfillment(e.target.value as FulfillmentStatus)}>
                  {FULFILLMENT_STATUSES.map((s) => (
                    <option key={s} value={s}>
                      {humanize(s)}
                    </option>
                  ))}
                </NativeSelect>
              </label>
              {order.status !== 'paid' && <p className="text-xs text-muted-foreground">This order is {order.status}; usually only paid orders are fulfilled.</p>}
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle className="text-lg">Customer</CardTitle>
            </CardHeader>
            <CardContent className="space-y-4 text-sm">
              <div className="space-y-0.5">
                <div className="font-medium">{order.name ?? 'No name given'}</div>
                {order.email ? (
                  <a href={`mailto:${order.email}`} className="inline-flex min-h-[44px] items-center break-all text-primary hover:underline">
                    {order.email}
                  </a>
                ) : (
                  <div className="text-muted-foreground">No email</div>
                )}
              </div>
              <div>
                <h3 className="mb-1 font-medium">Shipping address</h3>
                {order.shippingAddress ? <AddressLines address={order.shippingAddress} /> : <p className="text-muted-foreground">None collected</p>}
              </div>
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle className="text-lg">Payment</CardTitle>
            </CardHeader>
            <CardContent className="space-y-2 text-sm">
              <div className="flex justify-between gap-2">
                <span className="text-muted-foreground">Provider</span>
                <span>{providerName(order.provider)}</span>
              </div>
              {order.providerRef && (
                <div className="flex justify-between gap-2">
                  <span className="text-muted-foreground">Reference</span>
                  <code className="break-all rounded bg-muted px-1.5 py-0.5 text-xs">{order.providerRef}</code>
                </div>
              )}
              {dashboard && (
                <a href={dashboard} target="_blank" rel="noopener noreferrer" className="inline-flex min-h-[44px] items-center gap-1 text-primary hover:underline">
                  Open in {providerName(order.provider)} <ExternalLink className="h-3.5 w-3.5" aria-hidden />
                </a>
              )}
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle className="text-lg">Notes</CardTitle>
            </CardHeader>
            <CardContent className="space-y-2">
              <label className="block space-y-1 text-sm">
                <span className="sr-only">Notes</span>
                <Textarea value={notes} onChange={(e) => setNotes(e.target.value)} rows={4} maxLength={5000} placeholder="Internal notes (not shown to the customer)" />
              </label>
              <Button type="button" className="min-h-[44px]" disabled={!dirtyNotes || savingNotes} onClick={() => void saveNotes()}>
                {savingNotes && <Loader2 className="mr-1.5 h-4 w-4 animate-spin" />}
                Save notes
              </Button>
            </CardContent>
          </Card>
        </div>
      </div>
    </div>
  );
}
