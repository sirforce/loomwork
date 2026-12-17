# 022 - Admin Authentication

## Dependencies
- 020-admin-ui-architecture
- 021-multi-tenant-schema

## Overview

Authentication for the Admin UI using BetterAuth. Supports Google OAuth and email/password credentials. Includes CLI command for bootstrapping the initial super admin.

## BetterAuth Setup

### Installation

```bash
pnpm add better-auth @better-auth/prisma
```

### Configuration

```typescript
// src/lib/auth.ts

import { betterAuth } from 'better-auth';
import { prismaAdapter } from '@better-auth/prisma';
import { prisma } from './db';

export const auth = betterAuth({
  database: prismaAdapter(prisma),

  // Email/Password
  emailAndPassword: {
    enabled: true,
    minPasswordLength: 12,
    requireEmailVerification: true,
  },

  // OAuth Providers
  socialProviders: {
    google: {
      clientId: process.env.GOOGLE_CLIENT_ID!,
      clientSecret: process.env.GOOGLE_CLIENT_SECRET!,
    },
  },

  // Session
  session: {
    expiresIn: 60 * 60 * 24 * 7, // 7 days
    updateAge: 60 * 60 * 24,     // Update session every 24 hours
    cookieCache: {
      enabled: true,
      maxAge: 60 * 5, // 5 minutes
    },
  },

  // Callbacks
  callbacks: {
    session: async ({ session, user }) => {
      // Fetch user's tenant memberships
      const memberships = await prisma.tenantMember.findMany({
        where: { userId: user.id },
        include: { tenant: true },
      });

      // Get active tenant/environment from session
      const sessionData = await prisma.session.findUnique({
        where: { id: session.id },
        include: {
          tenant: true,
          environment: true,
        },
      });

      return {
        ...session,
        user: {
          ...session.user,
          isSuperAdmin: user.isSuperAdmin,
        },
        memberships: memberships.map(m => ({
          tenantId: m.tenant.id,
          tenantName: m.tenant.name,
          tenantSlug: m.tenant.slug,
          role: m.role,
        })),
        activeTenant: sessionData?.tenant ? {
          id: sessionData.tenant.id,
          name: sessionData.tenant.name,
          slug: sessionData.tenant.slug,
        } : null,
        activeEnvironment: sessionData?.environment ? {
          id: sessionData.environment.id,
          name: sessionData.environment.name,
          type: sessionData.environment.type,
        } : null,
      };
    },
  },

  // Advanced
  advanced: {
    generateId: () => createId(), // cuid2
  },
});

export type Session = typeof auth.$Infer.Session;
```

### API Route Handler

```typescript
// src/app/api/auth/[...betterauth]/route.ts

import { auth } from '@/lib/auth';

export const { GET, POST } = auth.handler;
```

### Client Hook

```typescript
// src/lib/auth-client.ts

import { createAuthClient } from 'better-auth/react';

export const authClient = createAuthClient({
  baseURL: process.env.NEXT_PUBLIC_APP_URL,
});

export const {
  signIn,
  signUp,
  signOut,
  useSession,
  getSession,
} = authClient;
```

## Authentication Pages

### Login Page

```typescript
// src/app/(auth)/login/page.tsx

'use client';

import { signIn } from '@/lib/auth-client';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { useState } from 'react';

export default function LoginPage() {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);

  async function handleEmailLogin(e: React.FormEvent) {
    e.preventDefault();
    setLoading(true);
    setError('');

    const result = await signIn.email({
      email,
      password,
      callbackURL: '/dashboard',
    });

    if (result.error) {
      setError(result.error.message);
    }
    setLoading(false);
  }

  async function handleGoogleLogin() {
    await signIn.social({
      provider: 'google',
      callbackURL: '/dashboard',
    });
  }

  return (
    <div className="flex min-h-screen items-center justify-center">
      <div className="w-full max-w-md space-y-8 p-8">
        <div className="text-center">
          <h1 className="text-2xl font-bold">Sign in to CMS</h1>
          <p className="text-muted-foreground mt-2">
            Manage your content
          </p>
        </div>

        <Button
          variant="outline"
          className="w-full"
          onClick={handleGoogleLogin}
        >
          <GoogleIcon className="mr-2 h-4 w-4" />
          Continue with Google
        </Button>

        <div className="relative">
          <div className="absolute inset-0 flex items-center">
            <span className="w-full border-t" />
          </div>
          <div className="relative flex justify-center text-xs uppercase">
            <span className="bg-background px-2 text-muted-foreground">
              Or continue with
            </span>
          </div>
        </div>

        <form onSubmit={handleEmailLogin} className="space-y-4">
          <Input
            type="email"
            placeholder="Email"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            required
          />
          <Input
            type="password"
            placeholder="Password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            required
          />
          {error && (
            <p className="text-sm text-destructive">{error}</p>
          )}
          <Button type="submit" className="w-full" disabled={loading}>
            {loading ? 'Signing in...' : 'Sign in'}
          </Button>
        </form>

        <p className="text-center text-sm text-muted-foreground">
          <a href="/forgot-password" className="hover:underline">
            Forgot password?
          </a>
        </p>
      </div>
    </div>
  );
}
```

