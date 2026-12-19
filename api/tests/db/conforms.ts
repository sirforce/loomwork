/**
 * A small check of a value against the JSON Schema subset the route documentation uses (type, properties,
 * required, additionalProperties, items, enum). Returns what is wrong, as paths; empty when the value conforms.
 */
type Schema = { type?: string | string[]; properties?: Record<string, Schema>; required?: string[]; additionalProperties?: boolean | Schema; items?: Schema; enum?: unknown[] };

const typeOf = (v: unknown) => (v === null ? 'null' : Array.isArray(v) ? 'array' : Number.isInteger(v) ? 'integer' : typeof v);

export function problems(schema: Schema, value: unknown, at = '$'): string[] {
  const out: string[] = [];
  const actual = typeOf(value);
  const types = schema.type === undefined ? null : Array.isArray(schema.type) ? schema.type : [schema.type];
  if (types && !types.includes(actual) && !(actual === 'integer' && types.includes('number'))) return [`${at}: is ${actual}, documented as ${types.join(' or ')}`];
  if (schema.enum && value !== null && !schema.enum.includes(value)) out.push(`${at}: ${JSON.stringify(value)} is not one of ${JSON.stringify(schema.enum)}`);
  if (actual === 'array' && schema.items) (value as unknown[]).forEach((v, i) => out.push(...problems(schema.items!, v, `${at}[${i}]`)));
  if (actual === 'object') {
    const record = value as Record<string, unknown>;
    for (const key of schema.required ?? []) if (record[key] === undefined) out.push(`${at}.${key}: documented as always present, but missing`);
    for (const [key, v] of Object.entries(record)) {
      if (v === undefined) continue;
      const prop = schema.properties?.[key];
      if (prop) out.push(...problems(prop, v, `${at}.${key}`));
      else if (schema.additionalProperties === false) out.push(`${at}.${key}: returned but not documented`);
    }
  }
  return out;
}
