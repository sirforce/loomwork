/**
 * The builder's field catalog: palette groups, labels, defaults for new fields,
 * widths on the 12-column grid, and which operators make sense per field type.
 */
import type { Field, FieldType, FieldWidth, Operator } from '@loomwork-cms/forms';

export type PaletteGroup = 'basic' | 'choice' | 'contact' | 'advanced' | 'layout';

export interface FieldTypeInfo {
  type: FieldType;
  label: string;
  group: PaletteGroup;
  description: string;
  /** Search keywords besides the label. */
  keywords?: string;
}

export const FIELD_TYPES: FieldTypeInfo[] = [
  { type: 'short_text', label: 'Short text', group: 'basic', description: 'One line of text', keywords: 'input single line' },
  { type: 'long_text', label: 'Long text', group: 'basic', description: 'Paragraphs', keywords: 'textarea paragraph message' },
  { type: 'number', label: 'Number', group: 'basic', description: 'A number with optional limits', keywords: 'quantity amount' },
  { type: 'date', label: 'Date', group: 'basic', description: 'A calendar date', keywords: 'day calendar' },
  { type: 'time', label: 'Time', group: 'basic', description: 'A time of day', keywords: 'clock hour' },
  { type: 'single_choice', label: 'Single choice', group: 'choice', description: 'Pick one (radio buttons)', keywords: 'radio option' },
  { type: 'multi_choice', label: 'Multiple choice', group: 'choice', description: 'Pick several (checkboxes)', keywords: 'checkbox options' },
  { type: 'dropdown', label: 'Dropdown', group: 'choice', description: 'Pick one from a list', keywords: 'select menu' },
  { type: 'yes_no', label: 'Yes / No', group: 'choice', description: 'A yes or no question', keywords: 'boolean toggle' },
  { type: 'rating', label: 'Rating', group: 'choice', description: 'Stars from 1 to max', keywords: 'stars' },
  { type: 'nps', label: 'Net Promoter Score', group: 'choice', description: '0 to 10 likelihood to recommend', keywords: 'nps recommend' },
  { type: 'scale', label: 'Opinion scale', group: 'choice', description: 'A numbered scale with end labels', keywords: 'likert range' },
  { type: 'name', label: 'Name', group: 'contact', description: 'First and last name, with optional parts', keywords: 'person full name' },
  { type: 'email', label: 'Email', group: 'contact', description: 'An email address', keywords: 'mail' },
  { type: 'phone', label: 'Phone', group: 'contact', description: 'A phone number', keywords: 'telephone mobile' },
  { type: 'address', label: 'Address', group: 'contact', description: 'Street, city, region, postal code, country', keywords: 'location postal' },
  { type: 'url', label: 'Website', group: 'contact', description: 'A web address', keywords: 'url link' },
  { type: 'file', label: 'File upload', group: 'advanced', description: 'Images or PDF up to 10 MB', keywords: 'attachment upload resume' },
  { type: 'consent', label: 'Consent', group: 'advanced', description: 'A checkbox that must be ticked', keywords: 'terms privacy gdpr agree' },
  { type: 'calculation', label: 'Calculation', group: 'advanced', description: 'A read-only formula over other fields', keywords: 'formula total price' },
  { type: 'hidden', label: 'Hidden', group: 'advanced', description: 'Filled from the URL or a default', keywords: 'utm query tracking' },
  { type: 'section', label: 'Section', group: 'layout', description: 'Groups and titles part of a page', keywords: 'group divider' },
  { type: 'heading', label: 'Heading', group: 'layout', description: 'A title between fields', keywords: 'title' },
  { type: 'statement', label: 'Statement', group: 'layout', description: 'Text to read, no answer', keywords: 'paragraph info description' },
];

export const PALETTE_GROUPS: Array<{ id: PaletteGroup; label: string }> = [
  { id: 'basic', label: 'Basic' },
  { id: 'choice', label: 'Choice' },
  { id: 'contact', label: 'Contact' },
  { id: 'advanced', label: 'Advanced' },
  { id: 'layout', label: 'Layout' },
];

export const typeInfo = (type: FieldType): FieldTypeInfo =>
  FIELD_TYPES.find((t) => t.type === type) ?? { type, label: type, group: 'basic', description: '' };

export function searchPalette(q: string): FieldTypeInfo[] {
  const s = q.trim().toLowerCase();
  if (!s) return FIELD_TYPES;
  return FIELD_TYPES.filter((t) => `${t.label} ${t.type} ${t.description} ${t.keywords ?? ''}`.toLowerCase().includes(s));
}

export const CHOICE_TYPES = new Set<FieldType>(['single_choice', 'multi_choice', 'dropdown']);
export const DISPLAY_ONLY = new Set<FieldType>(['statement', 'heading', 'section']);
export const NUMERIC_TYPES = new Set<FieldType>(['number', 'rating', 'nps', 'scale', 'calculation']);
export const TEXT_TYPES = new Set<FieldType>(['short_text', 'long_text', 'email', 'phone', 'url']);

export const WIDTHS: Array<{ id: FieldWidth; label: string; cols: number }> = [
  { id: 'quarter', label: '1/4', cols: 3 },
  { id: 'third', label: '1/3', cols: 4 },
  { id: 'half', label: '1/2', cols: 6 },
  { id: 'two_thirds', label: '2/3', cols: 8 },
  { id: 'three_quarters', label: '3/4', cols: 9 },
  { id: 'full', label: 'Full', cols: 12 },
];

