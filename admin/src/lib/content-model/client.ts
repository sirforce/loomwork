/** Settings → Content model (spec 079): calls to the CMS API through the content proxy, and what comes back. */
import { proxyFetch } from '@/lib/proxy-fetch';
import type { FieldDef } from './draft';

export type ModelKind = 'page-types' | 'collections' | 'components';
export const KINDS: Array<{ kind: ModelKind; many: string; one: string; uses: [one: string, many: string]; about: string; /** For someone who has none yet: what it is and what comes next */ first: string }> = [
  { kind: 'page-types', many: 'Page types', one: 'page type', uses: ['page', 'pages'], about: 'What the pages of your site are made of.', first: 'A page type is the set of fields a kind of page has, such as “Article” or “Service”. Make one, add its fields, then make pages of it under Content → Pages.' },
  { kind: 'collections', many: 'Collections', one: 'collection', uses: ['item', 'items'], about: 'Lists of things that pages show or point to, such as team members or questions.', first: 'A collection is a list of things with the same fields, such as “Team members” or “Questions”. Make one, add its fields, then add items under Content → Collections.' },
  { kind: 'components', many: 'Components', one: 'component', uses: ['page type', 'page types'], about: 'Blocks that page types share. A change to one changes it in all of them.', first: 'A component is a block editors can put on a page, such as “Hero” or “Quote”. Make these before the page types that use them.' },
];
export const kindOf = (kind: string) => KINDS.find((k) => k.kind === kind);

export interface TypeSeo {
  url_pattern?: string | null;
  title_template?: string | null;
  description_template?: string | null;
  schema_type?: string | null;
  description_field?: string | null;
  image_field?: string | null;
  [other: string]: unknown;
}
export interface ComponentDef { name?: string; description?: string; fields: FieldDef[] }
/** A page type, collection or component, in one shape */
export interface ModelThing {
  kind: ModelKind;
  /** What the API calls it by: an id, or a component's key */
  id: string;
  key: string;
  name: string;
  description: string;
  fields: FieldDef[];
  components: Record<string, ComponentDef>;
  seo: TypeSeo | undefined;
  version: number;
  /** Pages or items; of a component, the page types that show it */
  count: number;
  usedBy: string[];
  /** Page types with a definition of their own under this component's key */
  differsIn: string[];
}

interface Counted { path: string; name?: string | null; items: number; versions: number }
export interface ModelChanges {
  renamed: Array<Counted & { to: string }>;
  retired: Array<Counted & { reason: string }>;
  converted: Array<Counted & { from: string; to: string }>;
  added: string[];
  restored?: Counted[];
  items: number;
  page_types?: Array<{ slug: string; items: number }>;
}
export interface ModelPreview {
  changes: ModelChanges | null;
  refused_when_next_published: { items: number; by_problem: Record<string, number>; examples: Array<{ id: string; slug?: string; item?: number; locale: string; problems: Array<{ path: string; message: string }> }> } | null;
  warnings: string[];
}
export interface ModelSummary {
  added: string[];
  removed: string[];
  renamed: Array<{ from: string; to: string }>;
  changed: Array<{ path: string; settings: string[] }>;
  reordered: string[];
  settings: string[];
  component?: { from: string; to: string };
}
export interface ModelVersion {
  number: number;
  name: string | null;
  source: 'start' | 'change' | 'restore' | 'import' | 'sync' | 'install';
  restored_from: number | null;
  summary: ModelSummary | null;
  saved_by: { type: string; name: string } | null;
  created_at: string;
}
export interface VersionDefinition { fields?: FieldDef[]; components?: Record<string, ComponentDef>; [other: string]: unknown }
export interface Comparison { from: ModelVersion & { definition: VersionDefinition }; to: ModelVersion & { definition: VersionDefinition }; changes: ModelSummary }
export interface RetiredField { id: string; path: string; key: string; definition: FieldDef; reason: 'removed' | 'type_changed'; retired_at: string; items: number; versions: number }

