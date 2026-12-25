/**
 * What only a complete package (a backup) holds, beside the content (spec 064 §3): the full version history,
 * content schedules, the environment's settings, and its integrations without their secrets.
 *
 * Restoring them is careful about where the package lands (§7):
 *  - Only a Replace restore touches them. Merge and Skip existing add content and leave the rest alone.
 *  - Into the environment the package came from, everything returns to how it was. What the package cannot hold
 *    (a signing secret, a provider's keys) is never invented: it is kept when the environment still has it, and
 *    otherwise listed under "to finish".
 *  - Into another environment, nothing that belongs to the source alone is carried over: webhooks arrive
 *    switched off, the target's own webhooks and payment providers are not touched, and version history stays
 *    with the source.
 *  - A restore never shortens a retention period: that would delete data at the next prune.
 */
import { ARRIVED_LATE_MS, isTimeOfDay, isValidRecurringRule, isValidTimeZone, windowInOrder } from '../scheduling/zones.js';
import { recordModel } from '../content-model/history-store.js';
import type { Prisma, ContentType, ScheduleStatus, ScheduleType, VersionStatus, WebhookEvent } from '@prisma/client';
import { stageFromInput, stageToApi } from '../workflow/workflow.service.js';
import { createWorkflowSchema, type WorkflowStage } from '../workflow/workflow.types.js';
import { prisma } from '../../shared/database/client.js';
import { ANCHOR_FIELD, NOTE_TYPES as NOTE_TYPE_LIST } from '../notes/notes.types.js';
import { randomBytes } from 'node:crypto';
import { GATE_EVENTS } from '../hooks/gates.types.js';
import { DEFAULT_HOOK_TIMEOUT_MS, MAX_HOOK_TIMEOUT_MS } from '../../shared/hooks/module-host.js';
import { canOpenSealed, restorePersonal, type PersonalSection, type SecretsSection } from './sensitive.js';
import { addressesInUse, copyOrdersMarked, copyProviderKeys, copySubmissions, normalizeAddress, webhookOptionId, type OptIn } from './cross-environment.js';
import type {
  ContentKind,
  PackageModelVersion,
  ImportMode,
  ImportReport,
  LoomworkPackage,
  PackageHistory,
  PackageHistoryVersion,
  PackageIntegrations,
  PackageNote,
  PackageSchedule,
  PackageSettings,
  SectionOutcome,
} from './package.types.js';

type Tx = Prisma.TransactionClient;
/** As many as an environment may have (gates.service) */
const MAX_RESTORED_GATES = 50;
const newGateSecret = () => `lwh_${randomBytes(32).toString('base64url')}`;
type Obj = Record<string, unknown>;
const isObj = (v: unknown): v is Obj => typeof v === 'object' && v !== null && !Array.isArray(v);
const iso = (d: Date | null) => d?.toISOString() ?? null;
const date = (s: string | null | undefined) => (s ? new Date(s) : null);
const json = (v: unknown) => (v ?? {}) as Prisma.InputJsonValue;
const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
const NOTE_TYPES = new Set<string>(NOTE_TYPE_LIST);

const VERSION_STATUSES = new Set(['DRAFT', 'PUBLISHED', 'RESTORED', 'SUPERSEDED']);
const SCHEDULE_TYPES = new Set(['ONE_TIME', 'RECURRING', 'EMBARGO']);
const SCHEDULE_STATUSES = new Set(['PENDING', 'ACTIVE', 'INACTIVE', 'COMPLETED', 'CANCELLED', 'FAILED']);
const RETENTION_KEYS = ['form_submissions_days', 'test_orders_days', 'form_uploads_days'] as const;

// ---------------------------------------------------------------- export

const common = (v: { versionNumber: number; locale: string; isDraft: boolean; status: string; createdAt: Date; changeSummary: string | null; changedFields: string[]; seo?: unknown }) => ({
  version: v.versionNumber,
  locale: v.locale,
  is_draft: v.isDraft,
  status: v.status,
  created_at: v.createdAt.toISOString(),
  change_summary: v.changeSummary,
  changed_fields: v.changedFields,
  ...(isObj(v.seo) && { seo: v.seo }),
});

const inOrder = <V extends { locale: string; versionNumber: number }>(versions: V[]) =>
  [...versions].sort((a, b) => a.locale.localeCompare(b.locale) || a.versionNumber - b.versionNumber);

export interface CompleteSections {
  history: PackageHistory;
  schedules: PackageSchedule[];
  notes: PackageNote[];
  settings: PackageSettings;
  integrations: PackageIntegrations;
}

