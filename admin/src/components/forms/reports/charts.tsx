'use client';

/**
 * Small hand-written SVG charts for form reports. One hue (the theme's primary)
 * for magnitude, thin marks with rounded data ends, recessive axes, a hover
 * readout, and a visually hidden table for screen readers. Colors come from the
 * theme tokens, so light and dark mode both work.
 */
import { useId, useState } from 'react';
import { cn } from '@/lib/utils';

export interface Datum {
  label: string;
  value: number;
}

const fmt = (n: number) => (Number.isInteger(n) ? n.toLocaleString() : n.toLocaleString(undefined, { maximumFractionDigits: 1 }));

/** A table only screen readers see: the text equivalent of a chart. */
export function SrTable({ caption, rows, headers = ['Item', 'Value'] }: { caption: string; rows: Array<[string, string | number]>; headers?: [string, string] }) {
  return (
    <table className="sr-only">
      <caption>{caption}</caption>
      <thead>
        <tr>
          <th scope="col">{headers[0]}</th>
          <th scope="col">{headers[1]}</th>
        </tr>
      </thead>
      <tbody>
        {rows.map(([a, b], i) => (
          <tr key={i}>
            <th scope="row">{a}</th>
            <td>{typeof b === 'number' ? fmt(b) : b}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

/** Horizontal bars with labels and values (choices, statuses). */
export function HBarChart({ data, title, total }: { data: Datum[]; title: string; total?: number }) {
  const max = Math.max(1, ...data.map((d) => d.value));
  const sum = total ?? data.reduce((a, d) => a + d.value, 0);
  return (
    <figure className="space-y-2" aria-label={title}>
      <ul className="space-y-2" aria-hidden>
        {data.map((d) => {
          const pct = sum ? Math.round((d.value / sum) * 100) : 0;
          return (
            <li key={d.label} className="group" title={`${d.label}: ${fmt(d.value)} (${pct}%)`}>
              <div className="mb-1 flex items-baseline justify-between gap-2 text-sm">
                <span className="truncate">{d.label}</span>
                <span className="shrink-0 tabular-nums text-muted-foreground">
                  {fmt(d.value)} <span className="text-xs">({pct}%)</span>
                </span>
              </div>
              <div className="h-2 rounded-full bg-muted">
                <div className="h-2 rounded-full bg-primary transition-all group-hover:bg-primary/80" style={{ width: `${(d.value / max) * 100}%`, minWidth: d.value ? 4 : 0 }} />
              </div>
            </li>
          );
        })}
      </ul>
      <SrTable caption={title} rows={data.map((d) => [d.label, d.value])} headers={['Answer', 'Responses']} />
    </figure>
  );
}

/** Vertical columns for a distribution (ratings, NPS, numbers). */
export function ColumnChart({ data, title, height = 120, tone }: { data: Datum[]; title: string; height?: number; tone?: (d: Datum) => string }) {
  const [hover, setHover] = useState<number | null>(null);
  const max = Math.max(1, ...data.map((d) => d.value));
  const w = 100 / Math.max(1, data.length);
  const gap = Math.min(2, w * 0.2);
  return (
    <figure aria-label={title} className="relative">
      <svg viewBox={`0 0 100 ${height}`} preserveAspectRatio="none" className="h-32 w-full overflow-visible" role="img" aria-hidden>
        <line x1="0" x2="100" y1={height} y2={height} className="stroke-border" strokeWidth="1" vectorEffect="non-scaling-stroke" />
        {data.map((d, i) => {
          const h = (d.value / max) * (height - 4);
          return (
            <g key={d.label} onMouseEnter={() => setHover(i)} onMouseLeave={() => setHover(null)}>
              <rect x={i * w} y={0} width={w} height={height} fill="transparent" />
              <rect
                x={i * w + gap / 2}
                y={height - h}
                width={w - gap}
                height={h}
                rx={1}
                className={cn(tone ? tone(d) : 'fill-primary', hover !== null && hover !== i && 'opacity-60')}
              />
            </g>
          );
        })}
      </svg>
      <div className="mt-1 flex text-[11px] tabular-nums text-muted-foreground" aria-hidden>
        {data.map((d) => (
          <span key={d.label} className="flex-1 truncate text-center">
            {d.label}
          </span>
        ))}
      </div>
      {hover !== null && data[hover] && (
        <div className="pointer-events-none absolute -top-2 left-1/2 -translate-x-1/2 rounded-md border bg-popover px-2 py-1 text-xs text-popover-foreground shadow" aria-hidden>
          {data[hover]!.label}: <span className="font-semibold tabular-nums">{fmt(data[hover]!.value)}</span>
        </div>
      )}
      <SrTable caption={title} rows={data.map((d) => [d.label, d.value])} headers={['Value', 'Responses']} />
    </figure>
  );
}

/** Daily submissions as an area line with a crosshair readout. */
export function TimeSeriesChart({ data, title }: { data: Array<{ day: string; value: number }>; title: string }) {
  const id = useId().replace(/:/g, '');
  const [hover, setHover] = useState<number | null>(null);
  const W = 600;
  const H = 160;
  const pad = { l: 28, r: 8, t: 10, b: 22 };
  const max = Math.max(1, ...data.map((d) => d.value));
  const nice = Math.max(1, Math.ceil(max / 4)) * 4;
  const x = (i: number) => pad.l + (data.length <= 1 ? 0 : (i / (data.length - 1)) * (W - pad.l - pad.r));
  const y = (v: number) => pad.t + (1 - v / nice) * (H - pad.t - pad.b);
  const line = data.map((d, i) => `${i ? 'L' : 'M'}${x(i).toFixed(1)},${y(d.value).toFixed(1)}`).join(' ');
  const area = data.length ? `${line} L${x(data.length - 1)},${y(0)} L${x(0)},${y(0)} Z` : '';
  const ticks = [0, nice / 2, nice];
  const short = (d: string) => new Date(`${d}T00:00:00`).toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
  const labelEvery = Math.max(1, Math.ceil(data.length / 6));
  const total = data.reduce((a, d) => a + d.value, 0);

  if (!data.length) return <p className="py-8 text-center text-sm text-muted-foreground">No data for this period.</p>;

  return (
    <figure aria-label={title} className="relative">
      <svg
        viewBox={`0 0 ${W} ${H}`}
        className="h-44 w-full"
        role="img"
        aria-label={`${title}: ${total} in total`}
        onMouseLeave={() => setHover(null)}
        onMouseMove={(e) => {
          const r = (e.currentTarget as SVGSVGElement).getBoundingClientRect();
          const px = ((e.clientX - r.left) / r.width) * W;
          const i = Math.round(((px - pad.l) / (W - pad.l - pad.r)) * (data.length - 1));
          setHover(Math.max(0, Math.min(data.length - 1, i)));
        }}
      >
        <defs>
          <linearGradient id={`fill-${id}`} x1="0" x2="0" y1="0" y2="1">
            <stop offset="0%" stopColor="hsl(var(--primary))" stopOpacity="0.25" />
            <stop offset="100%" stopColor="hsl(var(--primary))" stopOpacity="0" />
          </linearGradient>
        </defs>
        {ticks.map((t) => (
          <g key={t}>
            <line x1={pad.l} x2={W - pad.r} y1={y(t)} y2={y(t)} className="stroke-border" strokeDasharray={t ? '2 4' : undefined} />
            <text x={pad.l - 6} y={y(t) + 3} textAnchor="end" className="fill-muted-foreground text-[10px]">
              {fmt(t)}
            </text>
          </g>
        ))}
        <path d={area} fill={`url(#fill-${id})`} />
        <path d={line} fill="none" stroke="hsl(var(--primary))" strokeWidth="2" strokeLinejoin="round" strokeLinecap="round" />
        {data.map((d, i) =>
          i % labelEvery === 0 || i === data.length - 1 ? (
            <text key={d.day} x={x(i)} y={H - 6} textAnchor={i === 0 ? 'start' : i === data.length - 1 ? 'end' : 'middle'} className="fill-muted-foreground text-[10px]">
              {short(d.day)}
            </text>
          ) : null
        )}
        {hover !== null && data[hover] && (
          <g>
            <line x1={x(hover)} x2={x(hover)} y1={pad.t} y2={y(0)} className="stroke-muted-foreground" strokeDasharray="3 3" />
            <circle cx={x(hover)} cy={y(data[hover]!.value)} r="4.5" fill="hsl(var(--primary))" stroke="hsl(var(--card))" strokeWidth="2" />
          </g>
        )}
      </svg>
      {hover !== null && data[hover] && (
        <div className="pointer-events-none absolute top-0 rounded-md border bg-popover px-2 py-1 text-xs text-popover-foreground shadow" style={{ left: `clamp(0px, calc(${(x(hover) / W) * 100}% - 3rem), calc(100% - 7rem))` }} aria-hidden>
          {short(data[hover]!.day)}: <span className="font-semibold tabular-nums">{fmt(data[hover]!.value)}</span>
        </div>
      )}
      <SrTable caption={title} rows={data.map((d) => [d.day, d.value])} headers={['Day', 'Submissions']} />
    </figure>
  );
}

/** Views → starts → submissions, each bar showing its share of views and the step's conversion. */
export function Funnel({ steps, title }: { steps: Datum[]; title: string }) {
  const top = Math.max(1, steps[0]?.value ?? 1);
  return (
    <figure aria-label={title}>
      <ol className="space-y-3" aria-hidden>
        {steps.map((s, i) => {
          const prev = steps[i - 1]?.value;
          const conv = prev ? Math.round((s.value / prev) * 100) : null;
          return (
            <li key={s.label}>
              <div className="mb-1 flex items-baseline justify-between text-sm">
                <span className="font-medium">{s.label}</span>
                <span className="tabular-nums text-muted-foreground">
                  {fmt(s.value)}
                  {conv !== null && <span className="ml-2 text-xs">{conv}% of previous</span>}
                </span>
              </div>
              <div className="h-6 rounded-md bg-muted">
                <div className="h-6 rounded-md bg-primary" style={{ width: `${(s.value / top) * 100}%`, minWidth: s.value ? 4 : 0, opacity: 1 - i * 0.18 }} />
              </div>
            </li>
          );
        })}
      </ol>
      <SrTable caption={title} rows={steps.map((s) => [s.label, s.value])} headers={['Stage', 'Count']} />
    </figure>
  );
}

/** Detractors / passives / promoters as one segmented bar with labels. */
export function NpsBar({ promoters, passives, detractors, score }: { promoters: number; passives: number; detractors: number; score: number }) {
  const total = Math.max(1, promoters + passives + detractors);
  const parts = [
    { label: 'Detractors (0-6)', value: detractors, cls: 'bg-red-500 dark:bg-red-400' },
    { label: 'Passives (7-8)', value: passives, cls: 'bg-muted-foreground/40' },
    { label: 'Promoters (9-10)', value: promoters, cls: 'bg-green-600 dark:bg-green-400' },
  ];
  return (
    <figure aria-label={`Net Promoter Score ${score}`}>
      <p className="mb-2 text-sm">
        NPS <span className="font-display text-2xl font-semibold tabular-nums">{score > 0 ? `+${Math.round(score)}` : Math.round(score)}</span>
      </p>
      <div className="flex h-3 gap-0.5 overflow-hidden rounded-full" aria-hidden>
        {parts.map((p) => (p.value ? <div key={p.label} className={p.cls} style={{ width: `${(p.value / total) * 100}%` }} title={`${p.label}: ${p.value}`} /> : null))}
      </div>
      <ul className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted-foreground">
        {parts.map((p) => (
          <li key={p.label} className="flex items-center gap-1.5">
            <span className={cn('h-2 w-2 rounded-full', p.cls)} aria-hidden />
            {p.label}: <span className="tabular-nums text-foreground">{p.value}</span> ({Math.round((p.value / total) * 100)}%)
          </li>
        ))}
      </ul>
    </figure>
  );
}
