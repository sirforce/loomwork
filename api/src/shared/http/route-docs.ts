import { z } from 'zod';

/**
 * Request and response shapes for the API reference, for routes that check their input in the handler (after the
 * caller is known) and so declare only "an object" to the framework. The shapes here are documentation: they are
 * put into the OpenAPI output and change neither validation nor the order of errors. A test compares real replies
 * with them.
 */
export interface RouteDoc {
  /** JSON Schema of the request body */
  body?: object;
  querystring?: object;
  /** By status code */
  response?: Record<number, object>;
}

const docs = new Map<string, RouteDoc>();

/** Keys are `METHOD /url/pattern/` as registered. */
export function documentRoutes(entries: Record<string, RouteDoc>): void {
  for (const [key, doc] of Object.entries(entries)) docs.set(key, doc);
}

export function routeDoc(method: string, url: string): RouteDoc | undefined {
  return docs.get(`${method.toUpperCase()} ${url}`);
}

export function documentedRoutes(): string[] {
  return [...docs.keys()];
}

/** The JSON Schema of what a zod schema accepts */
export function accepts(schema: z.ZodTypeAny): object {
  const { $schema: _draft, ...rest } = z.toJSONSchema(schema, { io: 'input', unrepresentable: 'any' }) as Record<string, unknown>;
  return rest;
}

// --- Small helpers for writing response shapes ---------------------------------------------------------------

type Props = Record<string, object>;
export const str = { type: 'string' } as const;
export const int = { type: 'integer' } as const;
export const bool = { type: 'boolean' } as const;
export const time = { type: 'string', format: 'date-time' } as const;
export const nullable = (schema: { type: string } & Record<string, unknown>) => ({ ...schema, type: [schema.type, 'null'] });
export const list = (items: object) => ({ type: 'array', items });
export const oneOf = (...values: string[]) => ({ type: 'string', enum: values });
/** An object with exactly these properties; names ending in `?` are optional. */
export function obj(props: Props, description?: string) {
  const properties: Props = {};
  const required: string[] = [];
  for (const [key, value] of Object.entries(props)) {
    if (key.endsWith('?')) properties[key.slice(0, -1)] = value;
    else {
      properties[key] = value;
      required.push(key);
    }
  }
  return { type: 'object', ...(description && { description }), properties, required, additionalProperties: false };
}
export const data = (schema: object) => obj({ data: schema });
export const page = (schema: object) => obj({ data: list(schema), meta: obj({ count: int, 'previous_page?': nullable(int), 'next_page?': nullable(int) }) });

/** Who did something: a person (by Admin UI id and email), a key, the system, or a preview visitor. Never a role. */
export const actor = obj({ type: oneOf('admin_user', 'api_key', 'system', 'visitor'), 'id?': str, 'email?': str, 'label?': str }, 'Who did it');