/** The sections of a complete package. Never a secret: no signing secret, no provider key, no hint of one. */
export async function exportCompleteSections(organizationId: string): Promise<CompleteSections> {
  const live = { organizationId, deletedAt: null };
  const workflows = await prisma.workflowDefinition.findMany({ where: { organizationId }, orderBy: { name: 'asc' } });
  const [org, pages, posts, items, schedules, webhooks, providers, gates] = await Promise.all([
    prisma.organization.findUniqueOrThrow({ where: { id: organizationId }, select: { settings: true, auditRetention: true } }),
    prisma.page.findMany({ where: live, include: { pageType: { select: { slug: true } }, versions: true }, orderBy: { slug: 'asc' } }),
    prisma.post.findMany({ where: live, include: { versions: true }, orderBy: { slug: 'asc' } }),
    prisma.collectionItem.findMany({ where: live, include: { collection: { select: { key: true } }, versions: true }, orderBy: { numericId: 'asc' } }),
    prisma.contentSchedule.findMany({ where: { organizationId }, orderBy: { createdAt: 'asc' } }),
    prisma.webhook.findMany({ where: { organizationId }, orderBy: [{ name: 'asc' }, { url: 'asc' }] }),
    prisma.commerceCredential.findMany({ where: { organizationId }, orderBy: { provider: 'asc' }, select: { provider: true, enabled: true, mode: true } }),
    prisma.hookGate.findMany({ where: { organizationId }, orderBy: { name: 'asc' } }),
  ]);

  const history: PackageHistory = {
    pages: pages.map((p) => ({
      page_type: p.pageType?.slug ?? null,
      slug: p.slug,
      versions: inOrder(p.versions).map((v): PackageHistoryVersion => ({ ...common(v), title: v.title, fields: (v.fields ?? {}) as Obj })),
    })),
    posts: posts.map((p) => ({
      slug: p.slug,
      versions: inOrder(p.versions).map((v): PackageHistoryVersion => ({
        ...common(v), title: v.title, body: v.body, summary: v.summary, featured_image: v.featuredImage,
        featured_image_alt: v.featuredImageAlt, seo_title: v.seoTitle, seo_description: v.seoDescription,
      })),
    })),
    collection_items: items.map((i) => ({
      collection: i.collection.key,
      ref: i.numericId,
      versions: inOrder(i.versions).map((v): PackageHistoryVersion => ({ ...common(v), fields: (v.fields ?? {}) as Obj })),
    })),
  };

  // Spec 079: as history, since it is what these versions held
  const retired = await prisma.retiredField.findMany({
    where: { organizationId }, orderBy: [{ retiredAt: 'asc' }, { id: 'asc' }],
    include: { pageType: { select: { slug: true } }, collection: { select: { key: true } }, values: { orderBy: { id: 'asc' } } },
  });
  if (retired.length) {
    const of = new Map<string, { slug?: string; ref?: number; locale: string; version: number }>();
    for (const p of pages) for (const v of p.versions) of.set(v.id, { slug: p.slug, locale: v.locale, version: v.versionNumber });
    for (const i of items) for (const v of i.versions) of.set(v.id, { ref: i.numericId, locale: v.locale, version: v.versionNumber });
    history.retired_fields = retired.map((r) => ({
      ...(r.pageType ? { page_type: r.pageType.slug } : { collection: r.collection!.key }),
      container: r.container, key: r.key, definition: r.definition, reason: r.reason, retired_at: r.retiredAt.toISOString(),
      // Those of an item in the trash stay behind with it
      values: r.values.flatMap((v) => { const at = of.get((v.pageVersionId ?? v.itemVersionId)!); return at ? [{ ...at, at: v.at, value: v.value }] : []; }),
    }));
  }

  const model = await prisma.modelVersion.findMany({
    where: { organizationId }, orderBy: [{ createdAt: 'asc' }, { number: 'asc' }, { id: 'asc' }],
    include: { pageType: { select: { slug: true } }, collection: { select: { key: true } }, component: { select: { key: true } } },
  });
  if (model.length) {
    history.model_versions = model.map((v) => ({
      ...(v.pageType ? { page_type: v.pageType.slug } : v.collection ? { collection: v.collection.key } : { component: v.component!.key }),
      number: v.number, name: v.name, definition: v.definition, own: v.own, renames: v.renames, summary: v.summary, source: v.source, restored_from: v.restoredFrom, created_at: v.createdAt.toISOString(),
    }));
  }

  const pageById = new Map(pages.map((p) => [p.id, p]));
  const postById = new Map(posts.map((p) => [p.id, p]));
  const itemById = new Map(items.map((i) => [i.id, i]));
  /** How a package names an item: by what stays the same when ids change */
  const keyOf = (contentType: string, contentId: string): Pick<PackageSchedule, 'content_type' | 'page_type' | 'slug' | 'collection' | 'ref'> | null => {
    if (contentType === 'PAGE') {
      const p = pageById.get(contentId);
      return p ? { content_type: 'page', page_type: p.pageType?.slug ?? null, slug: p.slug } : null;
    }
    if (contentType === 'POST') {
      const p = postById.get(contentId);
      return p ? { content_type: 'post', slug: p.slug } : null;
    }
    const i = itemById.get(contentId);
    return i ? { content_type: 'collection_item', collection: i.collection.key, ref: i.numericId } : null;
  };

  // Spec 071: review notes, with their replies
  const noteRows = await prisma.contentNote.findMany({ where: { organizationId }, include: { replies: { orderBy: [{ createdAt: 'asc' }, { id: 'asc' }] } }, orderBy: [{ createdAt: 'asc' }, { id: 'asc' }] });
  const notes: PackageNote[] = [];
  for (const n of noteRows) {
    const key = keyOf(n.contentType, n.contentId);
    // A note whose item is gone (or in the trash, which a package does not hold) has nothing to be restored onto
    if (!key) continue;
    const { ref: refItem, ...where } = key;
    notes.push({
      ref: n.id,
      ...where,
      ...(refItem !== undefined && { ref_item: refItem }),
      type: n.type,
      body: n.body,
      status: n.status,
      locale: n.locale,
      version: n.versionNumber,
      anchor: n.anchorField ? { field: n.anchorField, ...(n.anchorBlock !== null && { block: n.anchorBlock }) } : null,
      resolved_at: iso(n.resolvedAt),
      edited_at: iso(n.editedAt),
      created_at: n.createdAt.toISOString(),
      replies: n.replies.map((r) => ({ ref: r.id, body: r.body, edited_at: iso(r.editedAt), created_at: r.createdAt.toISOString() })),
    });
  }

  const packed: PackageSchedule[] = [];
  for (const s of schedules) {
    // A schedule whose content is gone has nothing to be restored onto
    const key = keyOf(s.contentType, s.contentId);
    if (!key) continue;
    packed.push({
      ...key,
      schedule_type: s.scheduleType,
      publish_at: iso(s.publishAt),
      unpublish_at: iso(s.unpublishAt),
      recurring_rule: s.recurringRule ?? null,
      window_start: s.windowStart,
      window_end: s.windowEnd,
      timezone: s.timezone,
      status: s.status,
      last_executed_at: iso(s.lastExecutedAt),
      next_execution_at: iso(s.nextExecutionAt),
      execution_count: s.executionCount,
    });
  }

  const { site: _site, ...organization } = isObj(org.settings) ? org.settings : {};
  return {
    history,
    schedules: packed,
    notes,
    settings: {
      organization,
      audit_retention: org.auditRetention,
      workflows: workflows.map((w) => ({
        name: w.name, description: w.description, content_types: [...w.contentTypes], is_default: w.isDefault, is_active: w.isActive,
        stages: Array.isArray(w.stages) ? (w.stages as unknown[]) : [],
      })),
    },
    integrations: {
      webhooks: webhooks.map((w) => ({
        name: w.name, url: w.url, events: [...w.events], is_active: w.isActive, include_answers: w.includeAnswers, has_secret: !!w.secret,
      })),
      payment_providers: providers.map((p) => ({ provider: p.provider, enabled: p.enabled, mode: p.mode })),
      // Spec 067: never the signing secret
      ...(gates.length && {
        hook_gates: gates.map((g) => ({ id: g.id, name: g.name, events: [...g.events], url: g.url, timeout_ms: g.timeoutMs, fail_mode: g.failMode, priority: g.priority, include_answers: g.includeAnswers, is_active: g.isActive })),
      }),
    },
  };
}

/** The names a backup list shows for what a package holds. */
export function holdsOf(pkg: LoomworkPackage): string[] {
  return [
    'content',
    ...(pkg.media?.some((m) => typeof m.data === 'string') ? ['media'] : []),
    ...(pkg.history ? ['history'] : []),
    ...(pkg.schedules ? ['schedules'] : []),
    ...(pkg.notes ? ['notes'] : []),
    ...(pkg.settings ? ['settings'] : []),
    ...(pkg.integrations ? ['integrations'] : []),
    ...Object.keys(pkg.encrypted ?? {}),
  ];
}

// ---------------------------------------------------------------- restore

