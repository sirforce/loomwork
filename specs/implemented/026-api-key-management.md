# 026 - API Key Management

## Dependencies
- 020-admin-ui-architecture
- 021-multi-tenant-schema
- 024-tenant-environment-management

## Related Specs
- **034-api-key-rotation**: Extends this spec with primary/secondary key pairs and rotation workflows

## Overview

Management of API keys for each environment. Keys are created, viewed (once), and revoked through the Admin UI. Keys are scoped to environments and used by external applications to access the CMS API.

> **Note**: For advanced key rotation with primary/secondary key pairs and zero-downtime transitions, see spec 034-api-key-rotation.

## Key Types

| Type | Purpose | Security Level | Example Use |
|------|---------|----------------|-------------|
| READ | Content delivery | Can be public | Frontend apps, SSG builds |
| WRITE | Content management | Must be secret | CI/CD, admin scripts |

## Key Format

```
cms_read_a1b2c3d4e5f6g7h8i9j0k1l2m3n4o5p6
cms_write_a1b2c3d4e5f6g7h8i9j0k1l2m3n4o5p6
```

- Prefix indicates type (`cms_read_` or `cms_write_`)
- 32 random alphanumeric characters
- Total 40-41 characters

## API Keys Page

```
/settings/api-keys

┌─────────────────────────────────────────────────────────────────┐
│ API Keys                                       [+ Create Key]   │
│                                                                 │
│ Keys for: 🟢 Development                                        │
├─────────────────────────────────────────────────────────────────┤
│                                                                 │
│ Read Keys                                                       │
│ ┌─────────────────────────────────────────────────────────────┐ │
│ │ 📖 Default Read Key                                         │ │
│ │    cms_read_a1b2...                                         │ │
│ │    Created Jan 15, 2024 · Last used: 2 hours ago            │ │
│ │                                              [Copy] [Revoke] │ │
│ └─────────────────────────────────────────────────────────────┘ │
│ ┌─────────────────────────────────────────────────────────────┐ │
│ │ 📖 Mobile App Key                                           │ │
│ │    cms_read_x7y8...                                         │ │
│ │    Created Feb 1, 2024 · Last used: 5 minutes ago           │ │
│ │                                              [Copy] [Revoke] │ │
│ └─────────────────────────────────────────────────────────────┘ │
│                                                                 │
│ Write Keys                                                      │
│ ┌─────────────────────────────────────────────────────────────┐ │
│ │ ✏️ Default Write Key                                        │ │
│ │    cms_write_c3d4...                                        │ │
│ │    Created Jan 15, 2024 · Last used: 1 day ago              │ │
│ │                                              [Copy] [Revoke] │ │
│ └─────────────────────────────────────────────────────────────┘ │
│ ┌─────────────────────────────────────────────────────────────┐ │
│ │ ✏️ CI/CD Pipeline                                           │ │
│ │    cms_write_p9q0...                                        │ │
│ │    Created Mar 10, 2024 · Never used                        │ │
│ │    ⚠️ Expires in 30 days                     [Copy] [Revoke] │ │
│ └─────────────────────────────────────────────────────────────┘ │
│                                                                 │
└─────────────────────────────────────────────────────────────────┘
```

## Create Key Dialog

