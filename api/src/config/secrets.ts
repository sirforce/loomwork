/**
 * Known default / placeholder secrets. In production the API refuses to start when a
 * secret equals one of these, unless ALLOW_INSECURE_DEFAULT_SECRETS=true (local compose).
 */

/** Zod / .env.example / compose / hard-coded development fallbacks for API secrets. */
export const KNOWN_INSECURE_SECRETS: Readonly<Record<string, readonly string[]>> = {
  JWT_SECRET: [
    'development-jwt-secret-change-in-production-32chars',
    'loomwork-local-insecure-jwt-secret-change-me',
    'your-super-secret-jwt-key-change-in-production',
    'change-me-in-production',
  ],
  PROVISIONING_SECRET: [
    'loomwork-local-insecure-provisioning-secret',
  ],
  COMMERCE_SECRET_KEY: [
    'loomwork-local-insecure-commerce-secret',
    'loomwork-development-only-commerce-secret-key',
  ],
  FORMS_TOKEN_SECRET: [
    'loomwork-forms-development-secret',
  ],
  IMAGEFLOW_SECURITY_KEY: [
    'your-security-key-for-production',
  ],
};

export function isKnownInsecureSecret(name: string, value: string | undefined | null): boolean {
  if (value === undefined || value === null) return false;
  const trimmed = value.trim();
  if (!trimmed) return false;
  const known = KNOWN_INSECURE_SECRETS[name];
  return known ? known.includes(trimmed) : false;
}

export interface SecretCheckResult {
  /** Secrets that are set to a known default (or missing when required) */
  insecure: string[];
  /** Loud warnings to log when ALLOW_INSECURE_DEFAULT_SECRETS=true */
  warnings: string[];
}

/**
 * Check production secrets. Throws when insecure and the allow flag is off.
 * When the flag is on, returns warnings for the caller to log.
 */
export function assertProductionSecrets(
  env: NodeJS.ProcessEnv | Record<string, string | undefined> = process.env
): SecretCheckResult {
  const allow = env.ALLOW_INSECURE_DEFAULT_SECRETS === 'true';
  const insecure: string[] = [];
  const warnings: string[] = [];

  const check = (name: string, value: string | undefined, required: boolean) => {
    if (!value || !value.trim()) {
      if (required) {
        insecure.push(name);
        warnings.push(`${name} is missing`);
      }
      return;
    }
    if (isKnownInsecureSecret(name, value)) {
      insecure.push(name);
      warnings.push(`${name} equals a known insecure default`);
    }
  };

  // JWT_SECRET: always refuse a default; when legacy auth is off it is unused for sessions
  // but forms HMAC may still fall back to it, and a silent default must never ship.
  check('JWT_SECRET', env.JWT_SECRET, true);
  check('PROVISIONING_SECRET', env.PROVISIONING_SECRET, true);
  check('COMMERCE_SECRET_KEY', env.COMMERCE_SECRET_KEY, true);
  // Optional: only bad when set to a placeholder
  check('FORMS_TOKEN_SECRET', env.FORMS_TOKEN_SECRET, false);
  check('IMAGEFLOW_SECURITY_KEY', env.IMAGEFLOW_SECURITY_KEY, false);
  // Forms HMAC falls back to JWT_SECRET then a hard-coded string (forms/tokens.ts, owned by B2).
  // When FORMS_TOKEN_SECRET is unset, JWT_SECRET must not be a default either (already checked).
  if (!env.FORMS_TOKEN_SECRET?.trim() && (!env.JWT_SECRET?.trim() || isKnownInsecureSecret('JWT_SECRET', env.JWT_SECRET))) {
    if (!insecure.includes('FORMS_TOKEN_SECRET')) {
      insecure.push('FORMS_TOKEN_SECRET');
      warnings.push(
        'FORMS_TOKEN_SECRET is unset and forms HMAC would fall back to JWT_SECRET or a hard-coded development string'
      );
    }
  }

  if (insecure.length === 0) {
    return { insecure, warnings: [] };
  }

  if (!allow) {
    throw new Error(
      `Refusing to start in production with insecure or missing secrets: ${insecure.join(', ')}. ` +
        `Set real values (openssl rand -hex 32) or, for local compose only, ALLOW_INSECURE_DEFAULT_SECRETS=true.`
    );
  }

  return { insecure, warnings };
}
