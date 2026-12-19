/**
 * Go to a page of this site with a full page load, not a client-side transition: used after signing in or giving
 * a second factor, when the next page must be checked by the server with the session as it is now.
 */
export function hardNavigate(url: string): void {
  window.location.href = url;
}
