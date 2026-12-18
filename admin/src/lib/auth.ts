import { betterAuth } from 'better-auth';
import { prismaAdapter } from 'better-auth/adapters/prisma';
import { prisma } from './db';
import { APIError, createAuthMiddleware, getSessionFromCtx } from 'better-auth/api';
import { createRateLimiter, visitorAuthGuard, visitorMayCall } from './demo-visitor-auth';
import { audit } from './audit/audit-service';
import { authAuditEvent, accountLinkedEvent, requestContextFromHeaders, type AuthAuditEntry } from './audit/auth-events';
import { authEmailOptions } from './email/auth-emails';
import { refuseSignup, refuseUserCreate, emailSendingConfigured } from './signup-mode';
import { normalizeEmail } from './team';

/** Spec 056: write an auth event; never let auditing break sign-in. */
function recordAuthEvent(entry: AuthAuditEntry | null, headers: Headers | undefined): void {
  if (!entry) return;
  try {
    const { action, category, outcome, resourceType, resourceId, metadata, actorType, actorId, actorEmail } = entry;
    audit(
      { action, category, outcome, resourceType, resourceId, metadata },
      { actorType, actorId, actorEmail, ...requestContextFromHeaders(headers) }
    );
  } catch (error) {
    console.error('[audit] failed to record auth event', error);
  }
}

// Spec 058: demo visitor sign-ins per IP (default 10 per 10 minutes)
const visitorSignIns = createRateLimiter({
  max: Number(process.env.SHOWCASE_VISITOR_SIGNIN_LIMIT) || 10,
  windowMs: 10 * 60 * 1000,
});
const flagSelect = { id: true, isDemoVisitor: true } as const;

export const auth = betterAuth({
  database: prismaAdapter(prisma, {
    provider: 'postgresql',
  }),

  // Debugging hooks
  onAPIError: {
    onError: (error) => {
      console.error('[BetterAuth API Error]', error);
    },
  },

  // Email/Password authentication. Reset links are emailed (src/lib/email), never logged in production.
  emailAndPassword: {
    enabled: true,
    minPasswordLength: 12,
    // When Resend is configured, new sign-ups must verify before sign-in. Bootstrap marks the
    // super admin verified. Existing unverified accounts can still request a verification email.
    requireEmailVerification: emailSendingConfigured(),
    revokeSessionsOnPasswordReset: true,
    ...authEmailOptions.emailAndPassword,
  },

  // Email verification: sent on sign-up through the HTTP endpoint, and on request from the profile page
  emailVerification: authEmailOptions.emailVerification,

  // OAuth Providers
  socialProviders: {
    google: {
      clientId: process.env.GOOGLE_CLIENT_ID || '',
      clientSecret: process.env.GOOGLE_CLIENT_SECRET || '',
    },
  },

  // Do not implicitly link Google onto an existing password account. Linking while signed in
  // still works; Google must report a verified email that matches (BetterAuth's default for
  // non-trusted providers). New Google accounts still go through the invite check in hooks.
  account: {
    accountLinking: {
      enabled: true,
      disableImplicitLinking: true,
      trustedProviders: [],
    },
  },

  // Session configuration
  session: {
    expiresIn: 60 * 60 * 24 * 7, // 7 days
    updateAge: 60 * 60 * 24, // Update session every 24 hours
    cookieCache: {
      enabled: true,
      maxAge: 60 * 5, // 5 minutes
    },
  },

  // Additional user fields - must match schema exactly
  user: {
    additionalFields: {
      isSuperAdmin: {
        type: 'boolean',
        defaultValue: false,
        input: false,
      },
      isActive: {
        type: 'boolean',
        defaultValue: true,
        input: false,
      },
      // Spec 058: the read-only showcase visitor (shown the demo banner)
      isDemoVisitor: {
        type: 'boolean',
        defaultValue: false,
        input: false,
      },
      passwordHash: {
        type: 'string',
        required: false,
        input: false,
      },
      preferences: {
        type: 'string',
        defaultValue: '{}',
        input: false,
      },
    },
  },

  // Spec 056: audit sign-in, sign-out, passwords, verification and OAuth links
  hooks: {
    before: createAuthMiddleware(async (ctx) => {
      // Spec 058: the read-only demo visitor is rate-limited and may only call the allowlisted endpoints
      const sessionUser = visitorMayCall(ctx.path)
        ? undefined
        : (await getSessionFromCtx(ctx).catch(() => null))?.user.id;
      const refusal = await visitorAuthGuard(
        { path: ctx.path, body: ctx.body, headers: ctx.headers, userId: sessionUser },
        {
          findUserByEmail: (email) => prisma.user.findUnique({ where: { email }, select: flagSelect }),
          findUserById: (id) => prisma.user.findUnique({ where: { id }, select: flagSelect }),
          limiter: visitorSignIns,
        }
      );
      if (refusal) throw new APIError(refusal.status, { message: refusal.message });

      // Invite-only sign-up (email). Google first-time accounts are gated in databaseHooks.user.create.
      if (ctx.path === '/sign-up/email') {
        const email = normalizeEmail(String((ctx.body as { email?: unknown } | undefined)?.email ?? ''));
        const blocked = await refuseSignup(email || undefined, ctx.headers);
        if (blocked) throw new APIError(blocked.status, { message: blocked.message });
      }

      // Sign-out ends the session, so record it while the session still exists
      if (ctx.path !== '/sign-out') return;
      const session = await getSessionFromCtx(ctx).catch(() => null);
      recordAuthEvent(authAuditEvent({ path: ctx.path, session, returned: {} }), ctx.headers);
    }),
    after: createAuthMiddleware(async (ctx) => {
      if (ctx.path === '/sign-out') return;
      recordAuthEvent(
        authAuditEvent({
          path: ctx.path,
          params: ctx.params as Record<string, string | undefined> | undefined,
          body: ctx.body,
          returned: ctx.context.returned,
          newSession: ctx.context.newSession,
          session: ctx.context.session,
        }),
        ctx.headers
      );
    }),
  },
  databaseHooks: {
    user: {
      create: {
        before: async (user) => {
          // OAuth (and any other) account creation: invite mode needs a pending invite for the email.
          // Email sign-up is already checked in the before hook (including the bootstrap header).
          const email = normalizeEmail(user.email ?? '');
          const blocked = await refuseUserCreate(email || undefined);
          if (blocked) {
            throw new APIError(blocked.status, { message: blocked.message });
          }
          return { data: user };
        },
      },
    },
    account: {
      create: {
        after: async (account) => {
          recordAuthEvent(accountLinkedEvent({ userId: account.userId, providerId: account.providerId }), undefined);
        },
      },
    },
  },

  // Trusted origins for CORS
  trustedOrigins: [
    process.env.NEXT_PUBLIC_APP_URL || 'http://localhost:3801',
  ],
});

export type Session = typeof auth.$Infer.Session;
export type User = typeof auth.$Infer.Session.user;
