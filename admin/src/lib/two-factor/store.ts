/** The database behind the two-factor additions (security.ts), on Prisma */
import { prisma } from '@/lib/db';
import type { SecurityStore } from './security';

const USED_CODE_LIFETIME_MS = 5 * 60_000;

export const prismaSecurityStore: SecurityStore = {
  async findTwoFactor(userId) {
    return prisma.twoFactor.findFirst({ where: { userId }, select: { lockedUntil: true, failedVerificationCount: true, verified: true } });
  },
  async claimCode(userId, codeHash) {
    await prisma.twoFactorUsedCode.deleteMany({ where: { createdAt: { lt: new Date(Date.now() - USED_CODE_LIFETIME_MS) } } });
    try {
      await prisma.twoFactorUsedCode.create({ data: { userId, codeHash } });
      return true;
    } catch (error) {
      // The unique index on (user, code): it was used already
      if ((error as { code?: string }).code === 'P2002') return false;
      throw error;
    }
  },
  async recordFailure(userId, max, lockMs) {
    const factor = await prisma.twoFactor.findFirst({ where: { userId }, select: { id: true } });
    if (!factor) return;
    const updated = await prisma.twoFactor.update({ where: { id: factor.id }, data: { failedVerificationCount: { increment: 1 } }, select: { failedVerificationCount: true } });
    if ((updated.failedVerificationCount ?? 0) >= max) await prisma.twoFactor.update({ where: { id: factor.id }, data: { lockedUntil: new Date(Date.now() + lockMs) } });
  },
  async resetFailures(userId) {
    await prisma.twoFactor.updateMany({ where: { userId }, data: { failedVerificationCount: 0, lockedUntil: null } });
  },
  async sessionState(token) {
    const session = await prisma.session.findUnique({ where: { token }, select: { twoFactorVerifiedAt: true, user: { select: { twoFactorEnabled: true } } } });
    return session ? { enabled: session.user.twoFactorEnabled === true, verified: session.twoFactorVerifiedAt !== null } : null;
  },
  async markSessionVerified(token) {
    await prisma.session.updateMany({ where: { token }, data: { twoFactorVerifiedAt: new Date() } });
  },
};
