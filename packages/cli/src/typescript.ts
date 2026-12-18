/** TypeScript declarations for a content model: field interfaces, a ContentTypes map and form answers. */
import {
  ADDRESS_PARTS,
  NAME_PARTS,
  answerFields,
  optionValues,
  pickerComponents,
  type ContentModel,
  type ContentSchema,
  type FormFieldModel,
  type SchemaField,
} from './model.js';
import { HEADER, Namer, docText, pascal } from './names.js';

const quote = (s: string) => `'${s.replace(/\\/g, '\\\\').replace(/'/g, "\\'")}'`;
const prop = (key: string) => (/^[A-Za-z_$][A-Za-z0-9_$]*$/.test(key) ? key : quote(key));
const union = (values: string[]) => (values.length ? [...new Set(values)].map(quote).join(' | ') : 'string');
const arrayOf = (t: string) => (/^[A-Za-z0-9_$<>]+$/.test(t) ? `${t}[]` : `Array<${t}>`);
const pad = (n: number) => '  '.repeat(n);

interface Names {
  pages: Map<string, string>;
  collections: Map<string, string>;
  forms: Map<string, string>;
  /** `${owner}\u0000${component}` → interface name */
  components: Map<string, string>;
}

const HELPERS: Record<string, string> = {
  LoomworkPageRef:
    '/** A page reference: the page\'s API path, or the page itself when read with `levels` above 1. */\n' +
    'export type LoomworkPageRef<F = Record<string, unknown>> = string | { slug: string; page_type: string | null; title?: string; fields: F };',
  LoomworkItemRef:
    '/** A collection reference: the item\'s id, or the item itself when read with `levels` above 1. */\n' +
    'export type LoomworkItemRef<F = Record<string, unknown>> = number | (F & { meta: { id: number; locale?: string } });',
  LoomworkMedia: '/** A media field: the file\'s public URL. */\nexport type LoomworkMedia = string;',
  LoomworkNameAnswer: `/** A name question's answer. */\nexport interface LoomworkNameAnswer {\n${NAME_PARTS.map((p) => `  ${p}?: string;`).join('\n')}\n}`,
  LoomworkAddressAnswer: `/** An address question's answer. */\nexport interface LoomworkAddressAnswer {\n${ADDRESS_PARTS.map((p) => `  ${p}?: string;`).join('\n')}\n}`,
  LoomworkFileAnswer:
    '/** A file question\'s answer: an uploaded file\'s reference. */\nexport type LoomworkFileAnswer = string | { id: string; [key: string]: unknown };',
};

