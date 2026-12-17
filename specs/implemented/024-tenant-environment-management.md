# 024 - Tenant & Environment Management

## Dependencies
- 020-admin-ui-architecture
- 021-multi-tenant-schema
- 022-admin-authentication

## Overview

Management of tenants (clients/organizations) and their environments (dev, staging, prod). Super admins can create and manage all tenants. Tenant owners can manage their environments.

## Tenant Management (Super Admin)

### Tenant List View

```
/admin/tenants

┌─────────────────────────────────────────────────────────────────┐
│ Tenants                                    [Search] [Create]    │
├─────────────────────────────────────────────────────────────────┤
│ Name              Slug           Members  Envs   Created  Actions│
│ ───────────────────────────────────────────────────────────────  │
│ 🏢 Acme Corp      acme-corp      5        3      Jan 2024  [⋮]  │
│ 🏢 Beta Inc       beta-inc       3        3      Feb 2024  [⋮]  │
│ 🏢 Gamma LLC      gamma-llc      2        2      Mar 2024  [⋮]  │
└─────────────────────────────────────────────────────────────────┘
```

### Create Tenant Dialog

```typescript
// src/app/admin/tenants/create-tenant-dialog.tsx

export function CreateTenantDialog({ open, onOpenChange }: Props) {
  const form = useForm<CreateTenantForm>({
    resolver: zodResolver(createTenantSchema),
    defaultValues: {
      name: '',
      slug: '',
      ownerEmail: '',
      createDefaultEnvironments: true,
    },
  });

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Create New Tenant</DialogTitle>
        </DialogHeader>

        <Form {...form}>
          <form onSubmit={form.handleSubmit(onSubmit)} className="space-y-4">
            <FormField
              control={form.control}
              name="name"
              render={({ field }) => (
                <FormItem>
                  <FormLabel>Tenant Name</FormLabel>
                  <FormControl>
                    <Input placeholder="Acme Corporation" {...field} />
                  </FormControl>
                  <FormMessage />
                </FormItem>
              )}
            />

            <FormField
              control={form.control}
              name="slug"
              render={({ field }) => (
                <FormItem>
                  <FormLabel>Slug</FormLabel>
                  <FormControl>
                    <Input placeholder="acme-corp" {...field} />
                  </FormControl>
                  <FormDescription>
                    URL-friendly identifier (lowercase, hyphens only)
                  </FormDescription>
                  <FormMessage />
                </FormItem>
              )}
            />

            <FormField
              control={form.control}
              name="ownerEmail"
              render={({ field }) => (
                <FormItem>
                  <FormLabel>Owner Email</FormLabel>
                  <FormControl>
                    <Input type="email" placeholder="owner@acme.com" {...field} />
                  </FormControl>
                  <FormDescription>
                    Will be invited as the tenant owner
                  </FormDescription>
                  <FormMessage />
                </FormItem>
              )}
            />

            <FormField
              control={form.control}
              name="createDefaultEnvironments"
              render={({ field }) => (
                <FormItem className="flex items-center gap-2">
                  <FormControl>
                    <Checkbox
                      checked={field.value}
                      onCheckedChange={field.onChange}
                    />
                  </FormControl>
                  <FormLabel className="!mt-0">
                    Create default environments (Development, Staging, Production)
                  </FormLabel>
                </FormItem>
              )}
            />

            <DialogFooter>
              <Button type="submit">Create Tenant</Button>
            </DialogFooter>
          </form>
        </Form>
      </DialogContent>
    </Dialog>
  );
}
```

### Tenant Detail View

```
/admin/tenants/[id]

┌─────────────────────────────────────────────────────────────────┐
│ ← Back to Tenants                                               │
│                                                                 │
│ 🏢 Acme Corporation                              [Edit] [Delete]│
│    acme-corp · Created Jan 15, 2024                            │
├─────────────────────────────────────────────────────────────────┤
│                                                                 │
│ Tabs: [Overview] [Environments] [Members] [API Keys] [Audit]   │
│                                                                 │
│ ┌─────────────────────────────────────────────────────────────┐ │
│ │ Overview                                                    │ │
│ │                                                             │ │
│ │ Members: 5                                                  │ │
│ │ Environments: 3                                             │ │
│ │ Pages: 45                                                   │ │
│ │ Posts: 128                                                  │ │
│ │ Collections: 12                                             │ │
│ │ Media Files: 234                                            │ │
│ └─────────────────────────────────────────────────────────────┘ │
└─────────────────────────────────────────────────────────────────┘
```

## Environment Management (Tenant Owner)

### Environments Page

