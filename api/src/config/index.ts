import { loadEnv, type Env } from './env.js';
import { assertProductionSecrets } from './secrets.js';

export * from './env.js';
export * from './constants.js';
export * from './secrets.js';

export interface Config {
  env: Env;
  isDevelopment: boolean;
  isProduction: boolean;
  isTest: boolean;
  server: {
    port: number;
    host: string;
  };
  database: {
    url: string;
    adminUrl: string | undefined;
  };
  redis: {
    url: string;
  };
  storage: {
    r2AccountId: string | undefined;
    r2AccessKeyId: string | undefined;
    r2SecretAccessKey: string | undefined;
    r2BucketName: string;
    r2PublicUrl: string | undefined;
  };
  imageflow: {
    url: string;
    securityKey: string | undefined;
    allowUnsigned: boolean;
  };
  cors: {
    origins: string[];
  };
  rateLimit: {
    max: number;
    windowMs: number;
  };
  logging: {
    level: string;
  };
  jwt: {
    secret: string;
  };
  legacyAdminAuth: boolean;
  metricsToken: string | undefined;
}

let cachedConfig: Config | null = null;
let secretsWarned = false;

export function getConfig(): Config {
  if (cachedConfig) {
    return cachedConfig;
  }

  const env = loadEnv();

  // Production: refuse known defaults unless ALLOW_INSECURE_DEFAULT_SECRETS=true.
  // Tests (NODE_ENV=test) skip the guard so unit tests do not need the flag.
  if (env.NODE_ENV === 'production') {
    const { warnings } = assertProductionSecrets(process.env);
    if (warnings.length && !secretsWarned) {
      secretsWarned = true;
      for (const warning of warnings) {
        console.error(`[SECURITY] ALLOW_INSECURE_DEFAULT_SECRETS: ${warning}`);
      }
    }
  }

  cachedConfig = {
    env,
    isDevelopment: env.NODE_ENV === 'development',
    isProduction: env.NODE_ENV === 'production',
    isTest: env.NODE_ENV === 'test',
    server: {
      port: env.API_PORT,
      host: env.API_HOST,
    },
    database: {
      url: env.DATABASE_URL,
      adminUrl: env.ADMIN_DATABASE_URL,
    },
    redis: {
      url: env.REDIS_URL,
    },
    storage: {
      r2AccountId: env.R2_ACCOUNT_ID,
      r2AccessKeyId: env.R2_ACCESS_KEY_ID,
      r2SecretAccessKey: env.R2_SECRET_ACCESS_KEY,
      r2BucketName: env.R2_BUCKET_NAME,
      r2PublicUrl: env.R2_PUBLIC_URL,
    },
    imageflow: {
      url: env.IMAGEFLOW_URL,
      securityKey: env.IMAGEFLOW_SECURITY_KEY,
      allowUnsigned: env.IMAGEFLOW_ALLOW_UNSIGNED,
    },
    cors: {
      origins: env.CORS_ORIGINS,
    },
    rateLimit: {
      max: env.RATE_LIMIT_MAX,
      windowMs: env.RATE_LIMIT_WINDOW_MS,
    },
    logging: {
      level: env.LOG_LEVEL,
    },
    jwt: {
      secret: env.JWT_SECRET,
    },
    legacyAdminAuth: env.LEGACY_ADMIN_AUTH,
    metricsToken: env.METRICS_TOKEN,
  };

  return cachedConfig;
}

export function resetConfigCache(): void {
  cachedConfig = null;
}
