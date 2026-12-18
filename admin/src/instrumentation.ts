/**
 * Runs once when the Next.js Node server starts (not during `next build`).
 * Production refuses known default secrets unless ALLOW_INSECURE_DEFAULT_SECRETS=true.
 */
export async function register() {
  if (process.env.NEXT_RUNTIME !== 'nodejs') return;
  if (process.env.NODE_ENV !== 'production') return;

  const { assertProductionSecrets } = await import('./lib/secrets');
  const result = assertProductionSecrets();
  for (const warning of result.warnings) {
    console.error(`[SECURITY] ALLOW_INSECURE_DEFAULT_SECRETS: ${warning}`);
  }
}
