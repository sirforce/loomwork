/**
 * Copy and sync between environments (spec 078): what the screen shows and sends. Pure, so the rules of the
 * screen are tested without a browser.
 */
export type SyncState = 'only_source' | 'only_target' | 'same' | 'pending' | 'source_changed' | 'target_changed' | 'conflict' | 'different';
export type SyncKind = 'page' | 'post' | 'item' | 'media' | 'form' | 'component' | 'page_type' | 'collection' | 'author' | 'redirect' | 'banner' | 'theme';

export interface ComparedThing {
  key: string;
  target_key?: string;
  paired_by?: 'name' | 'content';
  kind: SyncKind;
  title: string;
  detail: string;
  state: SyncState;
  changed: string[];
  collection?: string;
}
export interface SyncEnvironmentName { id: string; name: string; type: string }
export interface Comparison {
  things: ComparedThing[];
  counts: Record<SyncState, number>;
  last_synced_at: string | null;
  roles: { source: string; target: string };
  environments: { source: SyncEnvironmentName; target: SyncEnvironmentName };
}

export const KIND_ORDER: SyncKind[] = ['page', 'post', 'item', 'media', 'form', 'banner', 'theme', 'component', 'page_type', 'collection', 'author', 'redirect'];
export const KIND_LABEL: Record<SyncKind, string> = {
  page: 'Pages', post: 'Blog posts', item: 'Collection items', media: 'Media', form: 'Forms', banner: 'Banners', theme: 'Theme',
  component: 'Components', page_type: 'Page types', collection: 'Collections', author: 'Authors', redirect: 'Redirects',
};
export const REMOVABLE = new Set<SyncKind>(['page', 'post', 'item', 'media', 'redirect', 'banner']);

/** What a state means, said with the two environments' names */
export function stateLabel(state: SyncState, source: string, target: string): string {
  switch (state) {
    case 'only_source': return `Not in ${target} yet`;
    case 'only_target': return `Only in ${target}`;
    case 'same': return 'Same';
    case 'pending': return `Waiting in ${target} as a draft`;
    case 'source_changed': return `Changed in ${source}`;
    case 'target_changed': return `Changed in ${target}`;
    case 'conflict': return 'Changed in both';
    case 'different': return 'Different';
  }
}
export const stateTone = (state: SyncState): 'default' | 'secondary' | 'destructive' | 'outline' =>
  state === 'conflict' ? 'destructive' : state === 'same' || state === 'pending' ? 'outline' : state === 'only_target' || state === 'target_changed' ? 'secondary' : 'default';

/** `en.fields.price` -> `price (en)`; `status` -> `status` */
export function partLabel(part: string): string {
  const m = /^([A-Za-z]{2,3}(?:-[A-Za-z0-9]+)*)\.(?:fields\.)?(.+)$/.exec(part);
  return m ? `${m[2]!.replace(/_/g, ' ')} (${m[1]})` : part.replace(/_/g, ' ');
}
export const changedSummary = (changed: string[], max = 4): string =>
  changed.length === 0 ? '' : `${changed.slice(0, max).map(partLabel).join(', ')}${changed.length > max ? ` and ${changed.length - max} more` : ''}`;

export const isAdmin = (role: string | undefined) => role === 'ADMIN' || role === 'OWNER';
/** Can this row be brought across at all? */
export const bringable = (t: ComparedThing) => t.state !== 'only_target' && t.state !== 'same' && t.state !== 'pending';
export const removable = (t: ComparedThing) => t.state === 'only_target' && REMOVABLE.has(t.kind);
export const needsChoice = (t: ComparedThing) => t.state === 'conflict' || t.state === 'target_changed';

/** Ticked when the comparison arrives: what is new or changed in the source. Never a removal, never a conflict. */
export function defaultSelection(things: ComparedThing[]): Set<string> {
  return new Set(things.filter((t) => t.state === 'only_source' || t.state === 'source_changed' || t.state === 'different').map((t) => t.key));
}

export function groups(things: ComparedThing[], show: 'differences' | 'all'): Array<{ kind: SyncKind; label: string; things: ComparedThing[] }> {
  return KIND_ORDER.map((kind) => ({
    kind,
    label: KIND_LABEL[kind],
    things: things.filter((t) => t.kind === kind && (show === 'all' || t.state !== 'same')).sort((a, b) => a.title.localeCompare(b.title)),
  })).filter((g) => g.things.length > 0);
}

export interface Selection {
  bring: Set<string>;
  remove: Set<string>;
  resolutions: Record<string, 'source' | 'target'>;
  arrive: 'draft' | 'keep';
  /** Kinds made a mirror of the source */
  replace: Set<SyncKind>;
  pastSchedules: Set<string>;
}