export interface RestoreContext {
  mode: ImportMode;
  /** The package was made in this environment */
  same: boolean;
  /** The package was made in another environment of the same tenant, on this installation (spec 064 §7.3) */
  sibling?: boolean;
  /** What was asked to be carried over from a sibling environment */
  optIn?: OptIn;
  /** The kinds a Replace restore emptied and refilled */
  replacing: Set<ContentKind>;
  /** collection key -> package ref -> numeric id here */
  refMaps: Map<string, Map<number, number>>;
  /** Names of the encrypted sections the package has (spec 064 §5) */
  encrypted?: string[];
  /** Those sections decrypted, when the password was given; null when it was not */
  sensitive?: Record<string, unknown> | null;
}

const versionStatus = (v: PackageHistoryVersion): VersionStatus =>
  (VERSION_STATUSES.has(v.status) ? v.status : v.is_draft ? 'DRAFT' : 'PUBLISHED') as VersionStatus;

/**
 * Review workflows (spec 051), matched by name. A restore adds and updates definitions and never deletes one:
 * deleting a workflow deletes the review history of everything that went through it. Items in review are not in
 * a package, so a definition whose stages would leave such an item at a stage that no longer exists keeps the
 * stages it has. People named at a stage are Admin UI users of the installation the package came from.
 */
async function restoreWorkflows(tx: Tx, organizationId: string, packed: PackageSettings['workflows'], ctx: RestoreContext, toFinish: string[]): Promise<number> {
  if (!Array.isArray(packed) || packed.length === 0) return 0;
  const here = ctx.same || ctx.sibling === true;
  let restored = 0;
  let people = 0;
  const kept: string[] = [];

  const invalid: string[] = [];
  const FROM_DB: Record<string, 'page' | 'post' | 'collection_item'> = { PAGE: 'page', POST: 'post', COLLECTION_ITEM: 'collection_item' };

  for (const w of packed.slice(0, 100)) {
    if (!isObj(w) || typeof w.name !== 'string' || !w.name.trim() || !Array.isArray(w.stages)) continue;
    const name = w.name.trim().slice(0, 100);
    // A package is a file: its stages go through the same checks as a workflow made through the API, and are
    // stored in the shape those checks produce. Anything else would be read later by code that trusts it.
    const checked = createWorkflowSchema.safeParse({
      name,
      content_types: (Array.isArray(w.content_types) ? w.content_types : []).map((t) => FROM_DB[String(t)]).filter(Boolean),
      stages: w.stages.filter(isObj).map((stage) => {
        const api: Record<string, unknown> = stageToApi(stage as unknown as WorkflowStage);
        const named = Array.isArray(api.specific_assignees) ? api.specific_assignees.length : 0;
        if (!here && named) {
          people += named;
          delete api.specific_assignees;
        }
        // Drop what is absent, so "not set" stays not set
        return Object.fromEntries(Object.entries(api).filter(([, v]) => v !== undefined && v !== null));
      }),
    });
    if (!checked.success) {
      invalid.push(name);
      continue;
    }
    const contentTypes = checked.data.content_types.map((t) => t.toUpperCase() as ContentType);
    const stages = checked.data.stages.map(stageFromInput) as unknown as Obj[];

    const data = {
      description: typeof w.description === 'string' ? w.description.slice(0, 500) : null,
      contentTypes,
      isActive: w.is_active !== false,
      isDefault: w.is_default === true,
      stages: stages as Prisma.InputJsonValue,
    };
    if (data.isDefault) {
      await tx.workflowDefinition.updateMany({ where: { organizationId, name: { not: name }, isDefault: true, contentTypes: { hasSome: contentTypes } }, data: { isDefault: false } });
    }
    const existing = await tx.workflowDefinition.findFirst({ where: { organizationId, name }, select: { id: true } });
    if (!existing) {
      await tx.workflowDefinition.create({ data: { organizationId, name, ...data } });
    } else {
      const ids = new Set(stages.map((stage) => stage.id));
      const waiting = await tx.workflowInstance.findMany({ where: { workflowId: existing.id, status: 'IN_PROGRESS' }, select: { currentStageId: true }, distinct: ['currentStageId'] });
      const stranded = waiting.some((i) => !ids.has(i.currentStageId));
      if (stranded) kept.push(name);
      const { stages: packedStages, ...rest } = data;
      await tx.workflowDefinition.update({ where: { id: existing.id }, data: stranded ? rest : { ...rest, stages: packedStages } });
    }
    restored++;
  }

  if (invalid.length) {
    toFinish.push(`${invalid.map((n) => `"${n}"`).join(', ')}: the package's version of this review workflow is not a valid workflow, so it was not restored.`);
  }
  if (kept.length) {
    toFinish.push(`${kept.map((n) => `"${n}"`).join(', ')}: items are in review at a stage the package's version of the workflow does not have, so its stages were left as they are. Finish or cancel those reviews, then restore again or edit the workflow.`);
  }
  if (people) {
    toFinish.push(`Review workflows named ${plural(people, 'person', 'people')} at their stages. People belong to the installation the package came from, so the stages were restored without them: assign people under each workflow.`);
  }
  return restored;
}

/** Apply the sections only a complete package has, inside the restore's transaction. */
/**
 * Spec 067: HTTP gates travel like webhooks. Back into the same environment they are set back to the package: a
 * gate that still exists keeps its secret, a gate that was deleted comes back with its secret if the package
 * holds it (level `everything`) and otherwise switched off with a new one, and gates added since are removed.
 * Another environment keeps its own gates; the package's arrive switched off, each with a new secret.
 */