export class ModelError extends Error {
  constructor(public status: number, message: string, public code?: string, /** What is wrong, by path */ public problems: string[] = []) {
    super(message);
    this.name = 'ModelError';
  }
}

/**
 * Changes this tab has sent whose result is not on the screen yet: on their way, or made and waiting for the model
 * to be read again. While there are any, word of a new version (the editor's stream brings it, spec 079 §6) is this
 * tab's own doing; and whatever anyone else saved in the meantime comes with the read that follows.
 */
let unread = 0;
export const ownChangePending = (): boolean => unread > 0;
const changes = (method: string, path: string) => method !== 'GET' && !path.endsWith('/preview/');

async function call<T>(method: string, path: string, body?: unknown): Promise<T> {
  if (!changes(method, path)) return send<T>(method, path, body);
  unread += 1;
  try {
    return await send<T>(method, path, body);
  } catch (error) {
    // Nothing was changed: nothing to wait for
    unread = Math.max(0, unread - 1);
    throw error;
  }
}

async function send<T>(method: string, path: string, body?: unknown): Promise<T> {
  let response: Response;
  try {
    response = await proxyFetch(`/api/cms/admin/${path}`, { method, credentials: 'include', ...(body !== undefined && { headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }) });
  } catch {
    throw new ModelError(0, 'Could not reach the server. Check your connection and try again.');
  }
  if (response.status === 204) return undefined as T;
  const json = (await response.json().catch(() => ({}))) as { message?: string; error?: string; code?: string; details?: { errors?: Record<string, unknown> } } & T;
  if (!response.ok) {
    const problems = Object.entries(json.details?.errors ?? {}).flatMap(([path_, said]) => (Array.isArray(said) ? said : []).map((s) => `${path_.replace(/^schema\./, '')}: ${String(s)}`));
    throw new ModelError(response.status, json.message ?? json.error ?? 'Something went wrong. Try again.', json.code, problems);
  }
  return json;
}
const at = (kind: ModelKind, id: string) => `${kind}/${encodeURIComponent(id)}`;

interface RawType { id: string; name: string; slug?: string; key?: string; schema?: { fields?: FieldDef[]; components?: Record<string, ComponentDef>; seo?: TypeSeo }; page_count?: number; item_count?: number; version?: number }
interface RawComponent { key: string; name: string | null; description: string | null; fields: FieldDef[]; used_by: string[]; differs_in: string[]; version: number }

const typeFrom = (kind: ModelKind, t: RawType): ModelThing => ({
  kind, id: t.id, key: t.slug ?? t.key ?? '', name: t.name, description: '', fields: t.schema?.fields ?? [], components: t.schema?.components ?? {}, seo: t.schema?.seo,
  version: t.version ?? 1, count: t.page_count ?? t.item_count ?? 0, usedBy: [], differsIn: [],
});
const componentFrom = (c: RawComponent): ModelThing => ({
  kind: 'components', id: c.key, key: c.key, name: c.name ?? '', description: c.description ?? '', fields: c.fields, components: {}, seo: undefined,
  version: c.version, count: c.used_by.length, usedBy: c.used_by, differsIn: c.differs_in,
});

export interface Model { 'page-types': ModelThing[]; collections: ModelThing[]; components: ModelThing[] }
export async function loadModel(): Promise<Model> {
  const before = unread;
  const [types, collections, components] = await Promise.all([
    call<{ data: RawType[] }>('GET', 'page-types/'), call<{ data: RawType[] }>('GET', 'collections/'), call<{ data: RawComponent[] }>('GET', 'components/'),
  ]);
  // (Counted before the reads were sent: a change made while they were on their way is not in them)
  unread = Math.max(0, unread - before);
  return { 'page-types': types.data.map((t) => typeFrom('page-types', t)), collections: collections.data.map((t) => typeFrom('collections', t)), components: components.data.map(componentFrom) };
}

