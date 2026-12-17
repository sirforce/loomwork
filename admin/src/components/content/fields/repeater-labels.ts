import type { FieldDefinition } from '@/lib/cms-api';

const MAX = 60;

function text(value: unknown): string {
  if (typeof value === 'number') return String(value);
  if (typeof value !== 'string') return '';
  const plain = value.replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim();
  return plain.length > MAX ? `${plain.slice(0, MAX - 1)}…` : plain;
}

/** "Variants" → "variant", "FAQ entries" → "FAQ entry"; a name that isn't plural becomes "<name> item". */
export function repeaterItemNoun(fieldName: string): string {
  const name = fieldName.trim();
  const words = name.split(/\s+/);
  const last = words.pop() ?? '';
  let singular: string | null = null;
  if (/ies$/i.test(last)) singular = last.replace(/ies$/i, 'y');
  else if (/(ss|us)$/i.test(last)) singular = null;
  else if (/s$/i.test(last)) singular = last.replace(/s$/i, '');
  const lowerFirst = (s: string) => (/^[A-Z][a-z]/.test(s) ? s[0]!.toLowerCase() + s.slice(1) : s);
  if (singular === null) return `${words.map(lowerFirst).concat(lowerFirst(last)).join(' ')} item`;
  return words.map(lowerFirst).concat(lowerFirst(singular)).join(' ');
}

/** A readable label for one repeater row, from its own content, instead of "Item 1". */
export function repeaterRowLabel(
  row: Record<string, unknown>,
  fields: FieldDefinition[],
  index: number,
  fieldName: string,
): string {
  const name = text(row.name) || text(row.label);
  const value = text(row.value);
  if (name && value) return `${name}: ${value}`;
  for (const key of ['title', 'name', 'label', 'heading', 'question']) {
    const t = text(row[key]);
    if (t) return t;
  }
  for (const f of fields) {
    if (['short_text', 'long_text', 'text', 'email', 'url', 'dropdown'].includes(String(f.type))) {
      const t = text(row[f.key]);
      if (t) return t;
    }
  }
  const noun = repeaterItemNoun(fieldName);
  const capital = noun.endsWith(' item') ? fieldName.trim() : noun[0]!.toUpperCase() + noun.slice(1);
  return `${capital} ${index + 1}`;
}
