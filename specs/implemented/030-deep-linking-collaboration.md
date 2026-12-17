# 030 - Deep Linking & Collaboration

## Dependencies
- 020-admin-ui-architecture
- 022-admin-authentication
- 025-content-management-ui

## Overview

Enable bookmarkable URLs for all content items so team members can easily share and collaborate. URLs are stable, shareable, and handle authentication/authorization gracefully.

## URL Structure

### Content URLs

All content has a predictable, bookmarkable URL:

```
/t/{tenant-slug}/e/{environment-slug}/content/pages/{page-type}/{page-slug}
/t/{tenant-slug}/e/{environment-slug}/content/posts/{post-slug}
/t/{tenant-slug}/e/{environment-slug}/content/collections/{collection-key}/{item-id}
/t/{tenant-slug}/e/{environment-slug}/media/{media-id}
```

### Examples

```
# Page
/t/acme-corp/e/production/content/pages/case-studies/acme-case-study

# Blog Post
/t/acme-corp/e/development/content/posts/introducing-new-feature

# Collection Item
/t/acme-corp/e/staging/content/collections/team-members/123

# Media
/t/acme-corp/e/production/media/med_abc123

# Settings
/t/acme-corp/e/production/settings/team
/t/acme-corp/e/production/settings/api-keys
```

### Short URLs (Optional)

For sharing, generate short codes that redirect:

```
/go/abc123 → /t/acme-corp/e/production/content/pages/landing-pages/homepage
```

## Authentication Flow

### Unauthenticated User

```
1. User visits: /t/acme-corp/e/prod/content/pages/case-studies/my-page
2. Not logged in → Redirect to login with return URL
3. Login page shows: "Sign in to view this content"
4. After login → Redirect back to original URL
5. Access check → Show content or error
```

### Implementation

```typescript
// src/middleware.ts

export async function middleware(request: NextRequest) {
  const path = request.nextUrl.pathname;

  // Check if this is a content URL
  const contentMatch = path.match(/^\/t\/([^/]+)\/e\/([^/]+)/);

  if (contentMatch) {
    const session = await auth.getSession(request);

    if (!session) {
      // Store the full URL for redirect after login
      const returnUrl = request.nextUrl.pathname + request.nextUrl.search;
      const loginUrl = new URL('/login', request.url);
      loginUrl.searchParams.set('returnUrl', returnUrl);
      return NextResponse.redirect(loginUrl);
    }

    // Session exists, let the page handle authorization
    return NextResponse.next();
  }

  // ... rest of middleware
}
```

### Login Page with Return URL

```typescript
// src/app/(auth)/login/page.tsx

export default function LoginPage({
  searchParams,
}: {
  searchParams: { returnUrl?: string };
}) {
  const returnUrl = searchParams.returnUrl || '/dashboard';

  return (
    <div className="flex min-h-screen items-center justify-center">
      <div className="w-full max-w-md space-y-8 p-8">
        {searchParams.returnUrl && (
          <Alert>
            <AlertDescription>
              Sign in to access the requested content
            </AlertDescription>
          </Alert>
        )}

        <LoginForm callbackUrl={returnUrl} />
      </div>
    </div>
  );
}
```

## Authorization Flow

After authentication, verify access:

```typescript
// src/app/(dashboard)/t/[tenantSlug]/e/[envSlug]/content/pages/[pageType]/[pageSlug]/page.tsx

export default async function PageEditor({
  params,
}: {
  params: {
    tenantSlug: string;
    envSlug: string;
    pageType: string;
    pageSlug: string;
  };
}) {
  const session = await requireAuth();

  // 1. Verify tenant access
  const tenant = await prisma.tenant.findUnique({
    where: { slug: params.tenantSlug },
  });

  if (!tenant) {
    return <NotFoundPage message="Tenant not found" />;
  }

  const membership = await prisma.tenantMember.findUnique({
    where: {
      userId_tenantId: {
        userId: session.user.id,
        tenantId: tenant.id,
      },
    },
  });

  if (!membership && !session.user.isSuperAdmin) {
    return <AccessDeniedPage
      message="You don't have access to this tenant"
      action="Request access from the tenant owner"
    />;
  }

  // 2. Verify environment access
  const environment = await prisma.environment.findFirst({
    where: {
      tenantId: tenant.id,
      slug: params.envSlug,
    },
  });

  if (!environment) {
    return <NotFoundPage message="Environment not found" />;
  }

  // 3. Get effective role for this environment
  const role = await getEffectiveRole(session.user.id, tenant.id, environment.id);

  if (!role) {
    return <AccessDeniedPage
      message="You don't have access to this environment"
    />;
  }

  // 4. Set session context (switch to this tenant/environment)
  await updateSessionContext(session.id, tenant.id, environment.id);

  // 5. Fetch and display content
  const page = await cmsApi.getPage(params.pageType, params.pageSlug, {
    tenantId: tenant.id,
    environmentId: environment.id,
  });

  if (!page) {
    return <NotFoundPage message="Page not found" />;
  }

  // 6. Check write permission if needed
  const canEdit = ['OWNER', 'ADMIN', 'EDITOR'].includes(role);

  return (
    <PageEditorProvider page={page} canEdit={canEdit}>
      <PageEditor readOnly={!canEdit} />
    </PageEditorProvider>
  );
}
```

## Access Denied Page

