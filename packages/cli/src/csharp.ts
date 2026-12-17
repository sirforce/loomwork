/** C# records (System.Text.Json) for a content model: field records, component pickers, form answers. */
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

const xml = (s: string) => docText(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const csString = (s: string) => `"${s.replace(/\\/g, '\\\\').replace(/"/g, '\\"')}"`;
const I = '    ';

interface Prop {
  key: string;
  name?: string;
  type: string;
  doc?: string;
}

/** A sealed record of nullable init-only properties. */
function record(name: string, doc: string, props: Prop[]): string {
  const members = new Namer([name]);
  const body = props.map((p) => {
    const lines = [];
    if (p.doc || p.name) lines.push(`${I}/// <summary>${xml(p.doc ?? p.name!)}</summary>`);
    lines.push(`${I}[JsonPropertyName(${csString(p.key)})]`);
    lines.push(`${I}public ${p.type}? ${members.take(pascal(p.key))} { get; init; }`);
    return lines.join('\n');
  });
  const head = `public sealed record ${name}`;
  return [`/// <summary>${xml(doc)}</summary>`, head, '{', body.join('\n\n'), '}'].filter((l, i) => !(i === 3 && l === '')).join('\n');
}

export function generateCSharp(model: ContentModel, namespace = 'Loomwork.Content'): string {
  const namer = new Namer(['ContentTypes', 'LoomworkNameAnswer', 'LoomworkAddressAnswer']);
  const pages = new Map(model.pageTypes.map((p) => [p.slug, namer.take(`${pascal(p.slug)}Fields`)]));
  const collections = new Map(model.collections.map((c) => [c.key, namer.take(`${pascal(c.key)}Item`)]));
  const forms = new Map(model.forms.map((f) => [f.key, namer.take(`${pascal(f.key)}FormAnswers`)]));
  const components = new Map<string, string>();
  const owners: Array<{ owner: string; schema: ContentSchema }> = [
    ...model.pageTypes.map((p) => ({ owner: pages.get(p.slug)!, schema: p.schema })),
    ...model.collections.map((c) => ({ owner: collections.get(c.key)!, schema: c.schema })),
  ];
  for (const { owner, schema } of owners) {
    const prefix = owner.replace(/(Fields|Item)$/, '');
    for (const key of Object.keys(schema.components ?? {}).sort()) {
      components.set(`${owner}\u0000${key}`, namer.take(`${prefix}${pascal(key)}Component`));
    }
  }

  const blocks: string[] = [];
  const used = new Set<string>();

  /** Records for repeater rows, inline components and picker entries, named after where they appear. */
  const typeOf = (f: SchemaField, owner: string, container: string, schema: ContentSchema): string => {
    const many = (t: string) => (f.multiple ? `IReadOnlyList<${t}>` : t);
    switch (f.type) {
      case 'short_text':
      case 'long_text':
      case 'wysiwyg':
      case 'date':
      case 'dropdown':
      case 'media':
        return many('string');
      case 'number':
        return many('double');
      case 'boolean':
        return many('bool');
      case 'reference':
        // The page's path or the item's id, or the expanded page/item when read with levels above 1.
        return 'JsonElement';
      case 'repeater': {
        const row = namer.take(`${container}${pascal(f.key)}Row`);
        blocks.push(record(row, `A row of ${container}.${pascal(f.key)}.`, props(f.fields ?? [], owner, row, schema)));
        return `IReadOnlyList<${row}>`;
      }
      case 'component': {
        const named = f.component ? components.get(`${owner}\u0000${f.component}`) : undefined;
        if (named) return many(named);
        const inline = namer.take(`${container}${pascal(f.key)}Value`);
        blocks.push(record(inline, `The value of ${container}.${pascal(f.key)}.`, props(f.fields ?? [], owner, inline, schema)));
        return many(inline);
      }
      case 'component_picker': {
        const entry = namer.take(`${container}${pascal(f.key)}Entry`);
        const allowed = pickerComponents(f, schema).filter((c) => components.has(`${owner}\u0000${c}`));
        const members = new Namer([entry, 'Type', 'Fields']);
        const accessors = allowed.flatMap((c) => {
          const component = components.get(`${owner}\u0000${c}`)!;
          return [
            '',
            `${I}/// <summary>The fields when <c>Type</c> is "${c}", else null.</summary>`,
            `${I}public ${component}? ${members.take(`As${pascal(c)}`)}(JsonSerializerOptions? options = null) =>`,
            `${I}${I}Type == ${csString(c)} && Fields.ValueKind == JsonValueKind.Object ? Fields.Deserialize<${component}>(options) : null;`,
          ];
        });
        blocks.push(
          [
            `/// <summary>An entry of ${container}.${pascal(f.key)}: <c>Type</c> names the component; read its fields with the As… methods.</summary>`,
            `public sealed record ${entry}`,
            '{',
            `${I}[JsonPropertyName("type")]`,
            `${I}public string? Type { get; init; }`,
            '',
            `${I}[JsonPropertyName("fields")]`,
            `${I}public JsonElement Fields { get; init; }`,
            ...accessors,
            '}',
          ].join('\n')
        );
        return `IReadOnlyList<${entry}>`;
      }
      default:
        return 'JsonElement';
    }
  };

  function props(fields: SchemaField[], owner: string, container: string, schema: ContentSchema): Prop[] {
    return fields
      .filter((f) => f && typeof f.key === 'string')
      .map((f) => {
        const type = typeOf(f, owner, container, schema);
        const what =
          f.type !== 'reference'
            ? undefined
            : f.reference_type === 'collection'
              ? `the item id${f.multiple ? 's' : ''}, or the expanded item${f.multiple ? 's' : ''} when read with levels above 1`
              : `the page path${f.multiple ? 's' : ''}, or the expanded page${f.multiple ? 's' : ''} when read with levels above 1`;
        const doc = what ? `${f.name ?? f.key}: ${what}` : f.name;
        return { key: f.key, ...(doc ? { doc } : {}), type };
      });
  }

  const emitOwner = (owner: string, doc: string, schema: ContentSchema) => {
    const own = props(schema.fields ?? [], owner, owner, schema);
    blocks.push(record(owner, doc, own));
    for (const key of Object.keys(schema.components ?? {}).sort()) {
      const c = schema.components![key]!;
      const name = components.get(`${owner}\u0000${key}`)!;
      blocks.push(record(name, `Component "${c.name ?? key}" (${key}).`, props(c.fields ?? [], owner, name, schema)));
    }
  };
  for (const p of model.pageTypes) emitOwner(pages.get(p.slug)!, `Fields of the page type "${p.name}" (${p.slug}).`, p.schema);
  for (const c of model.collections) emitOwner(collections.get(c.key)!, `An item of the collection "${c.name}" (${c.key}).`, c.schema);

  const answerType = (f: FormFieldModel): string => {
    switch (f.type) {
      case 'number':
      case 'rating':
      case 'nps':
      case 'scale':
      case 'calculation':
        return 'double';
      case 'yes_no':
      case 'consent':
        return 'bool';
      case 'multi_choice':
        return 'IReadOnlyList<string>';
      case 'name':
        used.add('LoomworkNameAnswer');
        return 'LoomworkNameAnswer';
      case 'address':
        used.add('LoomworkAddressAnswer');
        return 'LoomworkAddressAnswer';
      case 'file':
        return 'JsonElement';
      default:
        return 'string';
    }
  };
  for (const form of model.forms) {
    const answers = answerFields(form).map((f) => {
      const choices = optionValues(f.options);
      const doc = choices.length ? `${f.label ?? f.key} (one of: ${choices.join(', ')})` : f.label;
      return { key: f.key, ...(doc ? { doc } : {}), type: answerType(f) };
    });
    blocks.push(record(forms.get(form.key)!, `Answers to the form "${form.name}" (${form.key}), keyed by question.`, answers));
  }

  const helpers: string[] = [];
  if (used.has('LoomworkNameAnswer')) {
    helpers.push(record('LoomworkNameAnswer', "A name question's answer.", NAME_PARTS.map((p) => ({ key: p, type: 'string' }))));
  }
  if (used.has('LoomworkAddressAnswer')) {
    helpers.push(record('LoomworkAddressAnswer', "An address question's answer.", ADDRESS_PARTS.map((p) => ({ key: p, type: 'string' }))));
  }

  const constants = (title: string, entries: Array<[string, string]>) => {
    const n = new Namer([title]);
    return [`${I}public static class ${title}`, `${I}{`, ...entries.map(([k]) => `${I}${I}public const string ${n.take(pascal(k))} = ${csString(k)};`), `${I}}`];
  };
  const typeMap = (title: string, entries: Array<[string, string]>) => [
    `${I}public static readonly IReadOnlyDictionary<string, Type> ${title} = new Dictionary<string, Type>`,
    `${I}{`,
    ...entries.map(([k, v]) => `${I}${I}[${csString(k)}] = typeof(${v}),`),
    `${I}};`,
  ];
  const pageEntries = [...pages.entries()];
  const collectionEntries = [...collections.entries()];
  const formEntries = [...forms.entries()];
  const contentTypes = [
    '/// <summary>Every page type, collection and form: keys, and the record each one reads into.</summary>',
    'public static class ContentTypes',
    '{',
    ...constants('Pages', pageEntries),
    '',
    ...constants('Collections', collectionEntries),
    '',
    ...constants('Forms', formEntries),
    '',
    ...typeMap('PageFields', pageEntries),
    '',
    ...typeMap('CollectionItems', collectionEntries),
    '',
    ...typeMap('FormAnswers', formEntries),
    '}',
  ].join('\n');

  return [
    '// <auto-generated>',
    `// ${HEADER}`,
    '// Regenerate: loomwork codegen --lang csharp. Check in CI: loomwork codegen --lang csharp --check.',
    '// </auto-generated>',
    '#nullable enable',
    'using System;',
    'using System.Collections.Generic;',
    'using System.Text.Json;',
    'using System.Text.Json.Serialization;',
    '',
    `namespace ${namespace};`,
    '',
    ...[...helpers, ...blocks, contentTypes].flatMap((b) => [b, '']),
  ].join('\n');
}
