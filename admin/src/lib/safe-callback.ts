/**
 * Where to go after signing in: a path on this site (from `?callbackUrl=`, set by the middleware), else the dashboard.
 * Anything that could leave the site (`//host`, `/\host`, a scheme) or loop back to sign-in falls back.
 */
export function safeCallbackUrl(value: string | null | undefined): string {
  if (!value || !value.startsWith('/') || value.startsWith('//') || value.startsWith('/\\')) return '/dashboard';
  if (value === '/login' || value.startsWith('/login?') || value.startsWith('/login/')) return '/dashboard';
  return value;
}
