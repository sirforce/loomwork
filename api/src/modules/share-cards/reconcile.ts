/**
 * Bring an environment's share cards in line with its content (spec 070): draw the missing and changed ones,
 * remove the ones that should no longer exist. Safe to repeat and to run twice at once: rows are upserted on
 * their unique key and files are named by the hash of what they show.
 */
import { prisma } from '../../shared/database/client.js';
import { getStorageDriver, type StorageDriver } from '../../shared/storage/index.js';
import { outboundRequest } from '../../shared/net/outbound.js';
import { recordAuditEvent } from '../../shared/audit/writer.js';
import { collectEntries } from '../seo/seo.service.js';
import { loadSeoContext } from '../seo/site.service.js';
import { drawCard, LOGO_MAX_BYTES } from './draw.js';
import { cardStorageKey, planCard, type CardKind, type CardPlan } from './plan.js';
import { cardKey } from './lookup.js';

export const KINDS: CardKind[] = ['page', 'post', 'collection_item'];
/** Cards drawn in one run; a run that reaches it reports `more`, and the caller asks for another. */
export const MAX_DRAWN_PER_RUN = 500;

export interface ReconcileOptions {
  /** One item only. */
  item?: { kind: CardKind; id: string };
  /** Redraw even when the stored hash matches (a logo replaced at the same URL). */
  force?: boolean;
  storage?: StorageDriver | null;
  /** Tests: replace the drawing. */
  draw?: typeof drawCard;
  /** Tests: replace the logo fetch. */
  fetchLogo?: (organizationId: string, url: string) => Promise<Buffer | null>;
  maxDrawn?: number;
}

export interface ReconcileResult {
  drawn: number;
  skipped: number;
  unchanged: number;
  removed: number;
  /** The run stopped at its limit: there is more to draw. */
  more: boolean;
}

/** The item named in a job belongs to another organization. Never retried. */
export class OrganizationMismatchError extends Error {
  readonly code = 'ORGANIZATION_MISMATCH';
  constructor() {
    super('The item does not belong to the organization in the job');
  }
}

interface Wanted {
  kind: CardKind;
  resourceId: string;
  locale: string;
  plan: CardPlan;
}

/** Why a published item has no card in a locale. */
export type NoCardReason = 'noindex' | 'no_url' | 'has_image';

export interface CardEvaluation {
  kind: CardKind;
  resourceId: string;
  locale: string;
  /** The card to have, or null with the reason there is none. */
  plan: CardPlan | null;
  reason?: NoCardReason;
}

/**
 * What should exist: one evaluation per published item and locale. A card is wanted for an indexable item with
 * a URL and no image of its own. Resolved without the site's default image and without cards, so the resolved
 * image is the item's own or nothing.
 */
export async function evaluateCards(organizationId: string, scope?: { kind: CardKind; id: string }): Promise<CardEvaluation[]> {
  const base = await loadSeoContext(organizationId);
  // One item's cards load that item alone, not the environment
  const { entries } = await collectEntries(organizationId, true, { ...base, site: { ...base.site, default_og_image: null }, media: () => null }, scope);
  const out: CardEvaluation[] = [];
  for (const entry of entries) {
    if (!entry.published) continue;
    if (scope && (entry.kind !== scope.kind || entry.resourceId !== scope.id)) continue;
    const ref = { kind: entry.kind, resourceId: entry.resourceId, locale: entry.locale };
    const reason: NoCardReason | null = entry.resolved.robots.startsWith('noindex')
      ? 'noindex'
      : !entry.resolved.url
        ? 'no_url'
        : entry.resolved.open_graph.image
          ? 'has_image'
          : null;
    if (reason) {
      out.push({ ...ref, plan: null, reason });
      continue;
    }
    // The share title as visitors get it (its variables filled, spec 072), else the item's own title: not the
    // page title, whose template usually ends in the site name, which the card shows already
    const ownShareTitle = typeof entry.subject.seo?.og_title === 'string' && entry.subject.seo.og_title.trim() !== '';
    const title = (ownShareTitle && entry.resolved.open_graph.title) || entry.subject.item.title;
    out.push({ ...ref, plan: planCard(base.site, ref, { title, description: entry.resolved.open_graph.description }) });
  }
  return out;
}

