/**
 * Form reports (spec 053): totals by status and disposition, a daily series, the views → starts → submissions
 * funnel, and a summary for each field. Spam and partial entries are counted but left out of everything else.
 */
import { isDisplay, type Field, type FormDefinition } from '@loomwork-cms/forms';

export interface ReportRow {
  createdAt: Date;
  status: string;
  disposition: string | null;
  spam: boolean;
  partial: boolean;
  answers: unknown;
}

export interface StatRow {
  day: Date;
  views: number;
  starts: number;
  submissions: number;
}

export interface FieldSummary {
  key: string;
  label: string;
  type: string;
  answered: number;
  choices?: Array<{ value: string; label: string; count: number }>;
  numeric?: {
    average: number | null;
    median: number | null;
    min: number | null;
    max: number | null;
    distribution: Array<{ value: number | string; count: number }>;
  };
  nps?: { score: number | null; promoters: number; passives: number; detractors: number };
  recent?: Array<{ value: string; at: string }>;
}

const CHOICE = new Set(['single_choice', 'multi_choice', 'dropdown', 'yes_no']);
const NUMERIC = new Set(['number', 'rating', 'scale', 'nps', 'calculation']);
const TEXT = new Set(['short_text', 'long_text']);
const RECENT = 10;

const dayKey = (d: Date) => d.toISOString().slice(0, 10);
const round = (n: number, places = 2) => Math.round(n * 10 ** places) / 10 ** places;

function median(sorted: number[]): number | null {
  if (!sorted.length) return null;
  const m = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[m]! : (sorted[m - 1]! + sorted[m]!) / 2;
}

function summarize(f: Field, entries: Array<{ value: unknown; at: Date }>): FieldSummary {
  const given = entries.filter(({ value: v }) => v !== undefined && v !== null && !(Array.isArray(v) && v.length === 0) && v !== '');
  const present = given.map((e) => e.value);
  const base: FieldSummary = { key: f.key, label: f.label ?? f.key, type: f.type, answered: present.length };

  if (CHOICE.has(f.type)) {
    const options = f.type === 'yes_no' ? [{ value: 'true', label: 'Yes' }, { value: 'false', label: 'No' }] : (f.options ?? []);
    const counts = new Map(options.map((o) => [o.value, 0]));
    for (const v of present) for (const x of Array.isArray(v) ? v : [v]) counts.set(String(x), (counts.get(String(x)) ?? 0) + 1);
    return {
      ...base,
      choices: [...counts.entries()].map(([value, count]) => ({ value, label: options.find((o) => o.value === value)?.label ?? value, count })),
    };
  }

  if (NUMERIC.has(f.type)) {
    const nums = present.map(Number).filter((n) => Number.isFinite(n)).sort((a, b) => a - b);
    const numeric: NonNullable<FieldSummary['numeric']> = {
      average: nums.length ? round(nums.reduce((a, b) => a + b, 0) / nums.length) : null,
      median: median(nums),
      min: nums[0] ?? null,
      max: nums[nums.length - 1] ?? null,
      distribution: [],
    };
    const out: FieldSummary = { ...base, numeric };
    const scale: [number, number] | null =
      f.type === 'nps' ? [0, 10] : f.type === 'rating' ? [1, f.max ?? 5] : f.type === 'scale' ? [f.min ?? 1, f.max ?? 10] : null;
    if (scale && scale[1] - scale[0] <= 20) {
      numeric.distribution = Array.from({ length: scale[1] - scale[0] + 1 }, (_, i) => ({ value: scale[0] + i, count: nums.filter((n) => n === scale[0] + i).length }));
    } else if (nums.length) {
      // Up to 10 equal-width buckets, labelled "low–high"
      const lo = nums[0]!;
      const hi = nums[nums.length - 1]!;
      const buckets = lo === hi ? 1 : Math.min(10, nums.length);
      const width = (hi - lo) / buckets || 1;
      numeric.distribution = Array.from({ length: buckets }, (_, i) => {
        const a = lo + i * width;
        const b = i === buckets - 1 ? hi : lo + (i + 1) * width;
        return { value: `${round(a)}–${round(b)}`, count: nums.filter((n) => n >= a && (i === buckets - 1 ? n <= b : n < b)).length };
      });
    }
    if (f.type === 'nps') {
      const promoters = nums.filter((n) => n >= 9).length;
      const detractors = nums.filter((n) => n <= 6).length;
      out.nps = {
        score: nums.length ? Math.round(((promoters - detractors) / nums.length) * 100) : null,
        promoters,
        passives: nums.length - promoters - detractors,
        detractors,
      };
    }
    return out;
  }

  if (TEXT.has(f.type)) {
    return { ...base, recent: given.slice(-RECENT).reverse().map((e) => ({ value: String(e.value).slice(0, 500), at: e.at.toISOString() })) };
  }
  return base;
}

export function buildReport(def: FormDefinition, rows: ReportRow[], stats: StatRow[], range: { from: Date; to: Date }) {
  const real = rows.filter((r) => !r.spam && !r.partial).sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime());
  const byStatus: Record<string, number> = {};
  const byDisposition: Record<string, number> = {};
  for (const r of real) {
    byStatus[r.status] = (byStatus[r.status] ?? 0) + 1;
    const d = r.disposition ?? 'none';
    byDisposition[d] = (byDisposition[d] ?? 0) + 1;
  }

  // Daily series: every day in the range (UTC), at most 366 days
  const daily: Array<{ day: string; submissions: number; views: number; starts: number }> = [];
  const start = new Date(Date.UTC(range.from.getUTCFullYear(), range.from.getUTCMonth(), range.from.getUTCDate()));
  for (let d = start; d <= range.to && daily.length < 366; d = new Date(d.getTime() + 86_400_000)) {
    daily.push({ day: dayKey(d), submissions: 0, views: 0, starts: 0 });
  }
  const at = new Map(daily.map((d) => [d.day, d]));
  for (const r of real) {
    const d = at.get(dayKey(r.createdAt));
    if (d) d.submissions++;
  }
  let views = 0;
  let starts = 0;
  for (const s of stats) {
    views += s.views;
    starts += s.starts;
    const d = at.get(dayKey(s.day));
    if (d) {
      d.views += s.views;
      d.starts += s.starts;
    }
  }

  const answers = real.map((r) => ({ at: r.createdAt, a: (r.answers ?? {}) as Record<string, unknown> }));
  const completion = starts ? round(real.length / starts, 4) : null;
  return {
    range: { from: range.from.toISOString(), to: range.to.toISOString() },
    totals: {
      submissions: real.length,
      spam: rows.filter((r) => r.spam).length,
      partial: rows.filter((r) => r.partial && !r.spam).length,
      by_status: byStatus,
      by_disposition: byDisposition,
    },
    views,
    starts,
    completion_rate: completion,
    daily,
    funnel: {
      views,
      starts,
      submissions: real.length,
      start_rate: views ? round(starts / views, 4) : null,
      completion_rate: completion,
    },
    fields: def.fields.filter((f) => !isDisplay(f) && f.type !== 'hidden').map((f) => summarize(f, answers.map((x) => ({ value: x.a[f.key], at: x.at })))),
  };
}