### Forgot Password Flow

Uses Resend for password reset emails:

```typescript
// src/lib/auth.ts (additional config)

export const auth = betterAuth({
  // ...previous config

  emailAndPassword: {
    enabled: true,
    sendResetPassword: async ({ user, url }) => {
      await resend.emails.send({
        from: 'CMS <noreply@yourcms.com>',
        to: user.email,
        subject: 'Reset your password',
        react: PasswordResetEmail({ url, name: user.name }),
      });
    },
    sendVerificationEmail: async ({ user, url }) => {
      await resend.emails.send({
        from: 'CMS <noreply@yourcms.com>',
        to: user.email,
        subject: 'Verify your email',
        react: VerificationEmail({ url, name: user.name }),
      });
    },
  },
});
```

## Super Admin Bootstrap CLI

### CLI Script

```typescript
// scripts/create-admin.ts

import { PrismaClient } from '@prisma/client';
import { hash } from 'bcryptjs';
import { createInterface } from 'readline';

const prisma = new PrismaClient();

async function prompt(question: string): Promise<string> {
  const rl = createInterface({
    input: process.stdin,
    output: process.stdout,
  });

  return new Promise((resolve) => {
    rl.question(question, (answer) => {
      rl.close();
      resolve(answer);
    });
  });
}

async function main() {
  console.log('🔧 CMS Super Admin Setup\n');

  // Check if super admin exists
  const existingAdmin = await prisma.user.findFirst({
    where: { isSuperAdmin: true },
  });

  if (existingAdmin) {
    console.log('⚠️  A super admin already exists:', existingAdmin.email);
    const proceed = await prompt('Create another? (y/N): ');
    if (proceed.toLowerCase() !== 'y') {
      process.exit(0);
    }
  }

  // Collect input
  const email = await prompt('Email: ');
  const name = await prompt('Name: ');
  const password = await prompt('Password (min 12 chars): ');

  // Validate
  if (!email.includes('@')) {
    console.error('❌ Invalid email');
    process.exit(1);
  }
  if (password.length < 12) {
    console.error('❌ Password must be at least 12 characters');
    process.exit(1);
  }

  // Check if email exists
  const existingUser = await prisma.user.findUnique({
    where: { email },
  });

  if (existingUser) {
    // Upgrade to super admin
    await prisma.user.update({
      where: { email },
      data: { isSuperAdmin: true },
    });
    console.log(`✅ Upgraded ${email} to super admin`);
  } else {
    // Create new user
    const passwordHash = await hash(password, 12);

    await prisma.user.create({
      data: {
        email,
        name,
        passwordHash,
        isSuperAdmin: true,
        emailVerified: new Date(), // Skip verification for CLI-created admin
      },
    });
    console.log(`✅ Created super admin: ${email}`);
  }

  console.log('\n🎉 You can now log in at /login');
}

main()
  .catch(console.error)
  .finally(() => prisma.$disconnect());
```

### Package.json Script

```json
{
  "scripts": {
    "admin:create": "tsx scripts/create-admin.ts"
  }
}
```

### Usage

```bash
pnpm admin:create
```

Output:
```
🔧 CMS Super Admin Setup

Email: admin@example.com
Name: Admin User
Password (min 12 chars): ************

✅ Created super admin: admin@example.com

🎉 You can now log in at /login
```

## Route Protection

### Middleware