```typescript
// src/components/api-keys/create-key-dialog.tsx

export function CreateKeyDialog({ open, onOpenChange }: Props) {
  const [step, setStep] = useState<'form' | 'created'>('form');
  const [createdKey, setCreatedKey] = useState<string | null>(null);

  const form = useForm<CreateKeyForm>({
    defaultValues: {
      name: '',
      type: 'READ',
      expiresIn: null,
    },
  });

  async function onSubmit(data: CreateKeyForm) {
    const response = await createApiKey({
      name: data.name,
      type: data.type,
      environmentId: activeEnvironment.id,
      expiresAt: data.expiresIn
        ? addDays(new Date(), data.expiresIn)
        : null,
    });

    // The full key is only returned once!
    setCreatedKey(response.key);
    setStep('created');
  }

  if (step === 'created') {
    return (
      <Dialog open={open} onOpenChange={onOpenChange}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>API Key Created</DialogTitle>
            <DialogDescription>
              Make sure to copy this key now. You won't be able to see it again!
            </DialogDescription>
          </DialogHeader>

          <Alert variant="warning">
            <AlertTriangle className="h-4 w-4" />
            <AlertDescription>
              This key will only be shown once. Store it securely.
            </AlertDescription>
          </Alert>

          <div className="relative">
            <Input
              value={createdKey}
              readOnly
              className="pr-20 font-mono text-sm"
            />
            <Button
              size="sm"
              variant="ghost"
              className="absolute right-1 top-1"
              onClick={() => {
                navigator.clipboard.writeText(createdKey!);
                toast.success('Copied to clipboard');
              }}
            >
              <Copy className="h-4 w-4" />
            </Button>
          </div>

          <DialogFooter>
            <Button onClick={() => onOpenChange(false)}>
              Done
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    );
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Create API Key</DialogTitle>
          <DialogDescription>
            Create a new key for {activeEnvironment.name}
          </DialogDescription>
        </DialogHeader>

        <Form {...form}>
          <form onSubmit={form.handleSubmit(onSubmit)} className="space-y-4">
            <FormField
              control={form.control}
              name="name"
              render={({ field }) => (
                <FormItem>
                  <FormLabel>Key Name</FormLabel>
                  <FormControl>
                    <Input placeholder="My API Key" {...field} />
                  </FormControl>
                  <FormDescription>
                    A descriptive name to identify this key
                  </FormDescription>
                </FormItem>
              )}
            />

            <FormField
              control={form.control}
              name="type"
              render={({ field }) => (
                <FormItem>
                  <FormLabel>Key Type</FormLabel>
                  <Select value={field.value} onValueChange={field.onChange}>
                    <SelectTrigger>
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="READ">
                        <div className="flex items-center gap-2">
                          <BookOpen className="h-4 w-4" />
                          <div>
                            <div>Read Key</div>
                            <div className="text-xs text-muted-foreground">
                              Can read content, safe for frontend use
                            </div>
                          </div>
                        </div>
                      </SelectItem>
                      <SelectItem value="WRITE">
                        <div className="flex items-center gap-2">
                          <Pencil className="h-4 w-4" />
                          <div>
                            <div>Write Key</div>
                            <div className="text-xs text-muted-foreground">
                              Can create/update/delete content, keep secret
                            </div>
                          </div>
                        </div>
                      </SelectItem>
                    </SelectContent>
                  </Select>
                </FormItem>
              )}
            />

            <FormField
              control={form.control}
              name="expiresIn"
              render={({ field }) => (
                <FormItem>
                  <FormLabel>Expiration (Optional)</FormLabel>
                  <Select
                    value={field.value?.toString() || ''}
                    onValueChange={(v) => field.onChange(v ? parseInt(v) : null)}
                  >
                    <SelectTrigger>
                      <SelectValue placeholder="Never expires" />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="">Never expires</SelectItem>
                      <SelectItem value="30">30 days</SelectItem>
                      <SelectItem value="90">90 days</SelectItem>
                      <SelectItem value="180">180 days</SelectItem>
                      <SelectItem value="365">1 year</SelectItem>
                    </SelectContent>
                  </Select>
                </FormItem>
              )}
            />

            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
                Cancel
              </Button>
              <Button type="submit">Create Key</Button>
            </DialogFooter>
          </form>
        </Form>
      </DialogContent>
    </Dialog>
  );
}
```

## Revoke Key Confirmation