export async function itemOwner(kind: CardKind, id: string): Promise<string | null> {
  const select = { organizationId: true } as const;
  const row =
    kind === 'page'
      ? await prisma.page.findUnique({ where: { id }, select })
      : kind === 'post'
        ? await prisma.post.findUnique({ where: { id }, select })
        : await prisma.collectionItem.findUnique({ where: { id }, select });
  return row?.organizationId ?? null;
}

/**
 * The site's logo as bytes: from this environment's storage when it is one of its media files, otherwise fetched
 * through the outbound guard. Null for anything that goes wrong: a card is drawn without its logo.
 */
export async function fetchLogo(organizationId: string, url: string, storage: StorageDriver | null = getStorageDriver()): Promise<Buffer | null> {
  try {
    const media = await prisma.media.findFirst({ where: { organizationId, url, deletedAt: null }, select: { storageKey: true, size: true } });
    if (media) {
      if (!storage || media.size > LOGO_MAX_BYTES) return null;
      return await storage.get(media.storageKey);
    }
    const response = await outboundRequest(url, { timeoutMs: 5000, maxResponseBytes: LOGO_MAX_BYTES, maxRedirects: 0 });
    return response.status === 200 ? response.body : null;
  } catch {
    return null;
  }
}

let warnedNoStorage = false;
const readied = new WeakSet<StorageDriver>();

/** Create the container or bucket if it is not there yet: on a fresh install a card can be the first file stored. */
async function ensureReady(storage: StorageDriver): Promise<void> {
  if (readied.has(storage)) return;
  await storage.ensureReady();
  readied.add(storage);
}

/**
 * Delete a card's file unless a row points at it. Asked of the database at the moment of deleting, not of this
 * run's memory: another run (a second worker) may have pointed a row at the file since this one started.
 */
async function removeFile(storage: StorageDriver | null, organizationId: string, key: string | null): Promise<void> {
  if (!storage || !key) return;
  try {
    if ((await prisma.shareCard.count({ where: { organizationId, storageKey: key } })) > 0) return;
    await storage.delete(key);
  } catch (error) {
    console.error(`Share cards: could not delete ${key}: ${error instanceof Error ? error.message : String(error)}`);
  }
}

