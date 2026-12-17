# 023 - User Management

## Dependencies
- 020-admin-ui-architecture
- 021-multi-tenant-schema
- 022-admin-authentication

## Overview

User management within tenants: inviting team members, assigning roles, managing per-environment permissions, and removing users. Super admins can manage all users across the system.

## Invite Flow

### 1. Admin Sends Invite

```
POST /api/invites
{
  "email": "newuser@example.com",
  "role": "EDITOR",
  "environmentAccess": [
    { "environmentId": "env_dev", "role": "EDITOR" },
    { "environmentId": "env_prod", "role": "VIEWER" }
  ]
}
```

### 2. System Creates Invite Record

```typescript
const invite = await prisma.invite.create({
  data: {
    email: data.email,
    tenantId: session.activeTenant.id,
    role: data.role,
    token: generateSecureToken(),
    expiresAt: addDays(new Date(), 7),
    senderId: session.user.id,
    environmentAccess: {
      create: data.environmentAccess,
    },
  },
});
```

### 3. Send Email via Resend

```typescript
await resend.emails.send({
  from: 'CMS <invites@yourcms.com>',
  to: data.email,
  subject: `You've been invited to join ${tenant.name}`,
  react: InviteEmail({
    inviterName: session.user.name,
    tenantName: tenant.name,
    role: data.role,
    inviteUrl: `${process.env.APP_URL}/invite/${invite.token}`,
    expiresAt: invite.expiresAt,
  }),
});
```

### 4. User Accepts Invite

- If user exists: Add to tenant with specified roles
- If new user: Register flow, then add to tenant

```typescript
// src/app/(auth)/invite/[token]/page.tsx

export default async function AcceptInvitePage({
  params,
}: {
  params: { token: string };
}) {
  const invite = await prisma.invite.findUnique({
    where: { token: params.token },
    include: {
      tenant: true,
      environmentAccess: true,
    },
  });

  if (!invite || invite.expiresAt < new Date() || invite.acceptedAt) {
    return <InvalidInvitePage />;
  }

  return (
    <InviteAcceptForm
      invite={invite}
      tenant={invite.tenant}
    />
  );
}
```

## Team Management UI

### Team Members List

```
/settings/team

┌─────────────────────────────────────────────────────────────────┐
│ Team Members                                    [Invite Member] │
├─────────────────────────────────────────────────────────────────┤
│ ┌─────────────────────────────────────────────────────────────┐ │
│ │ 👤 Jane Smith (you)                                         │ │
│ │    jane@example.com                            Owner        │ │
│ │    All environments: Owner                                  │ │
│ └─────────────────────────────────────────────────────────────┘ │
│ ┌─────────────────────────────────────────────────────────────┐ │
│ │ 👤 John Doe                                    [⋮ Actions]  │ │
│ │    john@example.com                            Editor       │ │
│ │    Development: Editor | Staging: Editor | Production: View │ │
│ └─────────────────────────────────────────────────────────────┘ │
│ ┌─────────────────────────────────────────────────────────────┐ │
│ │ ✉️ sarah@example.com                           [Resend]     │ │
│ │    Pending invite · Expires in 5 days          Editor       │ │
│ └─────────────────────────────────────────────────────────────┘ │
└─────────────────────────────────────────────────────────────────┘
```

### Invite Dialog

```typescript
// src/components/team/invite-dialog.tsx

export function InviteDialog({ open, onOpenChange }: Props) {
  const { data: environments } = useEnvironments();
  const [email, setEmail] = useState('');
  const [role, setRole] = useState<TenantRole>('EDITOR');
  const [envRoles, setEnvRoles] = useState<Record<string, TenantRole>>({});

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Invite Team Member</DialogTitle>
          <DialogDescription>
            Send an invitation to join your team
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-4">
          <div>
            <Label>Email Address</Label>
            <Input
              type="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="colleague@company.com"
            />
          </div>

          <div>
            <Label>Default Role</Label>
            <Select value={role} onValueChange={setRole}>
              <SelectTrigger>
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="ADMIN">Admin</SelectItem>
                <SelectItem value="EDITOR">Editor</SelectItem>
                <SelectItem value="VIEWER">Viewer</SelectItem>
              </SelectContent>
            </Select>
            <p className="text-sm text-muted-foreground mt-1">
              Applied to all environments unless overridden below
            </p>
          </div>

          <div>
            <Label>Environment Permissions</Label>
            <div className="mt-2 space-y-2">
              {environments?.map((env) => (
                <div key={env.id} className="flex items-center justify-between">
                  <div className="flex items-center gap-2">
                    <EnvironmentBadge type={env.type} />
                    <span>{env.name}</span>
                  </div>
                  <Select
                    value={envRoles[env.id] || role}
                    onValueChange={(v) => setEnvRoles({ ...envRoles, [env.id]: v })}
                  >
                    <SelectTrigger className="w-32">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="ADMIN">Admin</SelectItem>
                      <SelectItem value="EDITOR">Editor</SelectItem>
                      <SelectItem value="VIEWER">Viewer</SelectItem>
                      <SelectItem value="NONE">No Access</SelectItem>
                    </SelectContent>
                  </Select>
                </div>
              ))}
            </div>
          </div>
        </div>

        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)}>
            Cancel
          </Button>
          <Button onClick={handleInvite}>Send Invite</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