/** An edited definition, as the API takes it */
export interface Edit { name: string; description: string; fields: FieldDef[]; seo: TypeSeo | undefined; renames: Record<string, string> }

/** The body of an update. A page type sends only definitions that are its own: the API adds the library's. */
export function bodyOf(thing: ModelThing, edit: Edit, library: ModelThing[]): Record<string, unknown> {
  const renames = Object.keys(edit.renames).length ? { renames: edit.renames } : {};
  if (thing.kind === 'components') return { name: edit.name.trim() || null, description: edit.description.trim() || null, fields: edit.fields, ...renames };
  const own = Object.entries(thing.components).filter(([key]) => { const c = library.find((x) => x.key === key); return !c || c.differsIn.includes(thing.key); });
  const seo = edit.seo && Object.fromEntries(Object.entries(edit.seo).filter(([, v]) => v !== '' && v !== undefined && v !== null));
  return { schema: { fields: edit.fields, ...(own.length > 0 && { components: Object.fromEntries(own) }), ...(seo && Object.keys(seo).length > 0 && { seo }) }, ...renames };
}

export const modelApi = {
  create: (kind: ModelKind, name: string, key: string) =>
    call('POST', `${kind}/`, kind === 'components' ? { key, name, fields: [] } : { name, [kind === 'page-types' ? 'slug' : 'key']: key, schema: { fields: [] } }),
  preview: async (thing: ModelThing, body: Record<string, unknown>) => (await call<{ data: ModelPreview }>('POST', `${at(thing.kind, thing.id)}/preview/`, body)).data,
  save: (thing: ModelThing, name: string, body: Record<string, unknown>) => call('PATCH', thing.kind === 'components' ? `${at(thing.kind, thing.id)}/` : at(thing.kind, thing.id), { ...(thing.kind !== 'components' && { name }), ...body, base_version: thing.version }),
  remove: (thing: ModelThing, confirm: string) => call('DELETE', thing.kind === 'components' ? `${at(thing.kind, thing.id)}/?confirm=${encodeURIComponent(confirm)}` : at(thing.kind, thing.id)),
  renameComponent: (key: string, to: string) => call('PATCH', `${at('components', key)}/`, { key: to }),
  separate: (type: ModelThing, component: string, to: string) => call('POST', `${at('page-types', type.id)}/components/${encodeURIComponent(component)}/separate/`, { key: to }),
  usage: async (thing: ModelThing) => (await call<{ data: { items: number; fields: Record<string, number> } }>('GET', `${at(thing.kind, thing.id)}/usage/`)).data,
  versions: (thing: ModelThing, page = 1) => call<{ data: ModelVersion[]; meta: { count: number; next_page: number | null } }>('GET', `${at(thing.kind, thing.id)}/versions/?page=${page}`),
  compare: async (thing: ModelThing, from: number, to: number) => (await call<{ data: Comparison }>('GET', `${at(thing.kind, thing.id)}/versions/compare/?from=${from}&to=${to}`)).data,
  previewRestore: async (thing: ModelThing, number: number) => (await call<{ data: ModelPreview }>('POST', `${at(thing.kind, thing.id)}/versions/${number}/preview/`, {})).data,
  restore: (thing: ModelThing, number: number) => call('POST', `${at(thing.kind, thing.id)}/versions/${number}/restore/`, {}),
  retired: async (thing: ModelThing) => (await call<{ data: RetiredField[] }>('GET', `${at(thing.kind, thing.id)}/retired-fields/`)).data,
  restoreField: (thing: ModelThing, id: string, key?: string) => call('POST', `${at(thing.kind, thing.id)}/retired-fields/${encodeURIComponent(id)}/restore/`, key ? { key } : {}),
  purgeField: (thing: ModelThing, id: string, confirm: string) => call('DELETE', `${at(thing.kind, thing.id)}/retired-fields/${encodeURIComponent(id)}/?confirm=${encodeURIComponent(confirm)}`),
};