export function generateTypeScript(model: ContentModel): string {
  const namer = new Namer(['ContentTypes', 'PageTypeSlug', 'CollectionKey', 'FormKey', 'PageOf', 'ItemOf', 'FormAnswersOf', ...Object.keys(HELPERS)]);
  const names: Names = { pages: new Map(), collections: new Map(), forms: new Map(), components: new Map() };
  for (const p of model.pageTypes) names.pages.set(p.slug, namer.take(`${pascal(p.slug)}Fields`));
  for (const c of model.collections) names.collections.set(c.key, namer.take(`${pascal(c.key)}Item`));
  for (const f of model.forms) names.forms.set(f.key, namer.take(`${pascal(f.key)}FormAnswers`));
  const owners: Array<{ owner: string; schema: ContentSchema }> = [
    ...model.pageTypes.map((p) => ({ owner: names.pages.get(p.slug)!, schema: p.schema })),
    ...model.collections.map((c) => ({ owner: names.collections.get(c.key)!, schema: c.schema })),
  ];
  for (const { owner, schema } of owners) {
    const prefix = owner.replace(/(Fields|Item)$/, '');
    for (const key of Object.keys(schema.components ?? {}).sort()) {
      names.components.set(`${owner}\u0000${key}`, namer.take(`${prefix}${pascal(key)}Component`));
    }
  }

  const used = new Set<string>();
  const blocks: string[] = [];

  const fieldType = (f: SchemaField, owner: string, schema: ContentSchema, depth: number): string => {
    const many = (t: string) => (f.multiple ? arrayOf(t) : t);
    switch (f.type) {
      case 'short_text':
      case 'long_text':
      case 'wysiwyg':
      case 'date':
        return many('string');
      case 'number':
        return many('number');
      case 'boolean':
        return many('boolean');
      case 'dropdown': {
        const t = union(optionValues(f.options));
        return f.multiple ? (t.includes('|') ? `Array<${t}>` : `${t}[]`) : t;
      }
      case 'media':
        used.add('LoomworkMedia');
        return many('LoomworkMedia');
      case 'reference': {
        if (f.reference_type === 'collection') {
          used.add('LoomworkItemRef');
          const target = f.collection_key ? names.collections.get(f.collection_key) : undefined;
          return many(target ? `LoomworkItemRef<${target}>` : 'LoomworkItemRef');
        }
        used.add('LoomworkPageRef');
        const target = f.page_type ? names.pages.get(f.page_type) : undefined;
        return many(target ? `LoomworkPageRef<${target}>` : 'LoomworkPageRef');
      }
      case 'repeater':
        return `Array<${objectType(f.fields ?? [], owner, schema, depth)}>`;
      case 'component': {
        const named = f.component ? names.components.get(`${owner}\u0000${f.component}`) : undefined;
        return many(named ?? objectType(f.fields ?? [], owner, schema, depth));
      }
      case 'component_picker': {
        const entries = pickerComponents(f, schema).map((c) => {
          const named = names.components.get(`${owner}\u0000${c}`);
          return `{ type: ${quote(c)}; fields: ${named ?? 'Record<string, unknown>'} }`;
        });
        if (!entries.length) return 'Array<{ type: string; fields: Record<string, unknown> }>';
        return `Array<\n${entries.map((e) => `${pad(depth + 1)}| ${e}`).join('\n')}\n${pad(depth)}>`;
      }
      default:
        return 'unknown';
    }
  };

  const member = (f: SchemaField, owner: string, schema: ContentSchema, depth: number): string => {
    const doc = f.name ? `${pad(depth)}/** ${docText(f.name)} */\n` : '';
    const t = fieldType(f, owner, schema, depth);
    return f.required ? `${doc}${pad(depth)}${prop(f.key)}: ${t};` : `${doc}${pad(depth)}${prop(f.key)}?: ${t} | null;`;
  };

  function objectType(fields: SchemaField[], owner: string, schema: ContentSchema, depth: number): string {
    const valid = fields.filter((f) => f && typeof f.key === 'string');
    if (!valid.length) return 'Record<string, unknown>';
    return `{\n${valid.map((f) => member(f, owner, schema, depth + 1)).join('\n')}\n${pad(depth)}}`;
  }

  const iface = (doc: string, name: string, fields: SchemaField[] | undefined, owner: string, schema: ContentSchema) => {
    const valid = (fields ?? []).filter((f) => f && typeof f.key === 'string');
    const body = valid.map((f) => member(f, owner, schema, 1)).join('\n');
    return `/** ${docText(doc)} */\nexport interface ${name} {${body ? `\n${body}\n` : ''}}`;
  };

  const emitOwner = (owner: string, doc: string, schema: ContentSchema) => {
    blocks.push(iface(doc, owner, schema.fields, owner, schema));
    for (const key of Object.keys(schema.components ?? {}).sort()) {
      const c = schema.components![key]!;
      blocks.push(iface(`Component "${c.name ?? key}" (${key})`, names.components.get(`${owner}\u0000${key}`)!, c.fields, owner, schema));
    }
  };

  for (const p of model.pageTypes) emitOwner(names.pages.get(p.slug)!, `Fields of the page type "${p.name}" (${p.slug})`, p.schema);
  for (const c of model.collections) emitOwner(names.collections.get(c.key)!, `An item of the collection "${c.name}" (${c.key})`, c.schema);

  const answerType = (f: FormFieldModel): string => {
    switch (f.type) {
      case 'number':
      case 'rating':
      case 'nps':
      case 'scale':
      case 'calculation':
        return 'number';
      case 'yes_no':
      case 'consent':
        return 'boolean';
      case 'single_choice':
      case 'dropdown':
        return union(optionValues(f.options));
      case 'multi_choice': {
        const t = union(optionValues(f.options));
        return t.includes('|') ? `Array<${t}>` : `${t}[]`;
      }
      case 'name':
        used.add('LoomworkNameAnswer');
        return 'LoomworkNameAnswer';
      case 'address':
        used.add('LoomworkAddressAnswer');
        return 'LoomworkAddressAnswer';
      case 'file':
        used.add('LoomworkFileAnswer');
        return 'LoomworkFileAnswer';
      default:
        return 'string';
    }
  };

  for (const form of model.forms) {
    const lines = answerFields(form).map((f) => {
      const doc = f.label ? `  /** ${docText(f.label)} */\n` : '';
      // Conditionally shown questions may be unanswered even when required.
      const optional = !f.required || f.show_if !== undefined;
      return `${doc}  ${prop(f.key)}${optional ? '?' : ''}: ${answerType(f)};`;
    });
    blocks.push(
      `/** Answers to the form "${docText(form.name)}" (${form.key}), keyed by question. */\nexport interface ${names.forms.get(form.key)!} {${lines.length ? `\n${lines.join('\n')}\n` : ''}}`
    );
  }

  const map = (entries: Array<[string, string]>) =>
    entries.length ? `{\n${entries.map(([k, v]) => `    ${prop(k)}: ${v};`).join('\n')}\n  }` : 'Record<never, never>';
  const contentTypes = [
    '/** Every page type, collection and form, by key. */',
    'export interface ContentTypes {',
    `  pages: ${map(model.pageTypes.map((p) => [p.slug, names.pages.get(p.slug)!]))};`,
    `  collections: ${map(model.collections.map((c) => [c.key, names.collections.get(c.key)!]))};`,
    `  forms: ${map(model.forms.map((f) => [f.key, names.forms.get(f.key)!]))};`,
    '}',
    '',
    'export type PageTypeSlug = keyof ContentTypes[\'pages\'];',
    'export type CollectionKey = keyof ContentTypes[\'collections\'];',
    'export type FormKey = keyof ContentTypes[\'forms\'];',
    '/** A page of one type: `client.pages.get<ContentTypes[\'pages\'][\'home\']>(\'home\', slug)` returns `PageOf<\'home\'>`. */',
    'export type PageOf<T extends PageTypeSlug> = Page<ContentTypes[\'pages\'][T]>;',
    '/** An item of one collection. */',
    'export type ItemOf<C extends CollectionKey> = CollectionItem<ContentTypes[\'collections\'][C]>;',
    'export type FormAnswersOf<F extends FormKey> = ContentTypes[\'forms\'][F];',
  ].join('\n');

  const helpers = Object.keys(HELPERS)
    .filter((h) => used.has(h))
    .map((h) => HELPERS[h]!);
  return [
    `// ${HEADER}`,
    '// Regenerate: loomwork codegen. Check in CI: loomwork codegen --check.',
    '',
    "import type { CollectionItem, Page } from '@loomwork-cms/client';",
    '',
    ...[...helpers, ...blocks, contentTypes].flatMap((b) => [b, '']),
  ].join('\n');
}
