'use client';

import { AlertTriangle } from 'lucide-react';
import { money, reportSummary, type SyncReport } from '@/lib/environment-sync-view';

const n = (count: number, one: string, many = `${one}s`) => `${count} ${count === 1 ? one : many}`;

/**
 * What a preview would do, or what a run did (spec 078): the counts, then everything a person should know
 * before saying yes: prices, stock, orders, schedules whose time has passed, and what was kept on purpose.
 */
export function SyncReportView({ report, target, titles, pastSchedules, onPastSchedule }: {
  report: SyncReport;
  target: string;
  /** Key -> title, to name things in the lists */
  titles: Map<string, string>;
  pastSchedules?: Set<string>;
  onPastSchedule?: (key: string, bring: boolean) => void;
}) {
  const name = (key: string) => titles.get(key) ?? key;
  const { commerce } = report;
  return (
    <div className="space-y-4 text-sm" data-testid="sync-report">
      <p className="font-medium">{reportSummary(report, target)}</p>
      <ul className="list-disc space-y-1 pl-5 text-muted-foreground">
        {report.unchanged.length > 0 && <li>{n(report.unchanged.length, 'thing')} already the same in {target}, or already waiting there as a draft.</li>}
        {report.left.length > 0 && <li>{n(report.left.length, 'thing')} changed in {target} left as {report.left.length === 1 ? 'it is' : 'they are'}.</li>}
        {report.history > 0 && <li>{n(report.history, 'earlier version')} of new content {report.dry_run ? 'come' : 'came'} along as history.</li>}
        {report.notes > 0 && <li>{n(report.notes, 'review note')} {report.dry_run ? 'come' : 'came'} along. Nobody is emailed.</li>}
        {report.schedules.brought > 0 && <li>{n(report.schedules.brought, 'schedule')} {report.dry_run ? 'come' : 'came'} along.</li>}
        {commerce.stock_kept > 0 && <li>Stock in {target} is not changed ({n(commerce.stock_kept, 'variant')}).</li>}
        {report.safety_backup && <li>A backup of {target} was made first: “{report.safety_backup.label}”. It is under Settings → Environments → Backups until {new Date(report.safety_backup.expires_at).toLocaleDateString('en-US', { dateStyle: 'medium' })}.</li>}
      </ul>

      {commerce.price_changes.length > 0 && (
        <section aria-label="Price changes">
          <h4 className="mb-1 font-medium">Prices that change in {target}</h4>
          <ul className="space-y-1">
            {commerce.price_changes.map((p) => (
              <li key={p.sku}>{p.product} ({p.sku}): {money(p.from, p.currency)} → <strong>{money(p.to, p.currency)}</strong></li>
            ))}
          </ul>
        </section>
      )}
      {commerce.new_variants.length > 0 && (
        <section aria-label="New variants">
          <h4 className="mb-1 font-medium">New variants, arriving with the source&apos;s stock</h4>
          <ul className="space-y-1">{commerce.new_variants.map((v) => <li key={v.sku}>{v.product} ({v.sku}): {v.stock === null ? 'stock not tracked' : `${v.stock} in stock`}</li>)}</ul>
        </section>
      )}
      {commerce.with_orders.length > 0 && (
        <section aria-label="Products with orders" className="rounded-md border border-amber-500/40 bg-amber-500/10 p-3">
          <h4 className="mb-1 flex items-center gap-2 font-medium"><AlertTriangle className="h-4 w-4" aria-hidden /> Products that have orders in {target}</h4>
          <p className="text-muted-foreground">Orders keep the price and name they were placed with. New orders get what arrives now.</p>
          <ul className="mt-1 space-y-1">{commerce.with_orders.map((p) => <li key={p.product}>{p.product}: {p.skus.join(', ')}</li>)}</ul>
        </section>
      )}
      {(commerce.removed_with_orders?.length ?? 0) > 0 && (
        <section aria-label="Removed products with orders" className="rounded-md border border-destructive/40 bg-destructive/10 p-3">
          <h4 className="mb-1 flex items-center gap-2 font-medium"><AlertTriangle className="h-4 w-4" aria-hidden /> Products {report.dry_run ? 'that would be removed' : 'removed'} while paid orders wait to be fulfilled</h4>
          <p className="text-muted-foreground">The orders keep the name and price they were placed with, and can still be fulfilled. The product is no longer for sale in {target}.</p>
          <ul className="mt-1 space-y-1">{commerce.removed_with_orders!.map((p) => <li key={p.product}>{p.product}: {p.skus.join(', ')}</li>)}</ul>
        </section>
      )}
      {report.schedules.past.length > 0 && (
        <section aria-label="Schedules in the past">
          <h4 className="mb-1 font-medium">Schedules whose time has passed</h4>
          <p className="text-muted-foreground">They are not brought, because they would run at once. Tick one to bring it anyway.</p>
          <ul className="mt-1 space-y-1">
            {report.schedules.past.map((key) => (
              <li key={key}>
                <label className="flex min-h-11 items-center gap-2">
                  <input type="checkbox" className="h-4 w-4" disabled={!onPastSchedule} checked={pastSchedules?.has(key) ?? false} onChange={(e) => onPastSchedule?.(key, e.target.checked)} />
                  {name(key)}
                </label>
              </li>
            ))}
          </ul>
        </section>
      )}
      {report.kept.length > 0 && (
        <section aria-label="Kept">
          <h4 className="mb-1 font-medium">Not removed</h4>
          <ul className="space-y-1">{report.kept.map((k) => <li key={k.key}><strong>{name(k.key)}</strong>: {k.reason}</li>)}</ul>
        </section>
      )}
      {(report.warnings.length > 0 || report.record_warning) && (
        <section aria-label="Notes">
          <h4 className="mb-1 font-medium">Notes</h4>
          <ul className="list-disc space-y-1 pl-5 text-muted-foreground">
            {report.record_warning && <li>{report.record_warning}</li>}
            {report.warnings.map((w, i) => <li key={i}>{w}</li>)}
          </ul>
        </section>
      )}
    </div>
  );
}
