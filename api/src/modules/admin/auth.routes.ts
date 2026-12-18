import type { FastifyInstance, FastifyRequest, FastifyReply } from 'fastify';
import { z } from 'zod';
import { prisma } from '../../shared/database/client.js';
import { hashPassword, verifyPassword, validatePasswordStrength, PASSWORD_MIN_LENGTH } from '../../shared/auth/password.js';
import { jwtAuth, createJwtPayload, JWT_EXPIRES_IN } from '../../shared/middleware/jwt-auth.js';
import { ApiError } from '../../shared/errors/api-error.js';

// Validation schemas
const loginSchema = z.object({
  email: z.string().email(),
  password: z.string().min(1),
});

const changePasswordSchema = z.object({
  currentPassword: z.string().min(1),
  newPassword: z.string().min(PASSWORD_MIN_LENGTH),
});

/** Per-email and per-IP login attempts: at most 10 per 15 minutes each. */
const LOGIN_WINDOW_MS = 15 * 60 * 1000;
const LOGIN_MAX = 10;
const loginAttempts = new Map<string, { count: number; resetAt: number }>();

/** bcrypt hash of a random string; used so unknown emails take the same time as known ones. */
let dummyPasswordHash: string | null = null;
async function getDummyHash(): Promise<string> {
  if (!dummyPasswordHash) dummyPasswordHash = await hashPassword('not-a-real-password-for-timing');
  return dummyPasswordHash;
}

function takeLoginSlot(key: string): boolean {
  const now = Date.now();
  const entry = loginAttempts.get(key);
  if (!entry || entry.resetAt <= now) {
    loginAttempts.set(key, { count: 1, resetAt: now + LOGIN_WINDOW_MS });
    return true;
  }
  if (entry.count >= LOGIN_MAX) return false;
  entry.count += 1;
  return true;
}

/** Clear login attempt counters (tests). */
export function resetLoginAttempts(): void {
  loginAttempts.clear();
}

