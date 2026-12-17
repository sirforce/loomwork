import { headers } from 'next/headers';
import { auth } from '@/lib/auth';
import { prisma } from '@/lib/db';
import type { AuditContext } from './audit-service';
import type { ActorType } from '@prisma/client';

function generateRequestId(): string {
  return `req_${Date.now().toString(36)}_${Math.random().toString(36).substring(2, 9)}`;
}

/**
 * Get audit context from the current Next.js request
 */
export async function getAuditContext(): Promise<AuditContext> {
  const headersList = await headers();

  // Get session if available
  let session = null;
  try {
    session = await auth.api.getSession({
      headers: headersList,
    });
  } catch {
    // No session available
  }

  // Get active tenant/environment from session record
  let tenantId: string | undefined;
  let environmentId: string | undefined;

  if (session?.user?.id) {
    const sessionRecord = await prisma.session.findFirst({
      where: { userId: session.user.id },
      orderBy: { createdAt: 'desc' },
      select: {
        activeTenantId: true,
        activeEnvironmentId: true,
      },
    });

    tenantId = sessionRecord?.activeTenantId || undefined;
    environmentId = sessionRecord?.activeEnvironmentId || undefined;
  }

  // Extract IP address
  const forwarded = headersList.get('x-forwarded-for');
  const realIp = headersList.get('x-real-ip');
  const ipAddress = forwarded?.split(',')[0]?.trim() || realIp || 'unknown';

  return {
    actorType: (session ? 'USER' : 'ANONYMOUS') as ActorType,
    actorId: session?.user?.id,
    actorEmail: session?.user?.email,
    tenantId,
    environmentId,
    ipAddress,
    userAgent: headersList.get('user-agent') || undefined,
    requestId: headersList.get('x-request-id') || generateRequestId(),
  };
}

/**
 * Create a system audit context for background jobs
 */
export function getSystemAuditContext(
  tenantId?: string,
  environmentId?: string
): AuditContext {
  return {
    actorType: 'SYSTEM' as ActorType,
    actorId: 'system',
    tenantId,
    environmentId,
    requestId: generateRequestId(),
  };
}

/**
 * Create an API key audit context
 */
export function getApiKeyAuditContext(
  apiKeyId: string,
  tenantId: string,
  environmentId: string,
  ipAddress?: string,
  userAgent?: string
): AuditContext {
  return {
    actorType: 'API_KEY' as ActorType,
    actorId: apiKeyId,
    tenantId,
    environmentId,
    ipAddress,
    userAgent,
    requestId: generateRequestId(),
  };
}