```typescript
// src/middleware.ts

import { NextResponse } from 'next/server';
import type { NextRequest } from 'next/server';
import { auth } from '@/lib/auth';

export async function middleware(request: NextRequest) {
  const session = await auth.getSession(request);
  const path = request.nextUrl.pathname;

  // Public paths
  const publicPaths = ['/login', '/register', '/forgot-password', '/reset-password'];
  if (publicPaths.some(p => path.startsWith(p))) {
    if (session) {
      return NextResponse.redirect(new URL('/dashboard', request.url));
    }
    return NextResponse.next();
  }

  // Protected paths - require authentication
  if (!session) {
    return NextResponse.redirect(new URL('/login', request.url));
  }

  // Super admin paths
  if (path.startsWith('/admin')) {
    if (!session.user.isSuperAdmin) {
      return NextResponse.redirect(new URL('/dashboard', request.url));
    }
  }

  // Tenant-scoped paths - require active tenant
  const tenantPaths = ['/content', '/media', '/schemas', '/settings'];
  if (tenantPaths.some(p => path.startsWith(p))) {
    if (!session.activeTenant) {
      return NextResponse.redirect(new URL('/select-tenant', request.url));
    }
  }

  return NextResponse.next();
}

export const config = {
  matcher: ['/((?!api|_next/static|_next/image|favicon.ico).*)'],
};
```

### Server Component Auth Check

```typescript
// src/lib/auth-server.ts

import { headers } from 'next/headers';
import { auth } from './auth';
import { redirect } from 'next/navigation';

export async function requireAuth() {
  const session = await auth.getSession({
    headers: headers(),
  });

  if (!session) {
    redirect('/login');
  }

  return session;
}

export async function requireSuperAdmin() {
  const session = await requireAuth();

  if (!session.user.isSuperAdmin) {
    redirect('/dashboard');
  }

  return session;
}

export async function requireTenant() {
  const session = await requireAuth();

  if (!session.activeTenant) {
    redirect('/select-tenant');
  }

  return session;
}
```

## Session Context Management

### Switch Tenant

```typescript
// src/app/api/session/tenant/route.ts

import { auth } from '@/lib/auth';
import { prisma } from '@/lib/db';
import { NextResponse } from 'next/server';

export async function POST(request: Request) {
  const session = await auth.getSession(request);
  if (!session) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  const { tenantId } = await request.json();

  // Verify user has access to tenant
  const membership = await prisma.tenantMember.findUnique({
    where: {
      userId_tenantId: {
        userId: session.user.id,
        tenantId,
      },
    },
    include: {
      tenant: {
        include: {
          environments: {
            where: { isDefault: true },
          },
        },
      },
    },
  });

  if (!membership) {
    return NextResponse.json({ error: 'Access denied' }, { status: 403 });
  }

  // Update session with new tenant and default environment
  const defaultEnv = membership.tenant.environments[0];

  await prisma.session.update({
    where: { id: session.id },
    data: {
      activeTenantId: tenantId,
      activeEnvironmentId: defaultEnv?.id,
    },
  });

  return NextResponse.json({
    tenant: membership.tenant,
    environment: defaultEnv,
  });
}
```

### Switch Environment

```typescript
// src/app/api/session/environment/route.ts

export async function POST(request: Request) {
  const session = await auth.getSession(request);
  if (!session || !session.activeTenant) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  const { environmentId } = await request.json();

  // Verify environment belongs to active tenant
  const environment = await prisma.environment.findFirst({
    where: {
      id: environmentId,
      tenantId: session.activeTenant.id,
    },
  });

  if (!environment) {
    return NextResponse.json({ error: 'Invalid environment' }, { status: 400 });
  }

  // Update session
  await prisma.session.update({
    where: { id: session.id },
    data: { activeEnvironmentId: environmentId },
  });

  return NextResponse.json({ environment });
}
```

## Deliverables

1. BetterAuth configuration
2. Login/register/forgot-password pages
3. Google OAuth setup
4. CLI script for super admin creation
5. Route protection middleware
6. Session context management (tenant/env switching)
7. Server-side auth helpers
8. Email templates (Resend)

## Acceptance Criteria

- [ ] Users can sign in with Google
- [ ] Users can sign in with email/password
- [ ] Password reset flow works via email
- [ ] Email verification works
- [ ] CLI creates super admin successfully
- [ ] CLI upgrades existing user to super admin
- [ ] Protected routes redirect to login
- [ ] Super admin routes require super admin flag
- [ ] Tenant-scoped routes require active tenant
- [ ] Tenant/environment switching updates session
- [ ] Session includes membership and role info
