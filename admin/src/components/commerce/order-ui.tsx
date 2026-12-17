'use client';

/** Badges and labels shared by the orders list and detail (spec 057). Light and dark mode. */
import { FlaskConical } from 'lucide-react';
import { humanize } from '@/components/forms/ui';
import { cn } from '@/lib/utils';

const badge = 'inline-flex items-center gap-1 whitespace-nowrap rounded-full border px-2 py-0.5 text-xs font-medium';

const STATUS_STYLE: Record<string, string> = {
  pending: 'bg-amber-500/15 text-amber-800 border-amber-500/30 dark:text-amber-200',
  paid: 'bg-green-500/15 text-green-700 border-green-500/30 dark:text-green-300',
  failed: 'bg-destructive/10 text-destructive border-destructive/30',
  canceled: 'bg-muted text-muted-foreground border-border',
  refunded: 'bg-violet-500/15 text-violet-800 border-violet-500/30 dark:text-violet-200',
};

const FULFILLMENT_STYLE: Record<string, string> = {
  unfulfilled: 'bg-secondary text-secondary-foreground border-border',
  fulfilled: 'bg-sky-500/15 text-sky-800 border-sky-500/30 dark:text-sky-200',
  returned: 'bg-orange-500/15 text-orange-800 border-orange-500/30 dark:text-orange-200',
};

export function OrderStatusBadge({ status, className }: { status: string; className?: string }) {
  return <span className={cn(badge, STATUS_STYLE[status] ?? STATUS_STYLE.canceled, className)}>{humanize(status)}</span>;
}

export function FulfillmentBadge({ status, className }: { status: string; className?: string }) {
  return <span className={cn(badge, FULFILLMENT_STYLE[status] ?? FULFILLMENT_STYLE.unfulfilled, className)}>{humanize(status)}</span>;
}

/** Marks an order paid in a provider sandbox: no real money moved. */
export function TestBadge({ label = 'Test', className }: { label?: string; className?: string }) {
  return (
    <span className={cn(badge, 'border-dashed border-amber-500/50 bg-amber-500/10 text-amber-800 dark:text-amber-200', className)} title="Paid in the provider's test mode; no real money moved">
      <FlaskConical className="h-3 w-3" aria-hidden />
      {label}
    </span>
  );
}

const EVENT_LABELS: Record<string, string> = {
  'order.created': 'Order created',
  'order.paid': 'Payment received',
  'order.failed': 'Payment failed',
  'order.refunded': 'Refunded',
  'order.canceled': 'Canceled',
  'order.fulfilled': 'Fulfilled',
  'order.returned': 'Returned',
  'order.unfulfilled': 'Marked unfulfilled',
  'order.note': 'Note added',
  'order.notes_updated': 'Notes updated',
  'order.fulfillment_changed': 'Fulfilment changed',
};

export const eventLabel = (type: string) => EVENT_LABELS[type] ?? humanize(type.replace(/^order\./, ''));

/** "#1001", or the start of the id when the API has no order number. */
export const orderLabel = (o: { number: string | null; id: string }) => `#${o.number ?? o.id.slice(0, 8)}`;