async function restoreHookGates(tx: Tx, organizationId: string, packed: NonNullable<LoomworkPackage['integrations']>['hook_gates'], ctx: RestoreContext, secrets: SecretsSection | null, toFinish: string[]): Promise<{ parts: string[]; secrets: number }> {
  // What a package says about a gate is checked like what a person types: a clean name, used once, and an
  // http(s) address without credentials
  const names = new Set<string>();
  const usable = (g: { name?: unknown; url?: unknown } | null | undefined): boolean => {
    if (typeof g?.name !== 'string' || typeof g.url !== 'string' || g.url.length > 2048) return false;
    if (!g.name.trim() || g.name.length > 100 || g.name !== g.name.trim() || /[\u0000-\u001f\u007f]/.test(g.name) || names.has(g.name)) return false;
    try {
      const url = new URL(g.url);
      if ((url.protocol !== 'https:' && url.protocol !== 'http:') || url.username || url.password) return false;
    } catch {
      return false;
    }
    names.add(g.name);
    return true;
  };
  const wanted = (Array.isArray(packed) ? packed : []).filter(usable).slice(0, MAX_RESTORED_GATES);
  const existing = await tx.hookGate.findMany({ where: { organizationId } });
  if (wanted.length === 0 && !(ctx.same && existing.length)) return { parts: [], secrets: 0 };
  const known = new Map((ctx.same && Array.isArray(secrets?.hook_gates) ? secrets.hook_gates : []).filter((g) => typeof g?.name === 'string' && typeof g?.secret === 'string' && g.secret.length > 0).map((g) => [g.name, g.secret]));
  const byName = new Map(existing.map((g) => [g.name, g]));
  const seen = new Set<string>();
  const within = (value: unknown, min: number, max: number, fallback: number) => (typeof value === 'number' && Number.isInteger(value) && value >= min && value <= max ? value : fallback);
  let added = 0;
  let setBack = 0;
  let restoredSecrets = 0;
  const off: string[] = [];
  for (const g of wanted) {
    const data = {
      events: (Array.isArray(g.events) ? g.events : []).filter((e): e is string => typeof e === 'string' && (GATE_EVENTS as readonly string[]).includes(e)),
      url: g.url,
      timeoutMs: within(g.timeout_ms, 100, MAX_HOOK_TIMEOUT_MS, DEFAULT_HOOK_TIMEOUT_MS),
      failMode: g.fail_mode === 'open' ? 'open' : 'closed',
      priority: within(g.priority, -100_000, 100_000, 100),
      includeAnswers: g.include_answers === true,
    };
    const match = byName.get(g.name);
    const secret = known.get(g.name);
    if (ctx.same) {
      if (match) {
        seen.add(match.id);
        await tx.hookGate.update({ where: { id: match.id }, data: { ...data, isActive: g.is_active !== false, ...(secret && { secret }) } });
        setBack++;
        if (secret) restoredSecrets++;
      } else {
        // Its id is kept when it is free, so form pipelines' hook steps that named it still find it
        const idFree = typeof g.id === 'string' && /^[a-z0-9]{20,32}$/.test(g.id) && !(await tx.hookGate.findUnique({ where: { id: g.id }, select: { id: true } }));
        const row = await tx.hookGate.create({ data: { ...(idFree && { id: g.id }), organizationId, name: g.name, ...data, secret: secret ?? newGateSecret(), isActive: secret ? g.is_active !== false : false } });
        seen.add(row.id);
        added++;
        if (secret) restoredSecrets++;
        else off.push(g.name);
      }
    } else if (!match) {
      // Another environment: the address and the secret are the source's. It does not ask anyone until someone
      // here has checked the address and given the receiver the new secret.
      await tx.hookGate.create({ data: { organizationId, name: g.name, ...data, secret: newGateSecret(), isActive: false } });
      added++;
      off.push(g.name);
    }
  }
  let removed = 0;
  if (ctx.same) {
    const gone = existing.filter((g) => !seen.has(g.id)).map((g) => g.id);
    if (gone.length) removed = (await tx.hookGate.deleteMany({ where: { id: { in: gone }, organizationId } })).count;
  }
  if (off.length) {
    toFinish.push(
      ctx.same
        ? `${plural(off.length, 'HTTP gate was', 'HTTP gates were')} recreated switched off with a new signing secret (${off.join(', ')}): a backup of this level holds no secrets. Rotate the secret under Settings → Hooks, give it to the receiver, then switch the gate on. Until then nothing is asked, and a form pipeline's hook step that names one counts as refused.`
        : `${plural(off.length, 'HTTP gate is', 'HTTP gates are')} switched off (${off.join(', ')}): the address and secret belonged to the environment the package came from. Check each address, rotate the secret under Settings → Hooks and switch it on. Form pipelines' hook steps that named a gate must be pointed at the copy.`
    );
  }
  return {
    parts: [added ? `${plural(added, 'HTTP gate')} added${off.length ? ' (switched off)' : ''}` : '', setBack ? `${plural(setBack, 'HTTP gate')} set back` : '', removed ? `${plural(removed, 'HTTP gate')} removed` : ''].filter(Boolean),
    secrets: restoredSecrets,
  };
}

/**
 * Spec 079: the history of each type and component as it was, in place of the one the import just began. What the
 * package has no history of keeps its own.
 */
async function restoreModelVersions(tx: Prisma.TransactionClient, organizationId: string, versions: PackageModelVersion[], replacing: Set<ContentKind>): Promise<void> {
  const by = <T extends { id: string }>(rows: T[], name: (row: T) => string) => new Map(rows.map((r) => [name(r), r.id]));
  const types = replacing.has('page_types') ? by(await tx.pageType.findMany({ where: { organizationId }, select: { id: true, slug: true } }), (t) => t.slug) : new Map<string, string>();
  const components = replacing.has('page_types') ? by(await tx.component.findMany({ where: { organizationId }, select: { id: true, key: true } }), (c) => c.key) : new Map<string, string>();
  const collections = replacing.has('collections') ? by(await tx.collection.findMany({ where: { organizationId }, select: { id: true, key: true } }), (c) => c.key) : new Map<string, string>();
  const rows = versions.flatMap((v): Prisma.ModelVersionCreateManyInput[] => {
    const pageTypeId = v.page_type !== undefined ? types.get(v.page_type) : undefined;
    const collectionId = v.collection !== undefined ? collections.get(v.collection) : undefined;
    const componentId = v.component !== undefined ? components.get(v.component) : undefined;
    if (!pageTypeId && !collectionId && !componentId) return [];
    return [{
      organizationId, ...(pageTypeId ? { pageTypeId } : collectionId ? { collectionId } : { componentId: componentId! }), number: v.number, name: v.name, definition: json(v.definition), own: v.own, renames: json(v.renames),
      ...(v.summary != null && { summary: json(v.summary) }), source: v.source, restoredFrom: v.restored_from, createdAt: new Date(v.created_at),
    }];
  });
  if (!rows.length) return;
  const ids = (key: 'pageTypeId' | 'collectionId' | 'componentId') => [...new Set(rows.flatMap((r) => r[key] ?? []))];
  await tx.modelVersion.deleteMany({ where: { organizationId, OR: [{ pageTypeId: { in: ids('pageTypeId') } }, { collectionId: { in: ids('collectionId') } }, { componentId: { in: ids('componentId') } }] } });
  await tx.modelVersion.createMany({ data: rows });
  // What the package's newest version does not say, such as a component it could not change here, is a version more
  await recordModel(tx, organizationId, { source: 'import' });
}

