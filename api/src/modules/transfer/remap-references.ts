/**
 * Remap collection item references in content fields, following the schema
 * into components, component pickers and repeaters (spec 050).
 */

type FieldDef = {
  key?: unknown;
  type?: unknown;
  reference_type?: unknown;
  collection_key?: unknown;
  component?: unknown;
  fields?: FieldDef[];
};

interface SchemaLike {
  fields?: FieldDef[];
  components?: Record<string, { fields?: FieldDef[] }>;
}

/** collection key -> (package ref -> new numeric id) */
export type RefMaps = Map<string, Map<number, number>>;

export function remapFieldReferences(
  fields: Record<string, unknown>,
  schema: unknown,
  refMaps: RefMaps
): Record<string, unknown> {
  if (refMaps.size === 0) return fields;
  const s = (schema ?? {}) as SchemaLike;
  return remapObject(fields, s.fields ?? [], s, refMaps);
}

function remapObject(
  obj: Record<string, unknown>,
  defs: FieldDef[],
  schema: SchemaLike,
  refMaps: RefMaps
): Record<string, unknown> {
  const out = { ...obj };
  for (const def of defs) {
    if (typeof def.key !== 'string' || !(def.key in out)) continue;
    out[def.key] = remapValue(out[def.key], def, schema, refMaps);
  }
  return out;
}

const isObject = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v);

function remapValue(value: unknown, def: FieldDef, schema: SchemaLike, refMaps: RefMaps): unknown {
  switch (def.type) {
    case 'reference': {
      if (def.reference_type !== 'collection') return value;
      const map = refMaps.get(String(def.collection_key ?? ''));
      if (!map) return value;
      const one = (v: unknown) => (typeof v === 'number' && map.has(v) ? map.get(v)! : v);
      return Array.isArray(value) ? value.map(one) : one(value);
    }
    case 'repeater':
      return Array.isArray(value)
        ? value.map((row) => (isObject(row) ? remapObject(row, def.fields ?? [], schema, refMaps) : row))
        : value;
    case 'component': {
      const fields = (typeof def.component === 'string' ? schema.components?.[def.component]?.fields : undefined) ?? def.fields ?? [];
      return isObject(value) ? remapObject(value, fields, schema, refMaps) : value;
    }
    case 'component_picker':
      return Array.isArray(value)
        ? value.map((entry) => {
            if (!isObject(entry) || typeof entry.type !== 'string' || !isObject(entry.fields)) return entry;
            const fields = schema.components?.[entry.type]?.fields ?? [];
            return { ...entry, fields: remapObject(entry.fields, fields, schema, refMaps) };
          })
        : value;
    default:
      return value;
  }
}
