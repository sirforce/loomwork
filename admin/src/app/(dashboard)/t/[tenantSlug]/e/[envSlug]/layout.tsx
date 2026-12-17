import { auth } from '@/lib/auth';
import { headers } from 'next/headers';
import { redirect } from 'next/navigation';
import { resolveDeepLink, updateSessionContext } from '@/lib/deep-link';
import { AccessDeniedPage, NotFoundPage } from '@/components/errors';

interface DeepLinkLayoutProps {
  children: React.ReactNode;
  params: Promise<{
    tenantSlug: string;
    envSlug: string;
  }>;
}

export default async function DeepLinkLayout({
  children,
  params,
}: DeepLinkLayoutProps) {
  const { tenantSlug, envSlug } = await params;

  // Get session
  const session = await auth.api.getSession({
    headers: await headers(),
  });

  if (!session) {
    // Redirect to login with return URL
    const returnUrl = encodeURIComponent(`/t/${tenantSlug}/e/${envSlug}`);
    redirect(`/login?returnUrl=${returnUrl}`);
  }

  // Resolve deep link and check authorization
  const result = await resolveDeepLink(
    tenantSlug,
    envSlug,
    session.user.id,
    session.user.isSuperAdmin
  );

  if (!result.success) {
    switch (result.error.type) {
      case 'TENANT_NOT_FOUND':
        return (
          <NotFoundPage
            message="Tenant not found"
            description={`The tenant "${tenantSlug}" doesn't exist or has been removed.`}
          />
        );
      case 'ENVIRONMENT_NOT_FOUND':
        return (
          <NotFoundPage
            message="Environment not found"
            description={`The environment "${envSlug}" doesn't exist in this tenant.`}
          />
        );
      case 'ACCESS_DENIED':
        return (
          <AccessDeniedPage
            message={result.error.message}
            action="Request access from the tenant owner"
            showRequestAccess
          />
        );
    }
  }

  // Update session context to match the deep link
  await updateSessionContext(
    session.session.id,
    result.context.tenant.id,
    result.context.environment.id
  );

  return <>{children}</>;
}
