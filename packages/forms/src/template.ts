/**
 * Merge tags for notification subjects and bodies, auto-replies and endings:
 *   {field_key}  {field_key:label}  {all_fields}  {score}  {form_name}  {hidden.key}
 * Choice values render as their labels; name and address render as one line. Output is plain text; pass
 * `escape: 'html'` when it goes into HTML.
 */
import type { Answers, FormDefinition, Field, Hidden } from './types.js';
import { ADDRESS_PARTS } from './engine.js';

const ESC: Record<string, string> = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };

export function displayValue(field: Field | undefined, v: unknown): string {
  if (v === undefined || v === null) return '';
  if (field?.options && (Array.isArray(v) || typeof v === 'string')) {
    const labels = (Array.isArray(v) ? v : [v]).map((x) => field.options!.find((o) => o.value === x)?.label ?? String(x));
    return labels.join(', ');
  }
  if (field?.type === 'name' && typeof v === 'object') {
    const p = v as Record<string, string>;
    return ['prefix', 'first', 'middle', 'last', 'suffix'].map((k) => p[k]).filter(Boolean).join(' ');
  }
  if (field?.type === 'address' && typeof v === 'object') {
    const p = v as Record<string, string>;
    return ADDRESS_PARTS.map((k) => p[k]).filter(Boolean).join(', ');
  }
  // A file is named, never given by its storage address (spec 082): emails, exports and merge tags are for people
  if (field?.type === 'file' && typeof v === 'object') {
    const file = v as { name?: unknown; expired?: unknown; missing?: unknown };
    const name = typeof file.name === 'string' && file.name ? file.name : 'file';
    return file.expired === true ? `${name} (expired)` : file.missing === true ? `${name} (no longer in storage)` : name;
  }
  if (typeof v === 'boolean') return v ? 'Yes' : 'No';
  if (Array.isArray(v)) return v.map(String).join(', ');
  return String(v);
}

export interface TemplateData {
  answers: Answers;
  hidden?: Hidden;
  score?: number;
  formName?: string;
}

export function renderTemplate(
  template: string,
  def: FormDefinition,
  data: TemplateData,
  options: { escape?: 'html' | 'none'; singleLine?: boolean } = {}
): string {
  const esc = (s: string) => {
    let out = options.escape === 'html' ? s.replace(/[&<>"']/g, (c) => ESC[c]!) : s;
    if (options.singleLine) out = out.replace(/[\r\n\t]+/g, ' ');
    return out;
  };
  const fields = new Map(def.fields.map((f) => [f.key, f]));
  return template.replace(/\{([a-z_$][a-z0-9_.]*)(?::(label))?\}/gi, (match, key: string, mod?: string) => {
    if (key === 'all_fields') {
      const lines = def.fields
        .filter((f) => data.answers[f.key] !== undefined && f.type !== 'hidden' && !f.admin_only)
        .map((f) => `${f.label ?? f.key}: ${displayValue(f, data.answers[f.key])}`);
      return esc(lines.join('\n'));
    }
    if (key === 'score') return esc(String(data.score ?? 0));
    if (key === 'form_name') return esc(data.formName ?? '');
    if (key.startsWith('hidden.')) {
      const hkey = key.slice(7);
      // Field-key shape only (blocks __proto__ / constructor); own properties only
      if (!/^[a-z][a-z0-9_]{0,39}$/i.test(hkey) || !Object.prototype.hasOwnProperty.call(data.hidden ?? {}, hkey)) return esc('');
      return esc(String((data.hidden as Record<string, string>)[hkey] ?? ''));
    }
    const f = fields.get(key);
    if (!f) return match;
    if (mod === 'label') return esc(f.label ?? f.key);
    return esc(displayValue(f, data.answers[key]));
  });
}