```typescript
// src/components/api-keys/revoke-key-dialog.tsx

export function RevokeKeyDialog({ apiKey, open, onOpenChange }: Props) {
  const [isRevoking, setIsRevoking] = useState(false);

  async function handleRevoke() {
    setIsRevoking(true);
    try {
      await revokeApiKey(apiKey.id);
      toast.success('API key revoked');
      onOpenChange(false);
    } catch (error) {
      toast.error('Failed to revoke key');
    } finally {
      setIsRevoking(false);
    }
  }

  return (
    <AlertDialog open={open} onOpenChange={onOpenChange}>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>Revoke API Key</AlertDialogTitle>
          <AlertDialogDescription>
            Are you sure you want to revoke "{apiKey.name}"? Any applications
            using this key will immediately lose access.
          </AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel>Cancel</AlertDialogCancel>
          <AlertDialogAction
            onClick={handleRevoke}
            disabled={isRevoking}
            className="bg-red-600 hover:bg-red-700"
          >
            {isRevoking ? 'Revoking...' : 'Revoke Key'}
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
```

## API Endpoints

```
GET    /api/tenants/:tenantId/environments/:envId/api-keys    List keys
POST   /api/tenants/:tenantId/environments/:envId/api-keys    Create key
DELETE /api/tenants/:tenantId/environments/:envId/api-keys/:id  Revoke key
```

## Service Implementation

```typescript
// src/services/api-key.service.ts

import { randomBytes, createHash } from 'crypto';

export class ApiKeyService {
  private generateKey(type: 'READ' | 'WRITE'): string {
    const prefix = type === 'READ' ? 'cms_read_' : 'cms_write_';
    const randomPart = randomBytes(24).toString('base64url').slice(0, 32);
    return prefix + randomPart;
  }

  private hashKey(key: string): string {
    return createHash('sha256').update(key).digest('hex');
  }

  async createKey(
    environmentId: string,
    data: CreateKeyInput,
    creatorId: string
  ): Promise<{ id: string; key: string }> {
    // Verify creator has permission
    const environment = await prisma.environment.findUnique({
      where: { id: environmentId },
      include: { tenant: true },
    });

    if (!environment) {
      throw new NotFoundError('Environment not found');
    }

    await this.requireRole(environment.tenantId, creatorId, ['OWNER', 'ADMIN']);

    // Generate key
    const plainKey = this.generateKey(data.type);
    const keyHash = this.hashKey(plainKey);

    // Store hashed key
    const apiKey = await prisma.apiKey.create({
      data: {
        name: data.name,
        keyHash,
        keyPrefix: plainKey.substring(0, plainKey.indexOf('_') + 6),
        type: data.type,
        environmentId,
        expiresAt: data.expiresAt,
        createdById: creatorId,
      },
    });

    // Audit log
    await auditLog('api_key.created', {
      userId: creatorId,
      tenantId: environment.tenantId,
      metadata: {
        keyId: apiKey.id,
        name: data.name,
        type: data.type,
        environmentId,
      },
    });

    // Return the plain key - only time it's available!
    return {
      id: apiKey.id,
      key: plainKey,
    };
  }

  async listKeys(environmentId: string, userId: string): Promise<ApiKeyInfo[]> {
    const environment = await prisma.environment.findUnique({
      where: { id: environmentId },
    });

    if (!environment) {
      throw new NotFoundError('Environment not found');
    }

    // Verify access
    await this.requireMembership(environment.tenantId, userId);

    const keys = await prisma.apiKey.findMany({
      where: { environmentId },
      orderBy: { createdAt: 'desc' },
    });

    // Never return the hash or full key
    return keys.map((k) => ({
      id: k.id,
      name: k.name,
      type: k.type,
      prefix: k.keyPrefix,
      lastUsedAt: k.lastUsedAt,
      expiresAt: k.expiresAt,
      createdAt: k.createdAt,
    }));
  }

  async revokeKey(
    keyId: string,
    userId: string
  ): Promise<void> {
    const key = await prisma.apiKey.findUnique({
      where: { id: keyId },
      include: {
        environment: {
          include: { tenant: true },
        },
      },
    });

    if (!key) {
      throw new NotFoundError('API key not found');
    }

    // Verify permission
    await this.requireRole(key.environment.tenantId, userId, ['OWNER', 'ADMIN']);

    // Delete the key
    await prisma.apiKey.delete({
      where: { id: keyId },
    });

    // Audit log
    await auditLog('api_key.revoked', {
      userId,
      tenantId: key.environment.tenantId,
      metadata: {
        keyId,
        name: key.name,
        environmentId: key.environmentId,
      },
    });
  }

  // Used by CMS API to validate requests
  async validateKey(plainKey: string): Promise<ApiKeyContext | null> {
    const keyHash = this.hashKey(plainKey);

    const apiKey = await prisma.apiKey.findUnique({
      where: { keyHash },
      include: {
        environment: {
          include: { tenant: true },
        },
      },
    });

    if (!apiKey) {
      return null;
    }

    // Check expiration
    if (apiKey.expiresAt && apiKey.expiresAt < new Date()) {
      return null;
    }

    // Update last used (async, don't wait)
    prisma.apiKey.update({
      where: { id: apiKey.id },
      data: { lastUsedAt: new Date() },
    }).catch(() => {}); // Ignore errors

    return {
      tenantId: apiKey.environment.tenant.id,
      environmentId: apiKey.environment.id,
      type: apiKey.type,
    };
  }
}
```

