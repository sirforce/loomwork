'use client';

import { useState } from 'react';
import { ArrowDown, ArrowUp, Copy, GripVertical, Trash2 } from 'lucide-react';
import { cn } from '@/lib/utils';
import { STATUS_INFO, bannerName, bannerStatus, plainText, type BannerStatus, type SiteBanner } from '@/lib/banners/model';
import { browserTimeZone, formatInZone } from '@/lib/banners/time';

const CHIP: Record<BannerStatus, string> = {
  live: 'bg-emerald-500/15 text-emerald-800 dark:text-emerald-300',
  scheduled: 'bg-sky-500/15 text-sky-800 dark:text-sky-300',
  ended: 'bg-muted text-muted-foreground',
  draft: 'bg-amber-500/15 text-amber-900 dark:text-amber-300',
};

export function StatusChip({ status }: { status: BannerStatus }) {
  return (
    <span className={cn('inline-flex shrink-0 items-center rounded-full px-2 py-0.5 text-xs font-medium', CHIP[status])} title={STATUS_INFO[status].description}>
      <span>{STATUS_INFO[status].label}</span>
      <span className="sr-only">. {STATUS_INFO[status].description}</span>
    </span>
  );
}

function windowText(b: SiteBanner): string | null {
  const tz = b.timezone || browserTimeZone();
  const zone = tz.replace(/_/g, ' ');
  if (b.starts_at && b.ends_at) return `${formatInZone(b.starts_at, tz)} – ${formatInZone(b.ends_at, tz)} (${zone})`;
  if (b.starts_at) return `From ${formatInZone(b.starts_at, tz)} (${zone})`;
  if (b.ends_at) return `Until ${formatInZone(b.ends_at, tz)} (${zone})`;
  return null;
}

export interface BannerListItem {
  key: string;
  banner: SiteBanner;
  hasErrors: boolean;
}

interface BannerListProps {
  items: BannerListItem[];
  selectedKey: string | null;
  canEdit: boolean;
  now: Date;
  onSelect: (key: string) => void;
  onMove: (from: number, to: number) => void;
  onDuplicate: (key: string) => void;
  onDelete: (key: string) => void;
}

const iconButton =
  'inline-flex h-11 w-11 items-center justify-center rounded-md text-muted-foreground hover:bg-muted hover:text-foreground disabled:pointer-events-none disabled:opacity-40';

export function BannerList({ items, selectedKey, canEdit, now, onSelect, onMove, onDuplicate, onDelete }: BannerListProps) {
  const [dragFrom, setDragFrom] = useState<number | null>(null);
  const [dragOver, setDragOver] = useState<number | null>(null);

  return (
    <ol aria-label="Banners in display order" className="space-y-2">
      {items.map(({ key, banner, hasErrors }, index) => {
        const name = bannerName(banner);
        const status = bannerStatus(banner, now);
        const when = windowText(banner);
        const selected = key === selectedKey;
        return (
          <li
            key={key}
            data-banner-id={banner.id}
            draggable={canEdit}
            onDragStart={(e) => {
              setDragFrom(index);
              try {
                e.dataTransfer.effectAllowed = 'move';
                e.dataTransfer.setData('text/plain', banner.id);
              } catch {
                // Some environments have no data transfer; the index is enough
              }
            }}
            onDragOver={(e) => {
              if (dragFrom === null) return;
              e.preventDefault();
              setDragOver(index);
            }}
            onDragLeave={() => setDragOver((o) => (o === index ? null : o))}
            onDrop={(e) => {
              e.preventDefault();
              if (dragFrom !== null) onMove(dragFrom, index);
              setDragFrom(null);
              setDragOver(null);
            }}
            onDragEnd={() => {
              setDragFrom(null);
              setDragOver(null);
            }}
            className={cn(
              'flex items-stretch gap-1 rounded-lg border bg-card p-1 transition-colors',
              selected && 'border-primary ring-1 ring-primary',
              dragOver === index && dragFrom !== index && 'border-dashed border-primary bg-primary/5',
              dragFrom === index && 'opacity-60'
            )}
          >
            {canEdit && (
              <span className="hidden cursor-grab items-center px-1 text-muted-foreground sm:flex" aria-hidden title="Drag to reorder">
                <GripVertical className="h-4 w-4" />
              </span>
            )}
            <button
              type="button"
              aria-label={`Edit: ${name}`}
              aria-current={selected ? 'true' : undefined}
              onClick={() => onSelect(key)}
              className="min-h-[44px] min-w-0 flex-1 rounded-md px-2 py-1.5 text-left hover:bg-muted/60"
            >
              <span className="flex flex-wrap items-center gap-2">
                <span className="min-w-0 truncate font-medium">{name}</span>
                <StatusChip status={status} />
                {hasErrors && <span className="rounded-full bg-destructive/10 px-2 py-0.5 text-xs font-medium text-destructive">Needs fixing</span>}
              </span>
              {banner.title && banner.message && <span className="mt-0.5 block truncate text-xs text-muted-foreground">{plainText(banner.message)}</span>}
              <span className="mt-0.5 block text-xs text-muted-foreground">
                {banner.scope === 'pages' ? `${(banner.paths ?? []).length} page rule${(banner.paths ?? []).length === 1 ? '' : 's'}` : 'Whole site'} · {banner.tone}
                {when ? ` · ${when}` : ''}
              </span>
            </button>
            <div className="flex shrink-0 flex-wrap items-center justify-end">
              <button type="button" className={iconButton} aria-label={`Move up: ${name}`} disabled={!canEdit || index === 0} onClick={() => onMove(index, index - 1)}>
                <ArrowUp className="h-4 w-4" aria-hidden />
              </button>
              <button type="button" className={iconButton} aria-label={`Move down: ${name}`} disabled={!canEdit || index === items.length - 1} onClick={() => onMove(index, index + 1)}>
                <ArrowDown className="h-4 w-4" aria-hidden />
              </button>
              <button type="button" className={iconButton} aria-label={`Duplicate: ${name}`} disabled={!canEdit} onClick={() => onDuplicate(key)}>
                <Copy className="h-4 w-4" aria-hidden />
              </button>
              <button type="button" className={cn(iconButton, 'hover:text-destructive')} aria-label={`Delete: ${name}`} disabled={!canEdit} onClick={() => onDelete(key)}>
                <Trash2 className="h-4 w-4" aria-hidden />
              </button>
            </div>
          </li>
        );
      })}
    </ol>
  );
}