export const colsFor = (w: FieldWidth | undefined) => WIDTHS.find((x) => x.id === (w ?? 'full'))?.cols ?? 12;

/** The width whose column count is closest to `cols` (used by drag-to-resize). */
export function widthForCols(cols: number): FieldWidth {
  let best = WIDTHS[WIDTHS.length - 1]!;
  for (const w of WIDTHS) if (Math.abs(w.cols - cols) < Math.abs(best.cols - cols)) best = w;
  return best.id;
}

/** Tailwind classes for each width (static strings so Tailwind keeps them). */
export const WIDTH_CLASS: Record<FieldWidth, string> = {
  quarter: 'col-span-12 sm:col-span-3',
  third: 'col-span-12 sm:col-span-4',
  half: 'col-span-12 sm:col-span-6',
  two_thirds: 'col-span-12 sm:col-span-8',
  three_quarters: 'col-span-12 sm:col-span-9',
  full: 'col-span-12',
};

/** A unique key from a label, e.g. "Your email" → "your_email", "your_email_2". */
export function keyFromLabel(label: string, taken: Iterable<string>): string {
  const used = new Set(taken);
  let base = label
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 32);
  if (!/^[a-z]/.test(base)) base = `field${base ? `_${base}` : ''}`.slice(0, 32);
  if (!used.has(base)) return base;
  for (let i = 2; ; i++) {
    const k = `${base}_${i}`;
    if (!used.has(k)) return k;
  }
}

/** A new field of the given type with sensible defaults. */
export function newField(type: FieldType, taken: Iterable<string>): Field {
  const info = typeInfo(type);
  const label = DISPLAY_ONLY.has(type) ? info.label : info.label === 'Yes / No' ? 'Yes or no?' : info.label;
  const key = keyFromLabel(type === 'hidden' ? 'utm_source' : label, taken);
  const base: Field = { key, type, label };
  switch (type) {
    case 'single_choice':
    case 'multi_choice':
    case 'dropdown':
      return { ...base, label: 'Choose an option', options: [
        { value: 'option_1', label: 'Option 1' },
        { value: 'option_2', label: 'Option 2' },
        { value: 'option_3', label: 'Option 3' },
      ] };
    case 'rating':
      return { ...base, label: 'How would you rate us?', max: 5 };
    case 'nps':
      return { ...base, label: 'How likely are you to recommend us to a friend?', labels: { min: 'Not likely', max: 'Very likely' } };
    case 'scale':
      return { ...base, label: 'How much do you agree?', min: 1, max: 5, labels: { min: 'Disagree', max: 'Agree' } };
    case 'consent':
      return { ...base, label: 'I agree to the privacy policy', required: true };
    case 'calculation':
      return { ...base, label: 'Total', formula: '0', decimals: 2 };
    case 'hidden':
      return { key, type, label: 'UTM source', source: 'query' };
    case 'file':
      return { ...base, label: 'Upload a file', accept: ['image/*', 'application/pdf'] };
    case 'address':
      return { ...base, label: 'Address', parts: ['line1', 'line2', 'city', 'region', 'postal_code', 'country'] };
    case 'heading':
      return { key, type, label: 'Heading' };
    case 'section':
      return { key, type, label: 'Section', text: '' };
    case 'statement':
      return { key, type, label: 'Statement', text: 'Add some text for respondents to read.' };
    default:
      return base;
  }
}

export const OPERATOR_LABELS: Record<Operator, string> = {
  eq: 'is',
  neq: 'is not',
  in: 'is any of',
  nin: 'is none of',
  gt: 'is greater than',
  gte: 'is at least',
  lt: 'is less than',
  lte: 'is at most',
  contains: 'contains',
  not_contains: 'does not contain',
  empty: 'is empty',
  not_empty: 'is not empty',
};

/** Operators that make sense for a field type (undefined type: score, hidden or meta values). */
export function operatorsFor(type: FieldType | 'score' | 'text' | undefined): Operator[] {
  if (type === 'score' || (type && NUMERIC_TYPES.has(type as FieldType))) return ['eq', 'neq', 'gt', 'gte', 'lt', 'lte', 'empty', 'not_empty'];
  if (type === 'multi_choice') return ['contains', 'not_contains', 'in', 'nin', 'empty', 'not_empty'];
  if (type && CHOICE_TYPES.has(type as FieldType)) return ['eq', 'neq', 'in', 'nin', 'empty', 'not_empty'];
  if (type === 'yes_no' || type === 'consent') return ['eq', 'neq', 'empty', 'not_empty'];
  if (type === 'date' || type === 'time') return ['eq', 'neq', 'gt', 'lt', 'empty', 'not_empty'];
  if (type === 'file' || type === 'name' || type === 'address') return ['empty', 'not_empty'];
  return ['eq', 'neq', 'contains', 'not_contains', 'empty', 'not_empty'];
}

export const operatorTakesValue = (op: Operator) => op !== 'empty' && op !== 'not_empty';
export const operatorTakesList = (op: Operator) => op === 'in' || op === 'nin';