## Key Usage Display

```typescript
// src/components/api-keys/key-card.tsx

export function ApiKeyCard({ apiKey }: { apiKey: ApiKeyInfo }) {
  const isExpiringSoon = apiKey.expiresAt &&
    differenceInDays(apiKey.expiresAt, new Date()) < 30;

  return (
    <Card>
      <CardContent className="p-4">
        <div className="flex items-start justify-between">
          <div className="space-y-1">
            <div className="flex items-center gap-2">
              {apiKey.type === 'READ' ? (
                <BookOpen className="h-4 w-4 text-blue-500" />
              ) : (
                <Pencil className="h-4 w-4 text-amber-500" />
              )}
              <span className="font-medium">{apiKey.name}</span>
            </div>
            <p className="text-sm text-muted-foreground font-mono">
              {apiKey.prefix}...
            </p>
            <div className="flex items-center gap-4 text-xs text-muted-foreground">
              <span>Created {formatRelative(apiKey.createdAt)}</span>
              <span>·</span>
              <span>
                {apiKey.lastUsedAt
                  ? `Last used ${formatRelative(apiKey.lastUsedAt)}`
                  : 'Never used'}
              </span>
            </div>
            {isExpiringSoon && (
              <Badge variant="warning" className="mt-2">
                Expires {formatRelative(apiKey.expiresAt)}
              </Badge>
            )}
          </div>
          <div className="flex gap-2">
            <Button
              size="sm"
              variant="ghost"
              onClick={() => {
                navigator.clipboard.writeText(apiKey.prefix + '...');
                toast('Key prefix copied');
              }}
            >
              <Copy className="h-4 w-4" />
            </Button>
            <Button
              size="sm"
              variant="ghost"
              className="text-red-500 hover:text-red-600"
              onClick={() => setRevokeDialogOpen(true)}
            >
              <Trash2 className="h-4 w-4" />
            </Button>
          </div>
        </div>
      </CardContent>
    </Card>
  );
}
```

## Deliverables

1. API keys list page
2. Create key dialog with one-time display
3. Revoke key confirmation dialog
4. Key card component with usage info
5. API key service with hashing
6. API routes for key management
7. Key validation for CMS API integration

## Acceptance Criteria

- [ ] List all keys for an environment
- [ ] Create new read or write keys
- [ ] Full key shown only once at creation
- [ ] Copy key to clipboard
- [ ] Keys stored as SHA-256 hash
- [ ] Keys have optional expiration
- [ ] Expired keys shown with warning
- [ ] Revoke key with confirmation
- [ ] Last used timestamp updates on API calls
- [ ] Audit log for key creation/revocation
- [ ] Only Owner/Admin can manage keys
