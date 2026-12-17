/**
 * "Try the CMS" (spec 058 §2): the read-only visitor login to the live Admin UI. The password is published on
 * purpose, but it comes from the environment (SHOWCASE_VISITOR_PASSWORD_PUBLIC), never from the code or the CMS,
 * so it can be rotated without a deploy and is absent wherever it isn't set. Without it, the block asks people to
 * request access through the contact form.
 */
export type TryCms =
  | { open: true; adminUrl: string; email: string; password: string }
  | { open: false; adminUrl: string; contactHref: string };

export function tryCms(o: { adminUrl: string; email: string; password: string | undefined | null }): TryCms {
  const password = (o.password ?? '').trim();
  return password ? { open: true, adminUrl: o.adminUrl, email: o.email, password } : { open: false, adminUrl: o.adminUrl, contactHref: '/contact/' };
}
