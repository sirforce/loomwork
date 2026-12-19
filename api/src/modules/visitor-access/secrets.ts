/**
 * The secret a site signs visitor claims with (spec 073). One per environment, made here, shown once, stored
 * sealed (the API's secret box). Rotating keeps the old one accepted for a while, as a secondary key is.
 */
import { randomBytes } from 'node:crypto';
import { Prisma, type Organization } from '@prisma/client';
import { prisma } from '../../shared/database/client.js';
import { ApiError } from '../../shared/errors/api-error.js';
import { open, seal } from '../commerce/secret-box.js';

export const DEFAULT_GRACE_HOURS = 24;
export const MAX_GRACE_HOURS = 168;

interface StoredSecret {
  sealed: string;
  hint: string;
  created_at: string;
  /** Only on `previous` */
  expires_at?: string;
}
interface Stored {
  current?: StoredSecret;
  previous?: StoredSecret;
}

export interface VisitorAccessStatus {
  configured: boolean;
  /** What a token's `aud` must be */
  audience: string;
  secret: { hint: string; created_at: string } | null;
  previous: { hint: string; expires_at: string } | null;
}

const newSecret = () => `lwv_${randomBytes(32).toString('base64url')}`;
const hintOf = (secret: string) => secret.slice(-4);

function stored(value: unknown): Stored {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return {};
  const v = value as Record<string, unknown>;
  const one = (x: unknown): StoredSecret | undefined => {
    if (!x || typeof x !== 'object') return undefined;
    const s = x as Record<string, unknown>;
    if (typeof s.sealed !== 'string' || typeof s.created_at !== 'string') return undefined;
    return { sealed: s.sealed, hint: typeof s.hint === 'string' ? s.hint : '', created_at: s.created_at, ...(typeof s.expires_at === 'string' && { expires_at: s.expires_at }) };
  };
  const current = one(v.current);
  const previous = one(v.previous);
  return { ...(current && { current }), ...(previous && { previous }) };
}

const live = (previous: StoredSecret | undefined, now: number): previous is StoredSecret =>
  !!previous?.expires_at && new Date(previous.expires_at).getTime() > now;

/** What a token's `aud` must be: the environment's id as the Admin UI shows it, or the API's own id for it */
export function audienceOf(organization: Pick<Organization, 'id' | 'externalId'>): string {
  return organization.externalId ?? organization.id;
}

/**
 * The secrets that verify a token now. A sealed value that cannot be opened (the installation's key changed)
 * verifies nothing; it is not an error for the request.
 */
export function acceptedSecrets(organization: Pick<Organization, 'visitorAccess'>, now = Date.now()): string[] {
  const s = stored(organization.visitorAccess);
  const out: string[] = [];
  for (const candidate of [s.current, live(s.previous, now) ? s.previous : undefined]) {
    if (!candidate) continue;
    try {
      out.push(open(candidate.sealed));
    } catch {
      // Sealed with another key
    }
  }
  return out;
}

export function statusOf(organization: Pick<Organization, 'id' | 'externalId' | 'visitorAccess'>, now = Date.now()): VisitorAccessStatus {
  const s = stored(organization.visitorAccess);
  return {
    configured: !!s.current,
    audience: audienceOf(organization),
    secret: s.current ? { hint: s.current.hint, created_at: s.current.created_at } : null,
    previous: live(s.previous, now) ? { hint: s.previous.hint, expires_at: s.previous.expires_at! } : null,
  };
}

async function load(organizationId: string) {
  const organization = await prisma.organization.findUnique({ where: { id: organizationId }, select: { id: true, externalId: true, visitorAccess: true } });
  if (!organization) throw ApiError.notFound('Environment');
  return organization;
}

/**
 * Writes only if nobody else wrote in between (two Admins pressing Rotate at once must not each be shown a
 * secret of which only one works).
 */
async function swap(organization: { id: string; visitorAccess: Prisma.JsonValue | null }, next: Stored | null): Promise<void> {
  const before = organization.visitorAccess;
  const result = await prisma.organization.updateMany({
    where: { id: organization.id, ...(before === null ? { visitorAccess: { equals: Prisma.DbNull } } : { visitorAccess: { equals: before as Prisma.InputJsonValue } }) },
    data: { visitorAccess: next === null ? Prisma.DbNull : (next as unknown as Prisma.InputJsonValue) },
  });
  if (result.count !== 1) throw new ApiError({ status: 409, code: 'CONFLICT', message: 'The signing secret was changed by someone else just now. Look at it again before changing it.' });
}

export const visitorSecrets = {
  async status(organizationId: string): Promise<VisitorAccessStatus> {
    return statusOf(await load(organizationId));
  },

  /** The first secret. The reply is the only time it is given out. */
  async create(organizationId: string): Promise<VisitorAccessStatus & { signing_secret: string }> {
    const organization = await load(organizationId);
    if (stored(organization.visitorAccess).current) {
      throw new ApiError({ status: 409, code: 'CONFLICT', message: 'This environment has a signing secret. Rotate it to get a new one.' });
    }
    const secret = newSecret();
    const next: Stored = { current: { sealed: seal(secret), hint: hintOf(secret), created_at: new Date().toISOString() } };
    await swap(organization, next);
    return { ...statusOf({ ...organization, visitorAccess: next as unknown as Prisma.JsonValue }), signing_secret: secret };
  },

  /** A new secret; the one it replaces is accepted for `graceHours` more (0: not at all). */
  async rotate(organizationId: string, graceHours = DEFAULT_GRACE_HOURS): Promise<VisitorAccessStatus & { signing_secret: string }> {
    const organization = await load(organizationId);
    const before = stored(organization.visitorAccess);
    if (!before.current) throw new ApiError({ status: 409, code: 'CONFLICT', message: 'This environment has no signing secret yet. Make one first.' });
    const secret = newSecret();
    const now = Date.now();
    const next: Stored = {
      current: { sealed: seal(secret), hint: hintOf(secret), created_at: new Date(now).toISOString() },
      ...(graceHours > 0 && { previous: { sealed: before.current.sealed, hint: before.current.hint, created_at: before.current.created_at, expires_at: new Date(now + graceHours * 3_600_000).toISOString() } }),
    };
    await swap(organization, next);
    return { ...statusOf({ ...organization, visitorAccess: next as unknown as Prisma.JsonValue }, now), signing_secret: secret };
  },

  /** Stop accepting the replaced secret now */
  async revokePrevious(organizationId: string): Promise<VisitorAccessStatus> {
    const organization = await load(organizationId);
    const before = stored(organization.visitorAccess);
    if (!before.previous) return statusOf(organization);
    const next: Stored = { ...(before.current && { current: before.current }) };
    await swap(organization, next);
    return statusOf({ ...organization, visitorAccess: next as unknown as Prisma.JsonValue });
  },

  /** Remove both. No visitor can then read restricted content. */
  async remove(organizationId: string): Promise<VisitorAccessStatus> {
    const organization = await load(organizationId);
    if (organization.visitorAccess !== null) await swap(organization, null);
    return statusOf({ ...organization, visitorAccess: null });
  },
};
