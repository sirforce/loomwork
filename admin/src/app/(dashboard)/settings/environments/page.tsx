import { redirect } from 'next/navigation';
import { getSessionContext } from '@/lib/auth-server';
import { prisma } from '@/lib/db';
import { EnvironmentList } from '@/components/environment/environment-list';

export default async function EnvironmentsSettingsPage() {
  const context = await getSessionContext();

  if (!context) {
    redirect('/login');
  }

  if (!context.activeTenant) {
    redirect('/select-tenant');
  }

  // Check if user is owner or super admin
  const user = await prisma.user.findUnique({
    where: { id: context.user.id },
    select: { isSuperAdmin: true },
  });

  let isOwner = user?.isSuperAdmin || false;

  if (!isOwner) {
    const membership = await prisma.tenantMember.findFirst({
      where: {
        tenantId: context.activeTenant.id,
        userId: context.user.id,
      },
    });
    isOwner = membership?.role === 'OWNER';
  }

  return (
    <div className="container mx-auto py-8">
      <div className="mb-8">
        <h1 className="text-2xl font-bold">Environments</h1>
        <p className="text-muted-foreground">
          Manage environments for {context.activeTenant.name}
        </p>
      </div>

      <EnvironmentList tenantId={context.activeTenant.id} isOwner={isOwner} />
    </div>
  );
}
