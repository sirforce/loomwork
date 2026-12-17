import { siteConfig } from '@/lib/loomwork/analytics';

/**
 * Public, run-time configuration for the browser: which analytics providers are on (and their public ids) and the
 * Turnstile site key. Read from the environment on each request, so one build works in every environment.
 */
export const dynamic = 'force-dynamic';

export function GET() {
  return Response.json(siteConfig(process.env), { headers: { 'Cache-Control': 'public, max-age=300' } });
}
