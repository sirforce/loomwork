import { Prisma } from '@prisma/client';
import { prisma } from './client.js';
import { ApiError } from '../errors/api-error.js';

/**
 * Slugs of pages and posts are unique per organization, deleted rows included
 * (deletes are soft). So a new or renamed item can take the slug of a deleted
 * one, the deleted rows give it up first: they keep their content, history and
 * id, under a slug no live item can have ("<slug>~deleted~<id>").
 */
export function releasedSlug(slug: string, id: string): string {
  return `${slug.slice(0, 200)}~deleted~${id}`;
}

export async function releaseDeletedSlug(model: 'post' | 'page', organizationId: string, slug: string): Promise<void> {
  const where = { organizationId, slug, deletedAt: { not: null } };
  const select = { id: true } as const;
  const deleted =
    model === 'post' ? await prisma.post.findMany({ where, select }) : await prisma.page.findMany({ where, select });
  for (const { id } of deleted) {
    const data = { slug: releasedSlug(slug, id) };
    if (model === 'post') await prisma.post.update({ where: { id }, data });
    else await prisma.page.update({ where: { id }, data });
  }
}

/** A unique-constraint error from Prisma (two requests raced for the same slug). */
export function isUniqueViolation(error: unknown): boolean {
  return error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002';
}

/** Run a write; a slug clash becomes 409 Conflict instead of a 500. */
export async function conflictOnDuplicateSlug<T>(resource: string, slug: string, write: () => Promise<T>): Promise<T> {
  try {
    return await write();
  } catch (error) {
    if (isUniqueViolation(error)) throw ApiError.alreadyExists(resource, 'slug', slug);
    throw error;
  }
}