```
/settings/environments

┌─────────────────────────────────────────────────────────────────┐
│ Environments                                   [Create Custom]  │
├─────────────────────────────────────────────────────────────────┤
│                                                                 │
│ ┌─────────────────────────────────────────────────────────────┐ │
│ │ 🟢 Development                               [Default] [⋮]  │ │
│ │    development · Created Jan 15, 2024                       │ │
│ │    API Keys: 2 (1 Read, 1 Write)                           │ │
│ └─────────────────────────────────────────────────────────────┘ │
│                                                                 │
│ ┌─────────────────────────────────────────────────────────────┐ │
│ │ 🟡 Staging                                              [⋮] │ │
│ │    staging · Created Jan 15, 2024                          │ │
│ │    API Keys: 2 (1 Read, 1 Write)                           │ │
│ └─────────────────────────────────────────────────────────────┘ │
│                                                                 │
│ ┌─────────────────────────────────────────────────────────────┐ │
│ │ 🔴 Production                                           [⋮] │ │
│ │    production · Created Jan 15, 2024                       │ │
│ │    API Keys: 2 (1 Read, 1 Write)                           │ │
│ └─────────────────────────────────────────────────────────────┘ │
│                                                                 │
└─────────────────────────────────────────────────────────────────┘
```

### Create Environment Dialog

```typescript
export function CreateEnvironmentDialog({ open, onOpenChange }: Props) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Create Environment</DialogTitle>
          <DialogDescription>
            Add a new environment for this tenant
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-4">
          <div>
            <Label>Name</Label>
            <Input placeholder="QA" />
          </div>

          <div>
            <Label>Slug</Label>
            <Input placeholder="qa" />
            <p className="text-sm text-muted-foreground mt-1">
              Used in API URLs and switching
            </p>
          </div>

          <div>
            <Label>Type</Label>
            <Select>
              <SelectTrigger>
                <SelectValue placeholder="Select type" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="DEVELOPMENT">
                  <span className="flex items-center gap-2">
                    <span className="w-2 h-2 rounded-full bg-green-500" />
                    Development
                  </span>
                </SelectItem>
                <SelectItem value="STAGING">
                  <span className="flex items-center gap-2">
                    <span className="w-2 h-2 rounded-full bg-amber-500" />
                    Staging
                  </span>
                </SelectItem>
                <SelectItem value="PRODUCTION">
                  <span className="flex items-center gap-2">
                    <span className="w-2 h-2 rounded-full bg-red-500" />
                    Production
                  </span>
                </SelectItem>
              </SelectContent>
            </Select>
          </div>

          <div className="flex items-center gap-2">
            <Checkbox id="create-keys" defaultChecked />
            <Label htmlFor="create-keys">
              Create default API keys (Read + Write)
            </Label>
          </div>
        </div>

        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)}>
            Cancel
          </Button>
          <Button>Create Environment</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
```

### Environment Settings

```
/settings/environments/[id]

┌─────────────────────────────────────────────────────────────────┐
│ ← Back to Environments                                          │
│                                                                 │
│ 🟡 Staging                                      [Save] [Delete] │
├─────────────────────────────────────────────────────────────────┤
│                                                                 │
│ Name                                                            │
│ ┌─────────────────────────────────────────────────────────────┐ │
│ │ Staging                                                     │ │
│ └─────────────────────────────────────────────────────────────┘ │
│                                                                 │
│ Slug (read-only)                                               │
│ ┌─────────────────────────────────────────────────────────────┐ │
│ │ staging                                                     │ │
│ └─────────────────────────────────────────────────────────────┘ │
│                                                                 │
│ Type                                                            │
│ ┌─────────────────────────────────────────────────────────────┐ │
│ │ Staging ▾                                                   │ │
│ └─────────────────────────────────────────────────────────────┘ │
│                                                                 │
│ ─────────────────────────────────────────────────────────────── │
│                                                                 │
│ API Keys                                       [Create Key]     │
│ ┌───────────────────────────────────────────────────────────┐   │
│ │ 📖 Default Read Key                                       │   │
│ │    cms_read_a1b2...  · Last used: 2 hours ago    [Revoke] │   │
│ └───────────────────────────────────────────────────────────┘   │
│ ┌───────────────────────────────────────────────────────────┐   │
│ │ ✏️ Default Write Key                                      │   │
│ │    cms_write_c3d4... · Last used: 5 hours ago    [Revoke] │   │
│ └───────────────────────────────────────────────────────────┘   │
│                                                                 │
│ ─────────────────────────────────────────────────────────────── │
│                                                                 │
│ Danger Zone                                                     │
│ ┌─────────────────────────────────────────────────────────────┐ │
│ │ Delete this environment                                     │ │
│ │ This will permanently delete all content in this env.       │ │
│ │                                              [Delete]        │ │
│ └─────────────────────────────────────────────────────────────┘ │
└─────────────────────────────────────────────────────────────────┘
```

