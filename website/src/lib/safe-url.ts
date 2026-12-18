/**
 * Website wrappers around the shared loomwork URL guards (M1 / open redirects).
 * Components that expect a string href use `safeUrl` (unsafe → `#`); redirects use `safeReturnPath`.
 */
import { safeRedirectPath, safeUrl as safeUrlOrNull } from './loomwork/urls';

/** One URL guard for every CMS-provided href/src: http(s), mailto, tel, paths and fragments only. */
export function safeUrl(url: string | null | undefined): string {
  return safeUrlOrNull(url) ?? '#';
}

/** A same-origin path for redirects. Rejects scheme-relative URLs, backslashes and control characters. */
export function safeReturnPath(path: string | null | undefined, siteOrigin: string): string {
  return safeRedirectPath(path, siteOrigin, '/');
}
