/**
 * Links into the Admin UI for emails the API sends (review requests, note mentions).
 *
 * A response lives at /content/forms/<form id>/entries/<submission id> in the Admin UI, which shows the active
 * environment. So links go through /open/<environment id>/<page>: the Admin checks the signed-in user's access, selects
 * that environment, then opens the page. The environment id is the organization's `externalId` (spec 049); without
 * one the link opens the page in whatever environment is active.
 */

/** The Admin UI's public URL: ADMIN_PUBLIC_URL, else ADMIN_URL. */
export function adminBaseUrl(env: Record<string, string | undefined> = process.env): string | undefined {
  return env.ADMIN_PUBLIC_URL || env.ADMIN_URL || undefined;
}

export interface FormEntryLinkInput {
  base: string | undefined;
  /** The Admin UI environment id (Organization.externalId) */
  environmentId: string | null | undefined;
  formId: string | null | undefined;
  submissionId: string;
}

export function formEntryLink({ base, environmentId, formId, submissionId }: FormEntryLinkInput): string | null {
  if (!base || !formId) return null;
  const root = base.replace(/\/+$/, '');
  const page = `content/forms/${encodeURIComponent(formId)}/entries/${encodeURIComponent(submissionId)}`;
  return environmentId ? `${root}/open/${encodeURIComponent(environmentId)}/${page}` : `${root}/${page}`;
}