## Tenant/Environment Switcher

### Header Component

```typescript
// src/components/layout/tenant-environment-switcher.tsx

export function TenantEnvironmentSwitcher() {
  const { session } = useSession();
  const { activeTenant, activeEnvironment, memberships } = session;

  return (
    <div className="flex items-center gap-2">
      {/* Tenant Switcher */}
      <Popover>
        <PopoverTrigger asChild>
          <Button variant="outline" className="gap-2">
            <Building2 className="h-4 w-4" />
            {activeTenant?.name || 'Select Tenant'}
            <ChevronDown className="h-4 w-4" />
          </Button>
        </PopoverTrigger>
        <PopoverContent className="w-64 p-0" align="start">
          <Command>
            <CommandInput placeholder="Search tenants..." />
            <CommandList>
              <CommandGroup>
                {memberships.map((m) => (
                  <CommandItem
                    key={m.tenantId}
                    onSelect={() => switchTenant(m.tenantId)}
                    className="gap-2"
                  >
                    <Building2 className="h-4 w-4" />
                    {m.tenantName}
                    {m.tenantId === activeTenant?.id && (
                      <Check className="ml-auto h-4 w-4" />
                    )}
                  </CommandItem>
                ))}
              </CommandGroup>
            </CommandList>
          </Command>
        </PopoverContent>
      </Popover>

      {/* Environment Switcher */}
      {activeTenant && (
        <EnvironmentSwitcher
          tenantId={activeTenant.id}
          activeEnvironmentId={activeEnvironment?.id}
        />
      )}
    </div>
  );
}

function EnvironmentSwitcher({ tenantId, activeEnvironmentId }: Props) {
  const { data: environments } = useEnvironments(tenantId);

  const activeEnv = environments?.find(e => e.id === activeEnvironmentId);

  return (
    <Popover>
      <PopoverTrigger asChild>
        <Button
          variant="outline"
          className={cn(
            'gap-2',
            activeEnv?.type === 'PRODUCTION' && 'border-red-300 bg-red-50'
          )}
        >
          <EnvironmentDot type={activeEnv?.type} />
          {activeEnv?.name || 'Select Environment'}
          <ChevronDown className="h-4 w-4" />
        </Button>
      </PopoverTrigger>
      <PopoverContent className="w-56 p-0" align="start">
        <Command>
          <CommandList>
            <CommandGroup>
              {environments?.map((env) => (
                <CommandItem
                  key={env.id}
                  onSelect={() => switchEnvironment(env.id)}
                  className="gap-2"
                >
                  <EnvironmentDot type={env.type} />
                  {env.name}
                  {env.id === activeEnvironmentId && (
                    <Check className="ml-auto h-4 w-4" />
                  )}
                </CommandItem>
              ))}
            </CommandGroup>
          </CommandList>
        </Command>
      </PopoverContent>
    </Popover>
  );
}

function EnvironmentDot({ type }: { type?: EnvironmentType }) {
  const colors = {
    DEVELOPMENT: 'bg-green-500',
    STAGING: 'bg-amber-500',
    PRODUCTION: 'bg-red-500',
  };

  return (
    <span className={cn('w-2 h-2 rounded-full', colors[type || 'DEVELOPMENT'])} />
  );
}
```

## API Endpoints

### Tenant Endpoints (Super Admin)

```
GET    /api/admin/tenants              List all tenants
POST   /api/admin/tenants              Create tenant
GET    /api/admin/tenants/:id          Get tenant details
PATCH  /api/admin/tenants/:id          Update tenant
DELETE /api/admin/tenants/:id          Delete tenant (danger!)
GET    /api/admin/tenants/:id/stats    Get tenant statistics
```

### Environment Endpoints (Owner/Admin)

```
GET    /api/tenants/:tenantId/environments           List environments
POST   /api/tenants/:tenantId/environments           Create environment
GET    /api/tenants/:tenantId/environments/:id       Get environment
PATCH  /api/tenants/:tenantId/environments/:id       Update environment
DELETE /api/tenants/:tenantId/environments/:id       Delete environment
POST   /api/tenants/:tenantId/environments/:id/default  Set as default
```

## Service Implementation

