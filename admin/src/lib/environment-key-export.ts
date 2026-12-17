import { prisma } from './db';
import { getProxyKey } from './environment-keys';

/** The active read and write keys of an environment (for local tooling and demos). */
export async function environmentKeys(tenantSlug: string, environmentSlug: string) {
  const env = await prisma.environment.findFirst({
    where: { slug: environmentSlug, tenant: { slug: tenantSlug } },
    select: { id: true },
  });
  if (!env) throw new Error(`Environment ${tenantSlug}/${environmentSlug} not found`);
  return {
    environmentId: env.id,
    read: await getProxyKey(env.id, 'READ'),
    write: await getProxyKey(env.id, 'WRITE'),
  };
}