```

### Edit Member Permissions

```typescript
// src/components/team/edit-member-dialog.tsx

export function EditMemberDialog({ member, open, onOpenChange }: Props) {
  // Similar to invite dialog but for existing member
  // Cannot change email
  // Can change role and environment permissions
  // Shows "Remove from team" button

  return (
    <Dialog>
      {/* ... */}
      <DialogFooter>
        <Button
          variant="destructive"
          onClick={handleRemove}
          className="mr-auto"
        >
          Remove from Team
        </Button>
        <Button variant="outline" onClick={() => onOpenChange(false)}>
          Cancel
        </Button>
        <Button onClick={handleSave}>Save Changes</Button>
      </DialogFooter>
    </Dialog>
  );
}
```

## API Endpoints

### Tenant Team Endpoints

```
GET    /api/tenants/:tenantId/members         List members
POST   /api/tenants/:tenantId/invites         Send invite
DELETE /api/tenants/:tenantId/invites/:id     Cancel invite
POST   /api/tenants/:tenantId/invites/:id/resend  Resend invite
PATCH  /api/tenants/:tenantId/members/:id     Update member role
DELETE /api/tenants/:tenantId/members/:id     Remove member
POST   /api/invites/:token/accept             Accept invite
```

### Super Admin Endpoints

```
GET    /api/admin/users                       List all users
GET    /api/admin/users/:id                   Get user details
PATCH  /api/admin/users/:id                   Update user
DELETE /api/admin/users/:id                   Delete user
POST   /api/admin/users/:id/super-admin       Grant super admin
DELETE /api/admin/users/:id/super-admin       Revoke super admin
```

## Service Implementation

```typescript
// src/services/team.service.ts

export class TeamService {
  async inviteMember(
    tenantId: string,
    inviterId: string,
    data: InviteMemberInput
  ): Promise<Invite> {
    // Validate inviter has permission (Owner or Admin)
    await this.requireRole(tenantId, inviterId, ['OWNER', 'ADMIN']);

    // Check if user already a member
    const existingMember = await prisma.tenantMember.findFirst({
      where: {
        tenantId,
        user: { email: data.email },
      },
    });

    if (existingMember) {
      throw new ConflictError('User is already a member');
    }

    // Check for pending invite
    const pendingInvite = await prisma.invite.findFirst({
      where: {
        tenantId,
        email: data.email,
        acceptedAt: null,
        expiresAt: { gt: new Date() },
      },
    });

    if (pendingInvite) {
      throw new ConflictError('Invite already pending');
    }

    // Create invite
    const invite = await prisma.invite.create({
      data: {
        email: data.email,
        tenantId,
        role: data.role,
        token: generateSecureToken(32),
        expiresAt: addDays(new Date(), 7),
        senderId: inviterId,
        environmentAccess: {
          create: data.environmentAccess?.filter(e => e.role !== 'NONE') || [],
        },
      },
      include: { tenant: true },
    });

    // Send email
    await this.sendInviteEmail(invite);

    // Audit log
    await auditLog('invite.sent', {
      tenantId,
      userId: inviterId,
      metadata: { email: data.email, role: data.role },
    });

    return invite;
  }

  async acceptInvite(token: string, userId: string): Promise<TenantMember> {
    const invite = await prisma.invite.findUnique({
      where: { token },
      include: { environmentAccess: true },
    });

    if (!invite) {
      throw new NotFoundError('Invite not found');
    }

    if (invite.expiresAt < new Date()) {
      throw new ExpiredError('Invite has expired');
    }

    if (invite.acceptedAt) {
      throw new ConflictError('Invite already accepted');
    }

    // Create membership in transaction
    const member = await prisma.$transaction(async (tx) => {
      // Create tenant member
      const member = await tx.tenantMember.create({
        data: {
          userId,
          tenantId: invite.tenantId,
          role: invite.role,
          environmentAccess: {
            create: invite.environmentAccess.map((ea) => ({
              environmentId: ea.environmentId,
              role: ea.role,
            })),
          },
        },
      });

      // Mark invite as accepted
      await tx.invite.update({
        where: { id: invite.id },
        data: {
          acceptedAt: new Date(),
          recipientId: userId,
        },
      });

      return member;
    });

    // Audit log
    await auditLog('invite.accepted', {
      tenantId: invite.tenantId,
      userId,
      metadata: { inviteId: invite.id },
    });

    return member;
  }