export async function adminAuthRoutes(fastify: FastifyInstance): Promise<void> {
  /**
   * POST /v2/admin/auth/login
   * Login and receive JWT
   */
  fastify.post('/login', {
    schema: {
      tags: ['Admin Auth'],
      summary: 'Login to admin dashboard',
      body: {
        type: 'object',
        required: ['email', 'password'],
        properties: {
          email: { type: 'string', format: 'email' },
          password: { type: 'string' },
        },
      },
      response: {
        200: {
          type: 'object',
          properties: {
            token: { type: 'string' },
            user: {
              type: 'object',
              properties: {
                id: { type: 'string' },
                email: { type: 'string' },
                name: { type: 'string' },
                role: { type: 'string' },
                organizationId: { type: 'string' },
              },
            },
          },
        },
      },
    },
  }, async (request: FastifyRequest, _reply: FastifyReply) => {
    const validation = loginSchema.safeParse(request.body);
    if (!validation.success) {
      throw ApiError.badRequest('Invalid request body', {
        errors: validation.error.flatten().fieldErrors,
      });
    }

    const { email, password } = validation.data;
    const emailKey = `email:${email.toLowerCase()}`;
    const ipKey = `ip:${request.ip}`;
    if (!takeLoginSlot(emailKey) || !takeLoginSlot(ipKey)) {
      throw ApiError.rateLimited(Math.ceil(LOGIN_WINDOW_MS / 1000));
    }

    // Find user by email
    const user = await prisma.user.findUnique({
      where: { email },
    });

    // Always run a bcrypt compare so unknown emails take the same time as known ones
    const hash = user?.password ?? (await getDummyHash());
    const isValidPassword = await verifyPassword(password, hash);
    if (!user || !isValidPassword) {
      throw ApiError.unauthorized('Invalid email or password');
    }

    // Check if user is active
    if (!user.isActive) {
      throw ApiError.unauthorized('Account has been deactivated');
    }

    // Create JWT
    const payload = createJwtPayload(user.id, user.organizationId, user.role);
    const token = fastify.jwt.sign(payload, { expiresIn: JWT_EXPIRES_IN });

    return {
      token,
      user: {
        id: user.id,
        email: user.email,
        name: user.name,
        role: user.role,
        organizationId: user.organizationId,
      },
    };
  });

  /**
   * GET /v2/admin/auth/me
   * Get current authenticated user
   */
  fastify.get('/me', {
    preHandler: jwtAuth(),
    schema: {
      tags: ['Admin Auth'],
      summary: 'Get current user',
      security: [{ bearerAuth: [] }],
      response: {
        200: {
          type: 'object',
          properties: {
            user: {
              type: 'object',
              properties: {
                id: { type: 'string' },
                email: { type: 'string' },
                name: { type: 'string' },
                role: { type: 'string' },
                organizationId: { type: 'string' },
                organization: {
                  type: 'object',
                  properties: {
                    id: { type: 'string' },
                    name: { type: 'string' },
                    slug: { type: 'string' },
                  },
                },
              },
            },
          },
        },
      },
    },
  }, async (request: FastifyRequest, _reply: FastifyReply) => {
    const userId = request.user!.id;

    const user = await prisma.user.findUnique({
      where: { id: userId },
      include: { organization: true },
    });

    if (!user) {
      throw ApiError.notFound('User');
    }

    return {
      user: {
        id: user.id,
        email: user.email,
        name: user.name,
        role: user.role,
        organizationId: user.organizationId,
        organization: user.organization ? {
          id: user.organization.id,
          name: user.organization.name,
          slug: user.organization.slug,
        } : null,
      },
    };
  });

  /**
   * POST /v2/admin/auth/password
   * Change password
   */
  fastify.post('/password', {
    preHandler: jwtAuth(),
    schema: {
      tags: ['Admin Auth'],
      summary: 'Change password',
      security: [{ bearerAuth: [] }],
      body: {
        type: 'object',
        required: ['currentPassword', 'newPassword'],
        properties: {
          currentPassword: { type: 'string' },
          newPassword: { type: 'string', minLength: PASSWORD_MIN_LENGTH },
        },
      },
      response: {
        200: {
          type: 'object',
          properties: {
            message: { type: 'string' },
          },
        },
      },
    },
  }, async (request: FastifyRequest, _reply: FastifyReply) => {
    const validation = changePasswordSchema.safeParse(request.body);
    if (!validation.success) {
      throw ApiError.badRequest('Invalid request body', {
        errors: validation.error.flatten().fieldErrors,
      });
    }

    const { currentPassword, newPassword } = validation.data;
    const userId = request.user!.id;

    // Validate new password strength
    const passwordValidation = validatePasswordStrength(newPassword);
    if (!passwordValidation.valid) {
      throw ApiError.badRequest('Password does not meet requirements', {
        errors: passwordValidation.errors,
      });
    }

    // Get current user
    const user = await prisma.user.findUnique({
      where: { id: userId },
    });

    if (!user) {
      throw ApiError.notFound('User');
    }

    // Verify current password
    const isValidPassword = await verifyPassword(currentPassword, user.password);
    if (!isValidPassword) {
      throw ApiError.unauthorized('Current password is incorrect');
    }

    // Hash and update new password
    const newPasswordHash = await hashPassword(newPassword);
    await prisma.user.update({
      where: { id: userId },
      data: { password: newPasswordHash },
    });

    return {
      message: 'Password changed successfully',
    };
  });

  /**
   * POST /v2/admin/auth/logout
   * Logout (client-side token removal, optional server-side blacklist)
   */
  fastify.post('/logout', {
    preHandler: jwtAuth(),
    schema: {
      tags: ['Admin Auth'],
      summary: 'Logout',
      security: [{ bearerAuth: [] }],
      response: {
        200: {
          type: 'object',
          properties: {
            message: { type: 'string' },
          },
        },
      },
    },
  }, async (_request: FastifyRequest, _reply: FastifyReply) => {
    // Note: For stateless JWT, logout is handled client-side by removing the token
    // Optional: Implement token blacklist in Redis for immediate invalidation
    return {
      message: 'Logged out successfully',
    };
  });

}
