/**
 * Stale-draft protection in the editors (spec 076): what a refused save says, and the differences to review.
 */
import { CMSApiError } from '@/lib/cms-api';

export interface StaleDraft {
  /** The version the item is at now: the base of a save that keeps mine */
  currentVersion: number;
  savedAt: string | null;
  savedBy: string | null;
  changedFields: string[];
}

/** The refusal of a save made from an older version than the newest, or null for any other error */
export function staleFrom(error: unknown): StaleDraft | null {
  if (!(error instanceof CMSApiError) || error.status !== 409 || error.data.code !== 'STALE_DRAFT') return null;
  const d = (error.data.details ?? {}) as { current_version?: unknown; saved_at?: unknown; saved_by?: { name?: unknown } | null; changed_fields?: unknown };
  return {
    currentVersion: typeof d.current_version === 'number' ? d.current_version : 0,
    savedAt: typeof d.saved_at === 'string' ? d.saved_at : null,
    savedBy: typeof d.saved_by?.name === 'string' ? d.saved_by.name : null,
    changedFields: Array.isArray(d.changed_fields) ? d.changed_fields.filter((f): f is string => typeof f === 'string') : [],
  };
}

const at = (iso: string | null): string => {
  if (!iso) return '';
  const date = new Date(iso);
  return Number.isNaN(date.getTime()) ? '' : ` at ${date.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' })}`;
};

/** "Ada saved this page at 2:02 PM while you were editing." */
export function staleWords(stale: StaleDraft, what: string): string {
  return `${stale.savedBy ?? 'Someone'} saved this ${what}${at(stale.savedAt)} while you were editing. Your changes are not saved yet.`;
}

export interface FieldDifference {
  key: string;
  label: string;
  mine: string;
  theirs: string;
}

/** A value as a person can compare it: text as it is (without markup), anything else as compact JSON */
export function shownValue(value: unknown, max = 600): string {
  if (value === undefined || value === null || value === '') return '(empty)';
  const text = typeof value === 'string' ? value.replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim() : JSON.stringify(value);
  if (!text) return '(empty)';
  return text.length > max ? `${text.slice(0, max)}…` : text;
}

const same = (a: unknown, b: unknown): boolean => JSON.stringify(a ?? null) === JSON.stringify(b ?? null) || ((a ?? '') === '' && (b ?? '') === '');

/** The fields whose value in the editor differs from the saved one, in the order of the labels given */
export function fieldDifferences(mine: Record<string, unknown>, theirs: Record<string, unknown>, labels: ReadonlyArray<{ key: string; label: string }>): FieldDifference[] {
  const known = new Set(labels.map((l) => l.key));
  const rest = [...new Set([...Object.keys(mine), ...Object.keys(theirs)])].filter((k) => !known.has(k)).map((key) => ({ key, label: key }));
  return [...labels, ...rest].filter(({ key }) => !same(mine[key], theirs[key])).map(({ key, label }) => ({ key, label, mine: shownValue(mine[key]), theirs: shownValue(theirs[key]) }));
}
