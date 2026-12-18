/**
 * CSV export of submissions (spec 053). Every cell is quoted when needed, and cells that a spreadsheet would run
 * as a formula (starting with = + - @ tab or CR) get a leading single quote.
 */
import { displayValue, isDisplay, type FormDefinition } from '@loomwork-cms/forms';

export interface CsvRow {
  id: string;
  createdAt: Date;
  status: string;
  disposition: string | null;
  assignee: string | null;
  tags: string[];
  score: number | null;
  spam: boolean;
  answers: unknown;
  hidden: unknown;
  meta: unknown;
}

const FORMULA = /^[=+\-@\t\r]/;

export function csvCell(value: unknown): string {
  if (value === null || value === undefined) return '';
  if (typeof value === 'number' || typeof value === 'boolean') return String(value);
  let s = String(value);
  if (FORMULA.test(s)) s = `'${s}`;
  return /[",\r\n']/.test(s) || s !== s.trim() ? `"${s.replace(/"/g, '""')}"` : s;
}

export function toCsv(def: FormDefinition, rows: CsvRow[]): string {
  const fields = def.fields.filter((f) => !isDisplay(f) && f.type !== 'hidden');
  const hiddenKeys = def.fields.filter((f) => f.type === 'hidden').map((f) => f.key);
  const header = ['id', 'created_at', 'status', 'disposition', 'assignee', 'tags', 'score', 'spam', ...fields.map((f) => f.label ?? f.key), ...hiddenKeys, 'page_url'];
  const lines = [header.map(csvCell).join(',')];
  for (const r of rows) {
    const answers = (r.answers ?? {}) as Record<string, unknown>;
    const hidden = (r.hidden ?? {}) as Record<string, unknown>;
    const meta = (r.meta ?? {}) as Record<string, unknown>;
    lines.push(
      [
        r.id,
        r.createdAt.toISOString(),
        r.status,
        r.disposition,
        r.assignee,
        r.tags.join('; '),
        r.score,
        r.spam,
        ...fields.map((f) => (answers[f.key] === undefined ? '' : displayValue(f, answers[f.key]))),
        ...hiddenKeys.map((k) => hidden[k] ?? answers[k] ?? ''),
        meta.page_url ?? '',
      ]
        .map(csvCell)
        .join(',')
    );
  }
  return lines.join('\r\n') + '\r\n';
}