export async function reconcileShareCards(organizationId: string, options: ReconcileOptions = {}): Promise<ReconcileResult> {
  const storage = options.storage === undefined ? getStorageDriver() : options.storage;
  const draw = options.draw ?? drawCard;
  const loadLogo = options.fetchLogo ?? ((org: string, url: string) => fetchLogo(org, url, storage));
  const limit = options.maxDrawn ?? MAX_DRAWN_PER_RUN;
  const result: ReconcileResult = { drawn: 0, skipped: 0, unchanged: 0, removed: 0, more: false };
  const scope = options.item;

  // The job's item must be this organization's; one that no longer exists just loses its cards below
  if (scope) {
    const owner = await itemOwner(scope.kind, scope.id);
    if (owner !== null && owner !== organizationId) throw new OrganizationMismatchError();
  }

  const wanted = new Map<string, Wanted>();
  for (const e of await evaluateCards(organizationId, scope)) {
    if (e.plan) wanted.set(cardKey(e.kind, e.resourceId, e.locale), { kind: e.kind, resourceId: e.resourceId, locale: e.locale, plan: e.plan });
  }

  const existing = await prisma.shareCard.findMany({
    where: { organizationId, ...(scope && { kind: scope.kind, resourceId: scope.id }) },
  });
  const byKey = new Map(existing.map((row) => [cardKey(row.kind as CardKind, row.resourceId, row.locale), row]));

  let logo: Buffer | null | undefined;
  const logoFor = async (url: string | null): Promise<Buffer | null> => {
    if (!url) return null;
    if (logo === undefined) logo = await loadLogo(organizationId, url);
    return logo;
  };

  for (const [key, want] of wanted) {
    const row = byKey.get(key);
    const where = { organizationId_kind_resourceId_locale: { organizationId, kind: want.kind, resourceId: want.resourceId, locale: want.locale } };
    const ids = { organizationId, kind: want.kind, resourceId: want.resourceId, locale: want.locale };

    if (!want.plan.draw) {
      if (row?.status === 'skipped' && row.inputHash === want.plan.hash) {
        result.unchanged++;
        continue;
      }
      const data = { status: 'skipped', reason: want.plan.reason, inputHash: want.plan.hash, url: null, storageKey: null };
      await prisma.shareCard.upsert({ where, create: { ...ids, ...data }, update: data });
      await removeFile(storage, organizationId, row?.storageKey ?? null);
      result.skipped++;
      continue;
    }

    if (row?.inputHash === want.plan.hash && !options.force && (row.status === 'ready' || row.reason === 'draw_failed')) {
      // Drawn from these inputs already, or tried and failed with them: nothing new to do until they change
      result.unchanged++;
      continue;
    }
    // No media storage (an installation that never set one up): there is nowhere to put a card, and failing the
    // job on every save would only fill the dead letter queue. Nothing is drawn; removals below still happen.
    if (!storage) {
      if (!warnedNoStorage) console.warn('Share cards: media storage is not configured, so no cards are drawn');
      warnedNoStorage = true;
      continue;
    }
    // A forced run has no limit: its follow-up could not tell the cards it had redrawn from the ones it had not
    if (!options.force && result.drawn >= limit) {
      result.more = true;
      continue;
    }
    // A forced redraw gets a new file name, so no cache serves the picture it replaces
    const storageKey = cardStorageKey(organizationId, want.plan.hash, options.force ? Date.now().toString(36) : undefined);
    let card: Awaited<ReturnType<typeof drawCard>>;
    try {
      card = await draw(want.plan.inputs, await logoFor(want.plan.inputs.logo));
    } catch (error) {
      // One card that cannot be drawn must not stop the others. It keeps a row that says so, and is tried
      // again when its inputs change or on a forced redraw.
      console.error(`Share cards: could not draw ${want.kind} ${want.resourceId} (${want.locale}): ${error instanceof Error ? error.message : String(error)}`);
      const failed = { status: 'skipped', reason: 'draw_failed', inputHash: want.plan.hash, url: null, storageKey: null };
      await prisma.shareCard.upsert({ where, create: { ...ids, ...failed }, update: failed });
      await removeFile(storage, organizationId, row?.storageKey ?? null);
      result.skipped++;
      continue;
    }
    await ensureReady(storage);
    await storage.put(storageKey, card.png, 'image/png');
    const data = { status: 'ready', reason: null, inputHash: want.plan.hash, url: storage.publicUrl(storageKey), storageKey };
    await prisma.shareCard.upsert({ where, create: { ...ids, ...data }, update: data });
    // The old file goes only after the new one is stored and the row points at it
    if (row?.storageKey && row.storageKey !== storageKey) await removeFile(storage, organizationId, row.storageKey);
    result.drawn++;
  }

  // Cards nothing wants any more: unpublished, deleted, noindex, or the item got an image of its own
  for (const [key, row] of byKey) {
    if (wanted.has(key)) continue;
    await prisma.shareCard.deleteMany({ where: { id: row.id, organizationId } });
    await removeFile(storage, organizationId, row.storageKey);
    result.removed++;
  }

  if (result.drawn || result.removed || result.skipped) {
    recordAuditEvent({
      organizationId,
      actorType: 'system',
      actorLabel: 'share-cards',
      action: 'seo.share_cards.reconciled',
      resourceType: 'share_cards',
      ...(scope && { resourceId: scope.id }),
      metadata: { drawn: result.drawn, skipped: result.skipped, removed: result.removed, unchanged: result.unchanged, forced: !!options.force, more: result.more },
    });
  }
  return result;
}