  async updateMember(
    tenantId: string,
    memberId: string,
    data: UpdateMemberInput,
    updaterId: string
  ): Promise<TenantMember> {
    // Validate updater has permission
    await this.requireRole(tenantId, updaterId, ['OWNER', 'ADMIN']);

    const member = await prisma.tenantMember.findUnique({
      where: { id: memberId },
    });

    if (!member || member.tenantId !== tenantId) {
      throw new NotFoundError('Member not found');
    }

    // Cannot change owner role
    if (member.role === 'OWNER' && data.role !== 'OWNER') {
      throw new ForbiddenError('Cannot change owner role');
    }

    // Cannot demote yourself if you're the only owner
    if (member.userId === updaterId && data.role !== 'OWNER') {
      const ownerCount = await prisma.tenantMember.count({
        where: { tenantId, role: 'OWNER' },
      });
      if (ownerCount === 1) {
        throw new ForbiddenError('Cannot demote the only owner');
      }
    }

    // Update member and environment access
    return prisma.tenantMember.update({
      where: { id: memberId },
      data: {
        role: data.role,
        environmentAccess: {
          deleteMany: {},
          create: data.environmentAccess?.filter(e => e.role !== 'NONE') || [],
        },
      },
    });
  }

  async removeMember(
    tenantId: string,
    memberId: string,
    removerId: string
  ): Promise<void> {
    // Validate remover has permission
    await this.requireRole(tenantId, removerId, ['OWNER', 'ADMIN']);

    const member = await prisma.tenantMember.findUnique({
      where: { id: memberId },
    });

    if (!member || member.tenantId !== tenantId) {
      throw new NotFoundError('Member not found');
    }

    // Cannot remove owner
    if (member.role === 'OWNER') {
      throw new ForbiddenError('Cannot remove tenant owner');
    }

    // Cannot remove yourself
    if (member.userId === removerId) {
      throw new ForbiddenError('Cannot remove yourself');
    }

    await prisma.tenantMember.delete({
      where: { id: memberId },
    });

    // Audit log
    await auditLog('member.removed', {
      tenantId,
      userId: removerId,
      metadata: { removedUserId: member.userId },
    });
  }
}
```

## Email Templates

### Invite Email

```typescript
// src/emails/invite.tsx

import { Button, Html, Text } from '@react-email/components';

interface InviteEmailProps {
  inviterName: string;
  tenantName: string;
  role: string;
  inviteUrl: string;
  expiresAt: Date;
}

export function InviteEmail({
  inviterName,
  tenantName,
  role,
  inviteUrl,
  expiresAt,
}: InviteEmailProps) {
  return (
    <Html>
      <Text>
        {inviterName} has invited you to join {tenantName} as a {role}.
      </Text>
      <Button href={inviteUrl}>Accept Invitation</Button>
      <Text>
        This invitation expires on {expiresAt.toLocaleDateString()}.
      </Text>
    </Html>
  );
}
```

## Super Admin User Management

```
/admin/users

┌─────────────────────────────────────────────────────────────────┐
│ All Users                              [Search...] [Add User]   │
├───────────────────────────────────────────────────────────────── │
│ Email              Name           Super Admin    Tenants  Actions│
│ admin@ex.com       Admin User     ✓              3        [⋮]   │
│ jane@ex.com        Jane Smith                    2        [⋮]   │
│ john@ex.com        John Doe                      1        [⋮]   │
└─────────────────────────────────────────────────────────────────┘
```

## Deliverables

1. Team members list page
2. Invite dialog with environment permissions
3. Edit member dialog
4. Invite acceptance flow
5. Team service with all operations
6. Email templates (invite, reminder)
7. Super admin user management pages
8. API routes for all operations

## Acceptance Criteria

- [ ] Owner/Admin can invite new members
- [ ] Invites sent via email (Resend)
- [ ] Invites expire after 7 days
- [ ] Invites can be resent or cancelled
- [ ] New users can register via invite link
- [ ] Existing users can accept invite to join tenant
- [ ] Per-environment roles can be set
- [ ] Members can be removed (except owner)
- [ ] Owner role cannot be changed
- [ ] Cannot remove yourself
- [ ] Super admin can view all users
- [ ] Super admin can grant/revoke super admin status