/** Into Production content waits as a draft unless someone chooses otherwise; elsewhere it arrives as it is. */
export const defaultArrive = (target: SyncEnvironmentName): 'draft' | 'keep' => (target.type === 'PRODUCTION' ? 'draft' : 'keep');

/** The request body for a preview or a run. Only what is on the comparison, so a stale tick sends nothing. */
export function requestOf(comparison: Comparison, selection: Selection, action: 'preview' | 'run', typedName?: string) {
  const known = new Map(comparison.things.map((t) => [t.key, t]));
  const mirrored = (t: ComparedThing) => selection.replace.has(t.kind);
  // A replaced kind brings everything of it that can be brought, beside what was ticked one by one
  const wanted = new Set([...selection.bring, ...comparison.things.filter((t) => mirrored(t) && bringable(t)).map((t) => t.key)]);
  const items = [...wanted].filter((k) => known.has(k) && known.get(k)!.state !== 'only_target');
  // A thing changed in the target is brought only when someone chose the source's text for it
  const chosen = items.filter((k) => !needsChoice(known.get(k)!) || selection.resolutions[k] === 'source');
  const resolutions = Object.fromEntries(chosen.filter((k) => needsChoice(known.get(k)!)).map((k) => [k, 'source' as const]));
  const remove = [...selection.remove].filter((k) => known.has(k) && removable(known.get(k)!) && !mirrored(known.get(k)!));
  const replace = KIND_ORDER.filter((k) => selection.replace.has(k) && REMOVABLE.has(k));
  return {
    action,
    source: comparison.environments.source.id,
    target: comparison.environments.target.id,
    items: chosen,
    ...(remove.length && { remove }),
    arrive: selection.arrive,
    ...(replace.length && { replace }),
    ...(Object.keys(resolutions).length && { resolutions }),
    ...(selection.pastSchedules.size && { run_past_schedules: [...selection.pastSchedules] }),
    ...(typedName !== undefined && { typed_name: typedName }),
  };
}

/** Must the target's name be typed before a run? The server holds the same rule. */
export const mustTypeName = (comparison: Comparison, selection: Selection) =>
  comparison.environments.target.type === 'PRODUCTION' || selection.replace.size > 0 || [...selection.remove].length > 0;

export interface SyncReport {
  dry_run: boolean;
  arrive: 'draft' | 'keep';
  created: string[];
  updated: string[];
  unchanged: string[];
  left: string[];
  removed: string[];
  kept: Array<{ key: string; reason: string }>;
  history: number;
  schedules: { brought: number; past: string[] };
  notes: number;
  commerce: {
    price_changes: Array<{ product: string; sku: string; from: number | null; to: number | null; currency: string | null }>;
    stock_kept: number;
    new_variants: Array<{ product: string; sku: string; stock: number | null }>;
    with_orders: Array<{ product: string; skus: string[] }>;
    removed_with_orders?: Array<{ product: string; skus: string[] }>;
  };
  warnings: string[];
  safety_backup?: { id: string; label: string; expires_at: string };
  record_warning?: string;
}

const count = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

/** One sentence for what a preview would do or a run did */
export function reportSummary(report: SyncReport, target: string): string {
  const parts = [
    report.created.length ? `${count(report.created.length, 'thing')} added` : '',
    report.updated.length ? `${count(report.updated.length, 'thing')} updated` : '',
    report.removed.length ? `${count(report.removed.length, 'thing')} removed` : '',
  ].filter(Boolean);
  const verb = report.dry_run ? 'would be' : report.created.length + report.updated.length + report.removed.length === 1 ? 'was' : 'were';
  if (!parts.length) return report.dry_run ? `Nothing would change in ${target}.` : `Nothing changed in ${target}.`;
  const how = report.created.length + report.updated.length > 0 ? (report.arrive === 'draft' ? ' Pages, posts and items arrive as drafts: what is live stays live until someone publishes. Forms, redirects, banners, the theme and types that were ticked take effect at once.' : ' Content arrives as it is in the source, published where it is published there.') : '';
  return `In ${target}: ${parts.join(', ').replace(/ (added|updated|removed)/g, (_m, w: string) => ` ${verb} ${w}`)}.${how}`;
}

export const money = (amount: number | null, currency: string | null) =>
  amount === null ? 'none' : new Intl.NumberFormat('en-US', currency && /^[A-Z]{3}$/.test(currency) ? { style: 'currency', currency } : { minimumFractionDigits: 2 }).format(amount);
