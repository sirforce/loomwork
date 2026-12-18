/**
 * Known default / placeholder secrets. In production the Admin UI refuses to start when a
 * secret equals one of these, unless ALLOW_INSECURE_DEFAULT_SECRETS=true (local compose).
 * Checked at server start (instrumentation.ts), never at `next build`, so CI build-only values stay fine.
 */

export const KNOWN_INSECURE_SECRETS: Readonly<Record<string, readonly string[]>> = {
  BETTER_AUTH_SECRET: [
    'loomwork-local-insecure-better-auth-secret',
    'your-secret-key-here-generate-with-openssl',
    'ci-build-only-secret-not-used-at-runtime',
  ],
  KEY_ENCRYPTION_SECRET: [
    'loomwork-local-insecure-key-encryption-secret',
  ],
  PROVISIONING_SECRET: [
    'loomwork-local-insecure-provisioning-secret',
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
  insecure: string[];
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

  check('BETTER_AUTH_SECRET', env.BETTER_AUTH_SECRET, true);
  check('KEY_ENCRYPTION_SECRET', env.KEY_ENCRYPTION_SECRET, true);
  check('PROVISIONING_SECRET', env.PROVISIONING_SECRET, true);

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
