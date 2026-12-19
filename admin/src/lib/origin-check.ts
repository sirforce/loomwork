/**
 * Cross-origin guard for custom Admin API routes. BetterAuth already checks Origin on /api/auth/*.
 * SameSite=Lax alone still sends cookies from sibling subdomains of the same registrable domain.
 *
 * Behind a TLS-terminating proxy the server sees its internal address, so the Origin is also accepted when it
 * equals the configured public address (NEXT_PUBLIC_APP_URL, BETTER_AUTH_URL or ADMIN_PUBLIC_URL). Forwarded
 * headers are not consulted: a caller can send them.
 *
 * Mutating methods need a same-origin Origin (or Sec-Fetch-Site: same-origin / none for same-tab
 * navigations and non-browser clients), and a JSON Content-Type when a body is expected.
 */
const MUTATING = new Set(['POST', 'PUT', 'PATCH', 'DELETE']);

export function isAuthApiPath(pathname: string): boolean {
  return pathname === '/api/auth' || pathname.startsWith('/api/auth/');
}

type OriginEnv = Record<string, string | undefined>;

/** Origins of the Admin UI's configured public addresses. */
function publicOrigins(env: OriginEnv): string[] {
  const out: string[] = [];
  for (const value of [env.NEXT_PUBLIC_APP_URL, env.BETTER_AUTH_URL, env.ADMIN_PUBLIC_URL]) {
    if (!value) continue;
    try {
      out.push(new URL(value).origin);
    } catch {
      // not a URL: ignore
    }
  }
  return out;
}

/** Whether a mutating /api request (outside BetterAuth) may proceed. */
export function allowMutatingApiRequest(
  request: {
    method: string;
    nextUrl: { origin: string; pathname: string };
    headers: Headers;
  },
  env: OriginEnv = {
    NEXT_PUBLIC_APP_URL: process.env.NEXT_PUBLIC_APP_URL,
    BETTER_AUTH_URL: process.env.BETTER_AUTH_URL,
    ADMIN_PUBLIC_URL: process.env.ADMIN_PUBLIC_URL,
  },
  /** For the one route whose body is not JSON (a file sent as it is): the type it takes instead */
  bodyType: RegExp = /^(application\/json|multipart\/form-data)\b/i
): { ok: true } | { ok: false; status: number; error: string } {
  const method = request.method.toUpperCase();
  if (!MUTATING.has(method)) return { ok: true };
  if (!request.nextUrl.pathname.startsWith('/api/')) return { ok: true };
  if (isAuthApiPath(request.nextUrl.pathname)) return { ok: true };

  const origin = request.headers.get('origin');
  const fetchSite = request.headers.get('sec-fetch-site');

  if (origin) {
    let requestOrigin: string;
    try {
      requestOrigin = new URL(origin).origin;
    } catch {
      return { ok: false, status: 403, error: 'Invalid Origin' };
    }
    if (requestOrigin !== request.nextUrl.origin && !publicOrigins(env).includes(requestOrigin)) {
      return { ok: false, status: 403, error: 'Cross-origin request refused' };
    }
  } else if (fetchSite && fetchSite !== 'same-origin' && fetchSite !== 'none') {
    // Browser sent Sec-Fetch-Site and it is not same-origin (e.g. cross-site)
    return { ok: false, status: 403, error: 'Cross-origin request refused' };
  }
  // No Origin and no Sec-Fetch-Site: non-browser clients (scripts, curl) keep working

  const contentType = request.headers.get('content-type') ?? '';
  // DELETE and some POSTs (super-admin toggles) may have no body; when a type is sent it must be JSON
  if (contentType && !bodyType.test(contentType)) {
    return { ok: false, status: 415, error: 'Content-Type must be application/json' };
  }

  return { ok: true };
}
