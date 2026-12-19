import { redirect } from 'next/navigation';
import { getSessionContext } from '@/lib/auth-server';
import { prisma } from '@/lib/db';
import { hasMinimumRole } from '@/lib/permissions';
import { TeamList } from '@/components/team/team-list';
import { TwoFactorPolicy } from '@/components/auth/two-factor-policy';

export default async function TeamSettingsPage() {
  const context = await getSessionContext();

  if (!context) {
    redirect('/login');
  }

  if (!context.activeTenant) {
    redirect('/select-tenant');
  }

  // Get environments for this tenant
  const environments = await prisma.environment.findMany({
    where: { tenantId: context.activeTenant.id },
    select: {
      id: true,
      name: true,
      slug: true,
      type: true,
      color: true,
    },
    orderBy: { createdAt: 'asc' },
  });

  // Check if user has admin role
  const membership = await prisma.tenantMember.findFirst({
    where: {
      tenantId: context.activeTenant.id,
      userId: context.user.id,
    },
  });

  const isAdmin = membership ? hasMinimumRole(membership.role, 'ADMIN') : false;

  return (
    <div className="container mx-auto py-8">
      <div className="mb-8">
        <h1 className="text-2xl font-bold">Team Settings</h1>
        <p className="text-muted-foreground">
          Manage team members and invites for {context.activeTenant.name}
        </p>
      </div>

      <TeamList
        tenantId={context.activeTenant.id}
        currentUserId={context.user.id}
        environments={environments}
        isAdmin={isAdmin}
      />

      {/* Spec 069: shown to Admins and Owners; only an Owner can change it */}
      <div className="mt-8">
        <TwoFactorPolicy tenantId={context.activeTenant.id} />
      </div>
    </div>
  );
}
