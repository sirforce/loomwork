/**
 * Redirects (spec 039): CRUD, lookup for sites, and automatic 301s when
 * published content moves. Redirects never chain: whenever content moves,
 * redirects that pointed at its old path are re-pointed at the new one.
 */
import { Prisma, type Redirect } from '@prisma/client';
import { prisma } from '../../shared/database/client.js';
import { ApiError } from '../../shared/errors/api-error.js';
import { matchRedirect, normalizePath } from './seo.output.js';

type Db = Pick<Prisma.TransactionClient, 'redirect'>;

export interface RedirectResponse {
  id: string;
  from: string;
  to: string;
  status: number;
  is_active: boolean;
  hits: number;
  created: string;
  updated: string;
}

export function toRedirectResponse(r: Redirect): RedirectResponse {
  return {
    id: r.id,
    from: r.from,
    to: r.to,
    status: r.status,
    is_active: r.isActive,
    hits: r.hits,
    created: r.createdAt.toISOString(),
    updated: r.updatedAt.toISOString(),
  };
}

export interface RedirectInput {
  from: string;
  to: string;
  status: number;
  is_active: boolean;
}

const normalizeFrom = (from: string) => (from.includes('*') ? from : normalizePath(from));

/**
 * Record that content moved from one path to another: add (or re-point) the
 * 301, re-point redirects that targeted the old path, and drop any redirect
 * away from the new path, which now has content again.
 */
export async function recordMove(organizationId: string, fromPath: string, toPath: string, db: Db = prisma): Promise<void> {
  const from = normalizePath(fromPath);
  const to = normalizePath(toPath);
  if (from === to) return;

  await db.redirect.updateMany({ where: { organizationId, to: from }, data: { to } });
  await db.redirect.deleteMany({ where: { organizationId, from: to } });
  await db.redirect.upsert({
    where: { organizationId_from: { organizationId, from } },
    create: { organizationId, from, to, status: 301 },
    update: { to, status: 301, isActive: true },
  });
}

export async function listRedirects(
  organizationId: string,
  options: { q?: string | undefined; page?: number; pageSize?: number } = {}
): Promise<{ meta: { count: number; previous_page: number | null; next_page: number | null }; data: RedirectResponse[] }> {
  const page = options.page ?? 1;
  const pageSize = options.pageSize ?? 50;
  const where: Prisma.RedirectWhereInput = {
    organizationId,
    ...(options.q && {
      OR: [{ from: { contains: options.q, mode: 'insensitive' } }, { to: { contains: options.q, mode: 'insensitive' } }],
    }),
  };
  const [count, rows] = await Promise.all([
    prisma.redirect.count({ where }),
    prisma.redirect.findMany({ where, orderBy: { from: 'asc' }, skip: (page - 1) * pageSize, take: pageSize }),
  ]);
  return {
    meta: { count, previous_page: page > 1 ? page - 1 : null, next_page: page * pageSize < count ? page + 1 : null },
    data: rows.map(toRedirectResponse),
  };
}

function uniqueViolation(e: unknown): boolean {
  return e instanceof Prisma.PrismaClientKnownRequestError && e.code === 'P2002';
}

export async function createRedirect(organizationId: string, input: RedirectInput): Promise<RedirectResponse> {
  try {
    const row = await prisma.redirect.create({
      data: { organizationId, from: normalizeFrom(input.from), to: input.to, status: input.status, isActive: input.is_active },
    });
    return toRedirectResponse(row);
  } catch (e) {
    if (uniqueViolation(e)) throw ApiError.conflict(`A redirect from ${input.from} already exists`);
    throw e;
  }
}

async function findOwn(organizationId: string, id: string) {
  const row = await prisma.redirect.findFirst({ where: { id, organizationId } });
  if (!row) throw ApiError.notFound('Redirect', id);
  return row;
}

export async function updateRedirect(organizationId: string, id: string, input: { [K in keyof RedirectInput]?: RedirectInput[K] | undefined }): Promise<RedirectResponse> {
  const existing = await findOwn(organizationId, id);
  const next = {
    from: input.from !== undefined ? normalizeFrom(input.from) : existing.from,
    to: input.to ?? existing.to,
    status: input.status ?? existing.status,
  };
  if (next.status !== 410 && (!next.to || next.to === next.from)) {
    throw ApiError.validationError({ to: ['Must be set and differ from "from"'] });
  }
  try {
    const row = await prisma.redirect.update({
      where: { id: existing.id },
      data: { ...next, ...(input.is_active !== undefined && { isActive: input.is_active }) },
    });
    return toRedirectResponse(row);
  } catch (e) {
    if (uniqueViolation(e)) throw ApiError.conflict(`A redirect from ${next.from} already exists`);
    throw e;
  }
}

export async function deleteRedirect(organizationId: string, id: string): Promise<void> {
  const existing = await findOwn(organizationId, id);
  await prisma.redirect.delete({ where: { id: existing.id } });
}

/** Active redirects, for sites to apply in middleware or at the edge. */
export async function activeRedirects(organizationId: string): Promise<Array<{ from: string; to: string; status: number }>> {
  const rows = await prisma.redirect.findMany({ where: { organizationId, isActive: true }, orderBy: { from: 'asc' } });
  return rows.map((r) => ({ from: r.from, to: r.to, status: r.status }));
}

/** The redirect for one path (counting a hit), or null. */
export async function lookupRedirect(organizationId: string, path: string): Promise<{ from: string; to: string; status: number } | null> {
  const rows = await prisma.redirect.findMany({ where: { organizationId, isActive: true } });
  const match = matchRedirect(rows, path);
  if (!match) return null;
  await prisma.redirect.update({ where: { id: match.id }, data: { hits: { increment: 1 } } });
  const row = rows.find((r) => r.id === match.id)!;
  return { from: row.from, to: match.to, status: match.status };
}