```typescript
// src/services/tenant.service.ts

export class TenantService {
  async createTenant(data: CreateTenantInput): Promise<Tenant> {
    const tenant = await prisma.$transaction(async (tx) => {
      // Create tenant
      const tenant = await tx.tenant.create({
        data: {
          name: data.name,
          slug: data.slug,
        },
      });

      // Create default environments
      if (data.createDefaultEnvironments) {
        const envConfigs = [
          { name: 'Development', slug: 'development', type: 'DEVELOPMENT', isDefault: true, color: '#22c55e' },
          { name: 'Staging', slug: 'staging', type: 'STAGING', color: '#f59e0b' },
          { name: 'Production', slug: 'production', type: 'PRODUCTION', color: '#ef4444' },
        ];

        for (const config of envConfigs) {
          const env = await tx.environment.create({
            data: {
              tenantId: tenant.id,
              ...config,
            },
          });

          // Create default API keys
          await this.createDefaultApiKeys(tx, env.id);
        }
      }

      // Invite owner
      if (data.ownerEmail) {
        await this.inviteOwner(tx, tenant.id, data.ownerEmail);
      }

      return tenant;
    });

    await auditLog('tenant.created', {
      metadata: { tenantId: tenant.id, name: tenant.name },
    });

    return tenant;
  }

  private async createDefaultApiKeys(tx: PrismaClient, environmentId: string) {
    const readKey = generateApiKey('read');
    const writeKey = generateApiKey('write');

    await tx.apiKey.createMany({
      data: [
        {
          name: 'Default Read Key',
          keyHash: hashKey(readKey),
          keyPrefix: readKey.substring(0, 12),
          type: 'READ',
          environmentId,
        },
        {
          name: 'Default Write Key',
          keyHash: hashKey(writeKey),
          keyPrefix: writeKey.substring(0, 13),
          type: 'WRITE',
          environmentId,
        },
      ],
    });

    // Note: Keys are only visible at creation time via super admin
    return { readKey, writeKey };
  }

  async deleteTenant(tenantId: string): Promise<void> {
    // This is a dangerous operation - requires confirmation
    // Should be done in transaction with cascading deletes

    await prisma.$transaction(async (tx) => {
      // Delete all content in CMS database
      // This would need to call CMS API or shared function
      await this.deleteAllTenantContent(tenantId);

      // Delete tenant (cascades to environments, members, etc.)
      await tx.tenant.delete({
        where: { id: tenantId },
      });
    });

    await auditLog('tenant.deleted', {
      metadata: { tenantId },
    });
  }
}
```

## Production Safety

### Production Environment Confirmation

When performing destructive actions in production:

```typescript
// src/components/shared/production-confirm-dialog.tsx

export function ProductionConfirmDialog({
  open,
  onOpenChange,
  onConfirm,
  action, // "delete this page" | "publish these changes" etc.
}: Props) {
  const [confirmText, setConfirmText] = useState('');
  const isConfirmed = confirmText === 'PRODUCTION';

  return (
    <AlertDialog open={open} onOpenChange={onOpenChange}>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle className="flex items-center gap-2">
            <AlertTriangle className="h-5 w-5 text-red-500" />
            Production Environment
          </AlertDialogTitle>
          <AlertDialogDescription>
            You are about to <strong>{action}</strong> in the{' '}
            <span className="text-red-600 font-semibold">Production</span>{' '}
            environment. This action cannot be undone.
          </AlertDialogDescription>
        </AlertDialogHeader>

        <div className="my-4">
          <Label>Type PRODUCTION to confirm</Label>
          <Input
            value={confirmText}
            onChange={(e) => setConfirmText(e.target.value)}
            placeholder="PRODUCTION"
            className="mt-2"
          />
        </div>

        <AlertDialogFooter>
          <AlertDialogCancel>Cancel</AlertDialogCancel>
          <AlertDialogAction
            disabled={!isConfirmed}
            onClick={onConfirm}
            className="bg-red-600 hover:bg-red-700"
          >
            Confirm
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
```

## Deliverables

1. Tenant list/create/edit pages (super admin)
2. Tenant detail view with tabs
3. Environment list/create/edit pages
4. Tenant/environment switcher component
5. Environment badge/dot component
6. API key display in environment settings
7. Production confirmation dialogs
8. Tenant and environment services
9. API routes

## Acceptance Criteria

- [ ] Super admin can create tenants
- [ ] Super admin can view all tenants
- [ ] Super admin can delete tenants (with confirmation)
- [ ] Default environments created with new tenant
- [ ] Owner invited when tenant created
- [ ] Owners can create additional environments
- [ ] Owners can delete environments (with confirmation)
- [ ] Default API keys created with environment
- [ ] Tenant switcher shows all user's tenants
- [ ] Environment switcher shows tenant's environments
- [ ] Production environment visually distinct
- [ ] Production actions require confirmation
- [ ] Cannot delete default environment
- [ ] Switching tenant/environment updates session
