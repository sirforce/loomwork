/**
 * Credit and licence fields of a media item (spec 063). They feed the ImageObject / VideoObject structured data the
 * API emits (creditText, creator, license, acquireLicensePage). Editors and above change them (the CMS proxy needs
 * EDITOR for `PATCH media/:id/`, and the API audits it as `media.updated`); viewers see them read-only; the
 * read-only showcase visitor (spec 058) never edits.
 */
export const MEDIA_CREDIT_FIELDS = [
  { key: 'credit', label: 'Credit line', type: 'text', hint: 'Shown as the image credit, e.g. "Photo: Ada Example (CC0 1.0)"' },
  { key: 'creator', label: 'Creator', type: 'text', hint: 'The photographer, illustrator or studio' },
  { key: 'creator_url', label: 'Creator URL', type: 'url', hint: null },
  { key: 'license', label: 'Licence', type: 'text', hint: 'e.g. "CC0 1.0" or "All rights reserved"' },
  { key: 'license_url', label: 'Licence URL', type: 'url', hint: 'A page describing the licence' },
  { key: 'acquire_license_page', label: 'Where to get a licence', type: 'url', hint: 'Where someone can get this image or a licence for it' },
] as const;

export type MediaCreditKey = (typeof MEDIA_CREDIT_FIELDS)[number]['key'];
export type MediaCredits = { [K in MediaCreditKey]?: string | null };

export const MEDIA_CREDITS_VISITOR_READ_ONLY = "This is the read-only demo: you can see each file's credit and licence, but changes aren't saved.";
export const MEDIA_CREDITS_ROLE_READ_ONLY = 'Viewers can see credits and licences; editors, admins and owners can change them.';

const EDIT_ROLES = new Set(['EDITOR', 'ADMIN', 'OWNER', 'SUPER_ADMIN']);

export function mediaCreditsAccess({ role, isSuperAdmin = false, isDemoVisitor = false }: { role?: string | null; isSuperAdmin?: boolean; isDemoVisitor?: boolean }) {
  if (isDemoVisitor) return { canEdit: false, reason: MEDIA_CREDITS_VISITOR_READ_ONLY };
  if (isSuperAdmin || (role && EDIT_ROLES.has(role))) return { canEdit: true, reason: null };
  return { canEdit: false, reason: MEDIA_CREDITS_ROLE_READ_ONLY };
}

const MAX = 500;
const isHttpUrl = (v: string) => {
  try {
    return ['http:', 'https:'].includes(new URL(v).protocol);
  } catch {
    return false;
  }
};

/** The PATCH body for an edit: only changed fields, "" as null; or the errors per field. */
export function creditsPatch(
  initial: MediaCredits,
  values: MediaCredits
): { ok: true; patch: MediaCredits } | { ok: false; errors: Partial<Record<MediaCreditKey, string>> } {
  const patch: MediaCredits = {};
  const errors: Partial<Record<MediaCreditKey, string>> = {};
  for (const f of MEDIA_CREDIT_FIELDS) {
    const raw = (values[f.key] ?? '').trim();
    const before = (initial[f.key] ?? '').trim();
    if (raw.length > MAX) errors[f.key] = `At most ${MAX} characters`;
    else if (raw && f.type === 'url' && !isHttpUrl(raw)) errors[f.key] = 'Must be an http(s) URL';
    if (raw !== before) patch[f.key] = raw === '' ? null : raw;
  }
  return Object.keys(errors).length ? { ok: false, errors } : { ok: true, patch };
}
