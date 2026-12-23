import { z } from 'zod';
import { isKnownInsecureSecret } from './secrets.js';

const booleanFlag = (defaultValue: boolean) =>
  z
    .string()
    .optional()
    .transform((val) => {
      if (val === undefined || val === '') return defaultValue;
      return val === 'true' || val === '1';
    });

export const envSchema = z.object({
  // Server
  API_PORT: z.coerce.number().int().positive().default(3800),
  API_HOST: z.string().default('0.0.0.0'),
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  LOG_LEVEL: z.enum(['trace', 'debug', 'info', 'warn', 'error', 'fatal']).default('info'),

  // Database
  DATABASE_URL: z.string().url(),
  ADMIN_DATABASE_URL: z.string().url().optional(),

  // Redis
  REDIS_URL: z.string().default('redis://localhost:6379'),

  // JWT: no zod default. Production refuses known defaults (see secrets.ts).
  // Outside production an empty value becomes a development-only secret so local tests work.
  JWT_SECRET: z.string().min(32).optional(),

  // Legacy /v2/admin/auth JWT sessions (login, users, tokens, organization, locales, authors).
  // Off by default: the Admin UI uses BetterAuth and environment API keys.
  LEGACY_ADMIN_AUTH: booleanFlag(false),

  // When true in production, allow known insecure secrets but log a loud warning.
  ALLOW_INSECURE_DEFAULT_SECRETS: booleanFlag(false),

  // When set, /metrics requires Authorization: Bearer <token>. In production with no token, /metrics is 404.
  METRICS_TOKEN: z.string().min(16).optional(),

  // Cloudflare R2 Storage
  R2_ACCOUNT_ID: z.string().optional(),
  R2_ACCESS_KEY_ID: z.string().optional(),
  R2_SECRET_ACCESS_KEY: z.string().optional(),
  R2_BUCKET_NAME: z.string().default('cms-media'),
  R2_PUBLIC_URL: z.string().optional(),

  // Nightly backups to a private S3-compatible bucket (spec 058 §5); separate from media storage
  BACKUP_S3_ENDPOINT: z.string().url().optional(),
  BACKUP_S3_BUCKET: z.string().optional(),
  BACKUP_S3_ACCESS_KEY_ID: z.string().optional(),
  BACKUP_S3_SECRET_ACCESS_KEY: z.string().optional(),
  BACKUP_S3_REGION: z.string().optional(),
  BACKUP_RETENTION_DAYS: z.coerce.number().int().positive().optional(),

  // Form uploads (spec 082): how long a file nothing uses is kept before the daily sweep removes it, and when
  // that sweep runs (a cron pattern, UTC)
  FORM_UPLOAD_GRACE_HOURS: z.coerce.number().int().min(1).default(24),
  FORM_UPLOAD_SWEEP_SCHEDULE: z.string().regex(/^(\S+\s+){4}\S+$/, 'Must be a cron pattern of five fields').default('40 4 * * *'),

  // Imageflow (image processing)
  IMAGEFLOW_URL: z.string().default('http://localhost:8080'),
  IMAGEFLOW_SECURITY_KEY: z.string().optional(),
  IMAGEFLOW_ALLOW_UNSIGNED: z.string().default('true').transform(val => val === 'true'),

  // CORS
  CORS_ORIGINS: z
    .string()
    .default('http://localhost:3801')
    .transform((val) => val.split(',').map((s) => s.trim())),

  // Rate Limiting
  RATE_LIMIT_MAX: z.coerce.number().int().positive().default(1000),
  RATE_LIMIT_WINDOW_MS: z.coerce.number().int().positive().default(60000),
});

export type Env = z.infer<typeof envSchema> & {
  JWT_SECRET: string;
  LEGACY_ADMIN_AUTH: boolean;
  ALLOW_INSECURE_DEFAULT_SECRETS: boolean;
  METRICS_TOKEN?: string | undefined;
};

const DEV_JWT_FALLBACK = 'development-jwt-secret-change-in-production-32chars';

let cachedEnv: Env | null = null;

/**
 * The environment without settings that are empty or blank: an empty setting is one that is not set. Compose
 * files pass optional settings as `${NAME:-}`, which is an empty string unless the person set a value, and an
 * empty string would otherwise fail a rule meant for real values (a minimum length, a URL).
 */
export function withoutEmpty(env: Record<string, string | undefined>): Record<string, string> {
  return Object.fromEntries(Object.entries(env).filter((e): e is [string, string] => typeof e[1] === 'string' && e[1].trim() !== ''));
}

export function loadEnv(): Env {
  if (cachedEnv) {
    return cachedEnv;
  }

  const result = envSchema.safeParse(withoutEmpty(process.env));

  if (!result.success) {
    const errors = result.error.flatten().fieldErrors;
    const errorMessages = Object.entries(errors)
      .map(([field, messages]) => `  ${field}: ${messages?.join(', ')}`)
      .join('\n');

    throw new Error(`Environment validation failed:\n${errorMessages}`);
  }

  const data = result.data;
  const jwtSecret = data.JWT_SECRET ?? (data.NODE_ENV === 'production' ? undefined : DEV_JWT_FALLBACK);

  if (!jwtSecret || jwtSecret.length < 32) {
    throw new Error(
      'JWT_SECRET is required (min 32 characters). Generate with: openssl rand -base64 32'
    );
  }

  // Legacy auth on: never accept a known default JWT secret, even outside production
  if (data.LEGACY_ADMIN_AUTH && isKnownInsecureSecret('JWT_SECRET', jwtSecret)) {
    throw new Error(
      'LEGACY_ADMIN_AUTH=true refuses a known default JWT_SECRET. Set a real secret (openssl rand -base64 32).'
    );
  }

  cachedEnv = {
    ...data,
    JWT_SECRET: jwtSecret,
  };
  return cachedEnv;
}

export function resetEnvCache(): void {
  cachedEnv = null;
}