export async function restoreCompleteSections(tx: Tx, organizationId: string, pkg: LoomworkPackage, ctx: RestoreContext, report: ImportReport): Promise<void> {
  const sections: SectionOutcome[] = (report.sections ??= []);
  const toFinish: string[] = (report.to_finish ??= []);
  const has = { history: pkg.history, schedules: pkg.schedules, notes: pkg.notes, settings: pkg.settings, integrations: pkg.integrations };
  const sealed = ctx.encrypted ?? [];
  if (!has.history && !has.schedules && !has.notes && !has.settings && !has.integrations && !sealed.length) return;

  if (ctx.mode !== 'replace') {
    const why = 'Only a Replace restore changes it: this import added and updated content and left the rest as it is.';
    for (const name of ['history', 'schedules', 'notes', 'settings', 'integrations'] as const) if (has[name]) sections.push({ name, outcome: 'skipped', detail: why });
    for (const name of ['personal', 'secrets'] as const) if (sealed.includes(name)) sections.push({ name, outcome: 'skipped', detail: why });
    return;
  }

  const live = { organizationId, deletedAt: null };
  const findPage = (slug: string | undefined, type: string | null | undefined) =>
    slug ? tx.page.findFirst({ where: { ...live, slug, ...(type ? { pageType: { slug: type } } : { pageTypeId: null }) }, select: { id: true } }) : null;
  const findPost = (slug: string | undefined) => (slug ? tx.post.findFirst({ where: { ...live, slug }, select: { id: true } }) : null);
  const findItem = (collection: string | undefined, ref: number | undefined) => {
    if (!collection || ref === undefined) return null;
    const numericId = ctx.refMaps.get(collection)?.get(ref) ?? ref;
    return tx.collectionItem.findFirst({ where: { ...live, numericId, collection: { key: collection } }, select: { id: true } });
  };

  // --- Version history -------------------------------------------------------
  if (pkg.history) {
    if (!ctx.same) {
      sections.push({ name: 'history', outcome: 'skipped', detail: 'Version history stays with the environment it was made in: this copy starts from the latest versions.' });
    } else {
      let versions = 0;
      let items = 0;
      if (ctx.replacing.has('pages')) {
        for (const p of pkg.history.pages ?? []) {
          const row = await findPage(p.slug, p.page_type);
          if (!row || !p.versions?.length) continue;
          await tx.pageVersion.deleteMany({ where: { pageId: row.id } });
          await tx.pageVersion.createMany({
            data: p.versions.map((v) => ({
              pageId: row.id, locale: v.locale, versionNumber: v.version, status: versionStatus(v), title: v.title ?? '', fields: json(v.fields),
              ...(isObj(v.seo) && { seo: v.seo as Prisma.InputJsonValue }), changeSummary: v.change_summary ?? null, changedFields: v.changed_fields ?? [],
              isDraft: v.is_draft, createdAt: new Date(v.created_at),
            })),
          });
          versions += p.versions.length;
          items++;
        }
      }
      if (ctx.replacing.has('posts')) {
        for (const p of pkg.history.posts ?? []) {
          const row = await findPost(p.slug);
          if (!row || !p.versions?.length) continue;
          await tx.postVersion.deleteMany({ where: { postId: row.id } });
          await tx.postVersion.createMany({
            data: p.versions.map((v) => ({
              postId: row.id, locale: v.locale, versionNumber: v.version, status: versionStatus(v), title: v.title ?? '', body: v.body ?? '',
              summary: v.summary ?? null, featuredImage: v.featured_image ?? null, featuredImageAlt: v.featured_image_alt ?? null,
              seoTitle: v.seo_title ?? null, seoDescription: v.seo_description ?? null,
              ...(isObj(v.seo) && { seo: v.seo as Prisma.InputJsonValue }), changeSummary: v.change_summary ?? null, changedFields: v.changed_fields ?? [],
              isDraft: v.is_draft, createdAt: new Date(v.created_at),
            })),
          });
          versions += p.versions.length;
          items++;
        }
      }
      if (ctx.replacing.has('collection_items')) {
        for (const i of pkg.history.collection_items ?? []) {
          const row = await findItem(i.collection, i.ref);
          if (!row || !i.versions?.length) continue;
          await tx.collectionItemVersion.deleteMany({ where: { collectionItemId: row.id } });
          await tx.collectionItemVersion.createMany({
            data: i.versions.map((v) => ({
              collectionItemId: row.id, locale: v.locale, versionNumber: v.version, status: versionStatus(v), fields: json(v.fields),
              ...(isObj(v.seo) && { seo: v.seo as Prisma.InputJsonValue }), changeSummary: v.change_summary ?? null, changedFields: v.changed_fields ?? [],
              isDraft: v.is_draft, createdAt: new Date(v.created_at),
            })),
          });
          versions += i.versions.length;
          items++;
        }
      }
      // The versions that retired values belonged to were just replaced, so what is here now is the package's
      if (ctx.replacing.has('pages')) await tx.retiredField.deleteMany({ where: { organizationId, pageTypeId: { not: null } } });
      if (ctx.replacing.has('collection_items')) await tx.retiredField.deleteMany({ where: { organizationId, collectionId: { not: null } } });
      for (const r of pkg.history.retired_fields ?? []) {
        if (!ctx.replacing.has(r.page_type ? 'pages' : 'collection_items')) continue;
        const owner = r.page_type
          ? await tx.pageType.findFirst({ where: { organizationId, slug: r.page_type }, select: { id: true } })
          : await tx.collection.findFirst({ where: { organizationId, key: r.collection ?? '' }, select: { id: true } });
        if (!owner) continue;
        const values: Prisma.RetiredValueCreateWithoutFieldInput[] = [];
        const found = new Map<string, string | null>();
        for (const v of r.values ?? []) {
          const name = JSON.stringify([v.slug ?? v.ref, v.locale, v.version]);
          if (!found.has(name)) {
            const item = r.page_type ? await findPage(v.slug, r.page_type) : await findItem(r.collection, v.ref);
            const at = { locale: v.locale, versionNumber: v.version };
            const version = !item ? null : r.page_type ? await tx.pageVersion.findFirst({ where: { pageId: item.id, ...at }, select: { id: true } }) : await tx.collectionItemVersion.findFirst({ where: { collectionItemId: item.id, ...at }, select: { id: true } });
            found.set(name, version?.id ?? null);
          }
          const id = found.get(name);
          if (id) values.push({ at: v.at, value: v.value as Prisma.InputJsonValue, ...(r.page_type ? { pageVersion: { connect: { id } } } : { itemVersion: { connect: { id } } }) });
        }
        await tx.retiredField.create({
          data: {
            organizationId, ...(r.page_type ? { pageTypeId: owner.id } : { collectionId: owner.id }), container: r.container, key: r.key, definition: json(r.definition),
            reason: r.reason, retiredAt: new Date(r.retired_at), values: { create: values },
          },
        });
      }
      await restoreModelVersions(tx, organizationId, pkg.history.model_versions ?? [], ctx.replacing);
      sections.push({ name: 'history', outcome: 'restored', detail: `${plural(versions, 'version')} of ${plural(items, 'item')}.` });
    }
  }

  // --- Schedules: they belong to the content, so they follow it ------------------
  if (pkg.schedules) {
    const kindOf = { page: 'pages', post: 'posts', collection_item: 'collection_items' } as const;
    const typeOf = { page: 'PAGE', post: 'POST', collection_item: 'COLLECTION_ITEM' } as const;
    const replaced = (Object.keys(kindOf) as Array<keyof typeof kindOf>).filter((k) => ctx.replacing.has(kindOf[k]));
    await tx.contentSchedule.deleteMany({ where: { organizationId, contentType: { in: replaced.map((k) => typeOf[k]) } } });
    let restored = 0;
    let lost = 0;
    for (const s of pkg.schedules) {
      if (!replaced.includes(s.content_type) || !SCHEDULE_TYPES.has(s.schedule_type)) continue;
      const row = s.content_type === 'page' ? await findPage(s.slug, s.page_type) : s.content_type === 'post' ? await findPost(s.slug) : await findItem(s.collection, s.ref);
      if (!row) {
        lost++;
        continue;
      }
      // Spec 083: what a package says about time is checked as the routes check it. A rule or a window that could
      // make every run throw is not brought in; a zone that is none becomes UTC (the times are moments anyway).
      const recurring = s.schedule_type === 'RECURRING';
      const windows = [s.window_start, s.window_end].every((w) => w === null || w === undefined || isTimeOfDay(w));
      if (recurring ? !isValidRecurringRule(s.recurring_rule) || !windows || !windowInOrder(s.window_start, s.window_end) : !windows) {
        lost++;
        continue;
      }
      const status = (SCHEDULE_STATUSES.has(s.status) ? s.status : 'PENDING') as ScheduleStatus;
      // A schedule to publish whose time passed while it was in the backup would act the moment it arrived, and
      // would put on the site whatever is newest now. It does not run by itself: it comes back as one that could
      // not run, and says why.
      const due = date(s.publish_at);
      const late = !recurring && status === 'PENDING' && due !== null && due.getTime() < Date.now() - ARRIVED_LATE_MS;
      await tx.contentSchedule.create({
        data: {
          organizationId, contentType: typeOf[s.content_type], contentId: row.id, scheduleType: s.schedule_type as ScheduleType,
          publishAt: due, unpublishAt: date(s.unpublish_at),
          ...(recurring && { recurringRule: s.recurring_rule as Prisma.InputJsonValue }),
          windowStart: s.window_start ?? null, windowEnd: s.window_end ?? null, timezone: isValidTimeZone(s.timezone) ? s.timezone : 'UTC',
          status: late ? 'FAILED' : status,
          ...(late && { failure: { reason: 'arrived_late', message: 'It arrived with a backup after its time.', at: new Date().toISOString(), step: 'publish' } }),
          lastExecutedAt: date(s.last_executed_at), nextExecutionAt: late ? null : date(s.next_execution_at), executionCount: s.execution_count ?? 0,
        },
      });
      restored++;
    }
    sections.push({
      name: 'schedules', outcome: 'restored',
      detail: `${plural(restored, 'schedule')}.${lost ? ` ${plural(lost, 'schedule')} left out: the content is not in the package.` : ''}`,
    });
  }

  // --- Review notes (spec 071): they belong to the content, so they follow it ----
  // (The notes of replaced content were deleted with it, whether or not the package has this section.)
  if (pkg.notes) {
    const kindOf = { page: 'pages', post: 'posts', collection_item: 'collection_items' } as const;
    const typeOf = { page: 'PAGE', post: 'POST', collection_item: 'COLLECTION_ITEM' } as const;
    const replaced = (Object.keys(kindOf) as Array<keyof typeof kindOf>).filter((k) => ctx.replacing.has(kindOf[k]));
    const text = (v: unknown, max: number): string => (typeof v === 'string' ? v.slice(0, max) : '');
    const ID = /^[a-z0-9]{20,32}$/;
    // Who wrote a note is not in this section (see PackageNote): until the personal section says, it was "a backup"
    const unknownAuthor = { type: 'system', id: 'restored' };
    const taken = new Set<string>();
    /** The id the note or reply had, when it is free here (it always is in the environment it came from) */
    const idFor = async (ref: unknown, exists: (id: string) => Promise<number>): Promise<string | undefined> => {
      if (typeof ref !== 'string' || !ID.test(ref) || taken.has(ref) || (await exists(ref)) > 0) return undefined;
      taken.add(ref);
      return ref;
    };
    let restored = 0;
    let lost = 0;
    for (const n of Array.isArray(pkg.notes) ? pkg.notes.slice(0, 100_000) : []) {
      if (!isObj(n) || !replaced.includes(n.content_type) || !NOTE_TYPES.has(n.type) || !text(n.body, 5000)) continue;
      const row = n.content_type === 'page' ? await findPage(n.slug, n.page_type) : n.content_type === 'post' ? await findPost(n.slug) : await findItem(n.collection, n.ref_item);
      if (!row) {
        lost++;
        continue;
      }
      const anchor = isObj(n.anchor) && typeof n.anchor.field === 'string' && n.anchor.field.length <= 600 && ANCHOR_FIELD.test(n.anchor.field) ? n.anchor : null;
      const resolved = n.status === 'resolved';
      const noteId = await idFor(n.ref, (id) => tx.contentNote.count({ where: { id } }));
      const replies = [];
      for (const r of Array.isArray(n.replies) ? n.replies.slice(0, 200) : []) {
        if (!isObj(r) || !text(r.body, 5000)) continue;
        const replyId = await idFor(r.ref, (id) => tx.contentNoteReply.count({ where: { id } }));
        replies.push({ ...(replyId && { id: replyId }), body: text(r.body, 5000), author: unknownAuthor, editedAt: date(r.edited_at), ...(date(r.created_at) && { createdAt: date(r.created_at)! }) });
      }
      await tx.contentNote.create({
        data: {
          ...(noteId && { id: noteId }),
          organizationId, contentType: typeOf[n.content_type], contentId: row.id,
          type: n.type, body: text(n.body, 5000), status: resolved ? 'resolved' : 'open',
          locale: typeof n.locale === 'string' ? n.locale.slice(0, 35) : null,
          versionNumber: Number.isInteger(n.version) && (n.version as number) >= 1 && (n.version as number) <= 2_147_483_647 ? n.version : null,
          anchorField: anchor ? anchor.field : null,
          anchorBlock: anchor && typeof anchor.block === 'string' && /^(0|[1-9]\d{0,3})$/.test(anchor.block) ? anchor.block : null,
          author: unknownAuthor,
          ...(resolved && { resolvedBy: unknownAuthor, resolvedAt: date(n.resolved_at) ?? new Date() }),
          editedAt: date(n.edited_at),
          ...(date(n.created_at) && { createdAt: date(n.created_at)! }),
          replies: { create: replies },
        },
      });
      restored++;
    }
    sections.push({
      name: 'notes', outcome: 'restored',
      detail: `${plural(restored, 'review note')}.${lost ? ` ${plural(lost, 'review note')} left out: the content is not in the package.` : ''} Who wrote them is personal data: it comes back only with an encrypted backup, restored into the environment it was made in.`,
    });
  }

  // --- Settings ------------------------------------------------------------------
  if (pkg.settings) {
    const org = await tx.organization.findUniqueOrThrow({ where: { id: organizationId }, select: { settings: true, auditRetention: true } });
    const current = isObj(org.settings) ? org.settings : {};
    const next: Obj = { ...(isObj(pkg.settings.organization) ? pkg.settings.organization : {}) };
    delete next.site;
    // The site settings have their own section, and were merged just before (the site address stays the target's)
    if (current.site !== undefined) next.site = current.site;

    // Never shorten a retention period by restoring: the next prune would delete what the longer period kept
    const was = isObj(current.retention) ? current.retention : {};
    const wanted = isObj(next.retention) ? { ...next.retention } : null;
    const kept: string[] = [];
    if (wanted) {
      for (const key of RETENTION_KEYS) {
        const now = typeof was[key] === 'number' ? (was[key]) : null;
        const then = typeof wanted[key] === 'number' ? (wanted[key]) : null;
        if (then !== null && (now === null || now > then)) {
          wanted[key] = now;
          kept.push(key);
        }
      }
      next.retention = wanted;
    }
    await tx.organization.update({ where: { id: organizationId }, data: { settings: next as Prisma.InputJsonValue } });
    if (kept.length) {
      toFinish.push('A retention period was shorter in the package than it is here. The longer one was kept, because shortening it deletes data at the next clean-up. Change it under Settings → Data retention if you mean to.');
    }
    if (pkg.settings.audit_retention && pkg.settings.audit_retention !== org.auditRetention) {
      toFinish.push(`Audit log retention was "${pkg.settings.audit_retention}" in the package and is "${org.auditRetention}" here. It is set for the whole tenant under Settings → Audit Log, so a restore does not change it.`);
    }
    const workflows = await restoreWorkflows(tx, organizationId, pkg.settings.workflows, ctx, toFinish);
    sections.push({
      name: 'settings', outcome: 'restored',
      detail: `Languages, form and retention settings${workflows ? `, ${plural(workflows, 'review workflow')}` : ''}.${ctx.same ? '' : ' The site address stays this environment\'s own.'}`,
    });
  }

  // Secrets are applied with the integrations they belong to, and only where they came from
  // Choices count only between sibling environments
  const optIn: OptIn = ctx.sibling ? (ctx.optIn ?? {}) : {};
  const opted: string[] = [];
  const available = isObj(ctx.sensitive?.secrets) ? (ctx.sensitive.secrets as unknown as SecretsSection) : null;
  const secrets = ctx.same || ctx.sibling ? available : null;
  const webhookSecret = new Map((Array.isArray(secrets?.webhooks) ? secrets.webhooks : []).filter((w) => typeof w?.secret === 'string').map((w) => [`${w.url}\n${w.name}`, w.secret]));
  const providerSecret = new Map((Array.isArray(secrets?.payment_providers) ? secrets.payment_providers : []).filter((p) => typeof p?.provider === 'string').map((p) => [p.provider, p]));
  let secretsRestored = 0;

  // --- Integrations --------------------------------------------------------------
  if (pkg.integrations) {
    const wanted = Array.isArray(pkg.integrations.webhooks) ? pkg.integrations.webhooks : [];
    const existing = await tx.webhook.findMany({ where: { organizationId } });
    const keyOf = (w: { name: string; url: string }) => `${w.url}\n${w.name}`;
    const byKey = new Map(existing.map((w) => [keyOf(w), w]));
    const byUrl = new Map(existing.map((w) => [w.url, w]));
    const seen = new Set<string>();
    let created = 0;
    let updated = 0;
    let off = 0;
    const needSecret: string[] = [];
    // Addresses other environments of the tenant call now: a webhook is not switched on here for one of them
    const inUse = ctx.sibling && Object.values(optIn.webhooks ?? {}).some((c) => c.active) ? await addressesInUse(tx, organizationId) : new Map<string, string[]>();
    for (const w of wanted) {
      if (typeof w?.url !== 'string' || typeof w?.name !== 'string') continue;
      const events = (Array.isArray(w.events) ? w.events : []) as WebhookEvent[];
      const match = byKey.get(keyOf(w)) ?? byUrl.get(w.url);
      if (ctx.same) {
        if (match) {
          seen.add(match.id);
          // The environment still has this webhook, and so its signing secret
          const known = webhookSecret.get(keyOf(w));
          await tx.webhook.update({ where: { id: match.id }, data: { name: w.name, events, isActive: w.is_active !== false, includeAnswers: w.include_answers === true, ...(known && { secret: known }) } });
          if (known) secretsRestored++;
          updated++;
        } else {
          // Recreated without the secret it had: sending unsigned to a site that checks signatures only fails
          const known = webhookSecret.get(keyOf(w));
          const active = w.is_active !== false && (!w.has_secret || !!known);
          const row = await tx.webhook.create({ data: { organizationId, name: w.name, url: w.url, events, isActive: active, includeAnswers: w.include_answers === true, ...(known && { secret: known }) } });
          seen.add(row.id);
          created++;
          if (known) secretsRestored++;
          else if (w.has_secret) needSecret.push(w.name);
        }
      } else {
        // Another environment: the address is the source's site, so the copy does not call it until someone says
        // so. Between sibling environments someone can: this webhook switched on, this webhook given its secret.
        const choice = optIn.webhooks?.[webhookOptionId(w)];
        const known = choice?.secret ? webhookSecret.get(keyOf(w)) : undefined;
        if (choice?.secret && !known) toFinish.push(`Webhook "${w.name}": its signing secret was asked for but is not in this package${ctx.sensitive ? '' : ' without the password'}.`);
        const row = match ?? (await tx.webhook.create({ data: { organizationId, name: w.name, url: w.url, events, isActive: false, includeAnswers: w.include_answers === true } }));
        if (!match) created++;
        if (known) {
          await tx.webhook.update({ where: { id: row.id }, data: { secret: known } });
          secretsRestored++;
          opted.push(`webhook:${webhookOptionId(w)}:secret`);
        }
        const hasSecret = !!(known ?? row.secret);
        const callers = inUse.get(normalizeAddress(w.url)) ?? [];
        if (choice?.active && callers.length) {
          toFinish.push(`Webhook "${w.name}" was not switched on: ${w.url} is already called by ${callers.join(' and ')}. Two environments calling one address would tell that site about the wrong environment's changes. Give this webhook this environment's own address under Settings → Webhooks, or switch the other one off, then switch it on.`);
          if (!match) off++;
        } else if (choice?.active && (hasSecret || !w.has_secret)) {
          await tx.webhook.update({ where: { id: row.id }, data: { isActive: true } });
          opted.push(`webhook:${webhookOptionId(w)}:active`);
        } else {
          if (choice?.active) toFinish.push(`Webhook "${w.name}" was not switched on: it has no signing secret here, and the site it calls checks one. Choose its secret too, or set one under Settings → Webhooks.`);
          if (!match || !row.isActive) off += match ? 0 : 1;
        }
      }
    }
    let removed = 0;
    if (ctx.same) {
      // Back to the backup: webhooks added since are removed. Another environment keeps its own.
      const gone = existing.filter((w) => !seen.has(w.id)).map((w) => w.id);
      if (gone.length) removed = (await tx.webhook.deleteMany({ where: { id: { in: gone } } })).count;
    }
    for (const name of needSecret) {
      toFinish.push(`Webhook "${name}" was recreated switched off and without its signing secret (a backup of this level holds no secrets). Set a secret, give it to the receiving site, then switch the webhook on.`);
    }
    if (off) {
      toFinish.push(`${plural(off, 'webhook is', 'webhooks are')} switched off: ${off === 1 ? 'its address belongs' : 'their addresses belong'} to the environment the package came from. Check each address and signing secret under Settings → Webhooks, then switch it on.`);
    }

    // Provider keys asked for between sibling environments, one field at a time
    if (ctx.sibling && optIn.provider_keys) {
      const copied = await copyProviderKeys(tx, organizationId, optIn, secrets, toFinish);
      secretsRestored += copied.length;
      opted.push(...copied.map((c) => `provider_key:${c}`));
    }
    const providers = Array.isArray(pkg.integrations.payment_providers) ? pkg.integrations.payment_providers : [];
    const have = new Map((await tx.commerceCredential.findMany({ where: { organizationId }, select: { id: true, provider: true, mode: true, enabled: true } })).map((c) => [c.provider, c]));
    let providersSet = 0;
    for (const p of providers) {
      if (typeof p?.provider !== 'string') continue;
      const mine = have.get(p.provider);
      const stored = ctx.same ? providerSecret.get(p.provider) : undefined;
      if (stored) {
        // The keys as this installation sealed them: written back only if it can still open them
        if (canOpenSealed(stored.sealed)) {
          const data = { enabled: p.enabled === true, mode: p.mode === 'live' ? 'live' : 'test', sealed: stored.sealed, hints: (isObj(stored.hints) ? stored.hints : {}) as Prisma.InputJsonValue };
          await tx.commerceCredential.upsert({ where: { organizationId_provider: { organizationId, provider: p.provider } }, create: { organizationId, provider: p.provider, ...data }, update: data });
          secretsRestored++;
          providersSet++;
          continue;
        }
        toFinish.push(`The stored keys of payment provider ${p.provider} cannot be read by this installation (its key-encryption secret is not the one the backup was made with). Enter the keys again under Settings → Commerce.`);
        if (!mine) continue;
      }
      if (!mine && opted.some((o) => o.startsWith(`provider_key:${p.provider}:`))) continue;
      if (!mine) {
        toFinish.push(`Payment provider ${p.provider} is not set up here and needs this environment's own keys (Settings → Commerce). ${ctx.same ? 'A backup of this level holds no keys.' : 'Keys are not copied between environments.'}`);
      } else if (ctx.same) {
        if (mine.mode !== p.mode) {
          toFinish.push(`Payment provider ${p.provider} was in ${p.mode} mode in the package and is in ${mine.mode} mode here. It was left as it is: the keys stored here are for ${mine.mode} mode.`);
        } else if (mine.enabled !== (p.enabled === true)) {
          await tx.commerceCredential.update({ where: { id: mine.id }, data: { enabled: p.enabled === true } });
          providersSet++;
        }
      }
      // Another environment that has the provider set up keeps its own configuration, untouched
    }
    const gateParts = await restoreHookGates(tx, organizationId, pkg.integrations.hook_gates, ctx, secrets, toFinish);
    secretsRestored += gateParts.secrets;
    const parts = [
      ...gateParts.parts,
      created ? `${plural(created, 'webhook')} added${off ? ' (switched off)' : ''}` : '',
      updated ? `${plural(updated, 'webhook')} set back` : '',
      removed ? `${plural(removed, 'webhook')} removed` : '',
      providersSet ? `${plural(providersSet, 'payment provider')} switched ${'as in the package'}` : '',
    ].filter(Boolean);
    sections.push({
      name: 'integrations', outcome: 'restored',
      detail: `${parts.length ? `${parts.join(', ')}.` : 'Nothing to change.'}${ctx.same ? '' : ' This environment\'s own webhooks, HTTP gates and payment providers were not touched.'}`,
    });
  }
  // --- Personal data and secrets (spec 064 §5, §7.2 to 7.4) -------------------------
  const locked = 'Encrypted. Give the password this backup was made with to restore it; everything else was restored without it.';
  const elsewhere = ctx.sibling
    ? 'It belongs to the environment it came from and was not copied here. It can be chosen, one item at a time.'
    : 'It belongs to the environment it came from, which is in another tenant or installation, and cannot be copied here.';
  const personal = isObj(ctx.sensitive?.personal) ? (ctx.sensitive.personal as unknown as PersonalSection) : null;
  if (sealed.includes('personal')) {
    if (ctx.same) {
      if (!ctx.sensitive) sections.push({ name: 'personal', outcome: 'skipped', detail: locked });
      else if (personal) sections.push({ name: 'personal', outcome: 'restored', detail: await restorePersonal(tx, organizationId, personal) });
    } else if (ctx.sibling && (optIn.orders || optIn.form_submissions)) {
      if (!personal) sections.push({ name: 'personal', outcome: 'skipped', detail: locked });
      else {
        const done: string[] = [];
        const from = pkg.source?.slug ?? 'another environment';
        if (optIn.orders === 'marked_copy') {
          done.push(await copyOrdersMarked(tx, organizationId, personal, from));
          opted.push('orders:marked_copy');
        }
        if (optIn.form_submissions) {
          const result = await copySubmissions(tx, organizationId, personal, from);
          done.push(result.detail);
          opted.push('form_submissions');
          if (result.copied) toFinish.push(`Personal data was copied into this environment: ${plural(result.copied, 'form submission')} from ${from}. Whoever can see this environment's inbox can now see them; the retention set here applies to them.`);
        }
        sections.push({ name: 'personal', outcome: 'restored', detail: done.join(' ') });
      }
    } else {
      sections.push({ name: 'personal', outcome: 'skipped', detail: `Orders and form submissions: ${elsewhere}` });
    }
  }
  if (sealed.includes('secrets')) {
    if (ctx.same) {
      if (!ctx.sensitive) sections.push({ name: 'secrets', outcome: 'skipped', detail: locked });
      else if (secrets) sections.push({ name: 'secrets', outcome: 'restored', detail: `${plural(secretsRestored, 'signing secret or set of provider keys', 'signing secrets and sets of provider keys')} put back.` });
    } else if (ctx.sibling && secretsRestored > 0) {
      sections.push({ name: 'secrets', outcome: 'restored', detail: `Only what was chosen: ${plural(secretsRestored, 'secret or key')}. Everything else stayed behind.` });
    } else {
      sections.push({ name: 'secrets', outcome: 'skipped', detail: `Signing secrets and provider keys: ${elsewhere}` });
    }
  }
  if (opted.length) report.opted = opted;
}