```typescript
// src/components/errors/access-denied-page.tsx

interface AccessDeniedPageProps {
  message: string;
  action?: string;
  showRequestAccess?: boolean;
}

export function AccessDeniedPage({
  message,
  action,
  showRequestAccess = true
}: AccessDeniedPageProps) {
  return (
    <div className="flex min-h-screen items-center justify-center">
      <div className="text-center space-y-4">
        <div className="flex justify-center">
          <ShieldX className="h-16 w-16 text-red-500" />
        </div>
        <h1 className="text-2xl font-bold">Access Denied</h1>
        <p className="text-muted-foreground max-w-md">{message}</p>
        {action && (
          <p className="text-sm text-muted-foreground">{action}</p>
        )}
        <div className="flex gap-4 justify-center">
          <Button variant="outline" asChild>
            <Link href="/dashboard">Go to Dashboard</Link>
          </Button>
          {showRequestAccess && (
            <Button>Request Access</Button>
          )}
        </div>
      </div>
    </div>
  );
}
```

## Copy Link Feature

### In Content Editor

```typescript
// src/components/content/content-actions.tsx

export function ContentActions({
  tenantSlug,
  envSlug,
  contentType,
  contentId
}: Props) {
  const pathname = usePathname();

  async function copyLink() {
    const url = `${window.location.origin}${pathname}`;
    await navigator.clipboard.writeText(url);
    toast.success('Link copied to clipboard');
  }

  async function copyShortLink() {
    // Generate short link via API
    const { shortCode } = await createShortLink(pathname);
    const url = `${window.location.origin}/go/${shortCode}`;
    await navigator.clipboard.writeText(url);
    toast.success('Short link copied to clipboard');
  }

  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button variant="ghost" size="icon">
          <Share2 className="h-4 w-4" />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end">
        <DropdownMenuItem onClick={copyLink}>
          <Link2 className="mr-2 h-4 w-4" />
          Copy Link
        </DropdownMenuItem>
        <DropdownMenuItem onClick={copyShortLink}>
          <Sparkles className="mr-2 h-4 w-4" />
          Copy Short Link
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
```

## Short Link Service

```typescript
// src/services/short-link.service.ts

interface ShortLink {
  code: string;
  targetUrl: string;
  createdAt: Date;
  expiresAt?: Date;
}

export class ShortLinkService {
  async create(targetUrl: string, expiresInDays?: number): Promise<ShortLink> {
    const code = generateShortCode(8); // e.g., "abc12xyz"

    const shortLink = await prisma.shortLink.create({
      data: {
        code,
        targetUrl,
        expiresAt: expiresInDays
          ? addDays(new Date(), expiresInDays)
          : null,
      },
    });

    return shortLink;
  }

  async resolve(code: string): Promise<string | null> {
    const shortLink = await prisma.shortLink.findUnique({
      where: { code },
    });

    if (!shortLink) return null;
    if (shortLink.expiresAt && shortLink.expiresAt < new Date()) return null;

    // Track usage (optional)
    await prisma.shortLink.update({
      where: { code },
      data: {
        usageCount: { increment: 1 },
        lastUsedAt: new Date(),
      },
    });

    return shortLink.targetUrl;
  }
}
```

### Short Link Redirect

```typescript
// src/app/go/[code]/route.ts

export async function GET(
  request: Request,
  { params }: { params: { code: string } }
) {
  const targetUrl = await shortLinkService.resolve(params.code);

  if (!targetUrl) {
    return NextResponse.redirect(new URL('/link-not-found', request.url));
  }

  return NextResponse.redirect(new URL(targetUrl, request.url));
}
```

## Breadcrumb Navigation

Show context in the URL hierarchy:

```typescript
// src/components/layout/breadcrumbs.tsx

export function Breadcrumbs() {
  const params = useParams();
  const { tenantSlug, envSlug, pageType, pageSlug } = params;

  return (
    <nav className="flex items-center gap-2 text-sm text-muted-foreground">
      <Link href="/dashboard" className="hover:text-foreground">
        Dashboard
      </Link>
      <ChevronRight className="h-4 w-4" />
      <Link href={`/t/${tenantSlug}`} className="hover:text-foreground">
        {tenantName}
      </Link>
      <ChevronRight className="h-4 w-4" />
      <span className="flex items-center gap-1">
        <EnvironmentDot type={envType} />
        {envName}
      </span>
      <ChevronRight className="h-4 w-4" />
      <Link
        href={`/t/${tenantSlug}/e/${envSlug}/content/pages`}
        className="hover:text-foreground"
      >
        Pages
      </Link>
      {pageType && pageType !== '*' && (
        <>
          <ChevronRight className="h-4 w-4" />
          <Link
            href={`/t/${tenantSlug}/e/${envSlug}/content/pages/${pageType}`}
            className="hover:text-foreground"
          >
            {pageTypeName}
          </Link>
        </>
      )}
      {pageSlug && (
        <>
          <ChevronRight className="h-4 w-4" />
          <span className="text-foreground font-medium">{pageTitle}</span>
        </>
      )}
    </nav>
  );
}
```

## Database Schema

```prisma
model ShortLink {
  id          String    @id @default(cuid())
  code        String    @unique
  targetUrl   String
  createdById String?
  usageCount  Int       @default(0)
  lastUsedAt  DateTime?
  expiresAt   DateTime?
  createdAt   DateTime  @default(now())

  @@index([code])
  @@index([expiresAt])
}
```

## Deliverables

1. URL routing structure for all content types
2. Authentication redirect with return URL
3. Authorization checks at page level
4. Access denied page component
5. Copy link functionality
6. Short link service and redirect
7. Breadcrumb navigation
8. Session context auto-switching

## Acceptance Criteria

- [ ] All content items have stable, bookmarkable URLs
- [ ] URLs include tenant and environment context
- [ ] Unauthenticated users redirect to login with return URL
- [ ] After login, users return to original URL
- [ ] Access denied shown for unauthorized users
- [ ] Session context switches to match URL
- [ ] Copy link button on all content items
- [ ] Short links work and track usage
- [ ] Breadcrumbs show navigation hierarchy
- [ ] Super admin can access any content URL
