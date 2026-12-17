import { prisma } from '@/lib/db';
import { randomBytes } from 'crypto';

export interface ShortLink {
  id: string;
  code: string;
  targetUrl: string;
  usageCount: number;
  lastUsedAt: Date | null;
  expiresAt: Date | null;
  createdAt: Date;
}

/**
 * Generate a random short code
 */
function generateShortCode(length: number = 8): string {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghjkmnpqrstuvwxyz23456789';
  const bytes = randomBytes(length);
  let code = '';
  for (let i = 0; i < length; i++) {
    code += chars[bytes[i] % chars.length];
  }
  return code;
}

/**
 * Create a new short link
 */
export async function createShortLink(
  targetUrl: string,
  createdById?: string,
  expiresInDays?: number
): Promise<ShortLink> {
  const code = generateShortCode(8);

  const shortLink = await prisma.shortLink.create({
    data: {
      code,
      targetUrl,
      createdById,
      expiresAt: expiresInDays
        ? new Date(Date.now() + expiresInDays * 24 * 60 * 60 * 1000)
        : null,
    },
  });

  return shortLink;
}

/**
 * Resolve a short code to its target URL
 */
export async function resolveShortLink(code: string): Promise<string | null> {
  const shortLink = await prisma.shortLink.findUnique({
    where: { code },
  });

  if (!shortLink) return null;

  // Check expiration
  if (shortLink.expiresAt && shortLink.expiresAt < new Date()) {
    return null;
  }

  // Track usage (fire and forget)
  prisma.shortLink
    .update({
      where: { code },
      data: {
        usageCount: { increment: 1 },
        lastUsedAt: new Date(),
      },
    })
    .catch((err) => console.error('Failed to track short link usage:', err));

  return shortLink.targetUrl;
}

/**
 * Get short link by code
 */
export async function getShortLink(code: string): Promise<ShortLink | null> {
  return prisma.shortLink.findUnique({
    where: { code },
  });
}

/**
 * Delete a short link
 */
export async function deleteShortLink(code: string): Promise<void> {
  await prisma.shortLink.delete({
    where: { code },
  });
}

/**
 * List short links created by a user
 */
export async function listUserShortLinks(userId: string): Promise<ShortLink[]> {
  return prisma.shortLink.findMany({
    where: { createdById: userId },
    orderBy: { createdAt: 'desc' },
  });
}

/**
 * Clean up expired short links
 */
export async function cleanupExpiredShortLinks(): Promise<number> {
  const result = await prisma.shortLink.deleteMany({
    where: {
      expiresAt: {
        lt: new Date(),
      },
    },
  });
  return result.count;
}
