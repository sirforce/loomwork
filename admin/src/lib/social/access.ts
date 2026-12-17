/**
 * Who may change the site's social links and share buttons (spec 062): the same rules as Settings → Banners.
 * Editors and above edit (the CMS proxy lets Editors save `admin/seo/site` when only banners, social links and
 * sharing changed); viewers see everything read-only;
 * the read-only showcase visitor (spec 058) never edits, whatever its role says.
 */
export interface SocialAccessInput {
  role?: string | null;
  isSuperAdmin?: boolean;
  isDemoVisitor?: boolean;
}

export interface SocialAccess {
  canEdit: boolean;
  reason: string | null;
}

export const SOCIAL_VISITOR_READ_ONLY = "This is the read-only demo: you can explore the social links and sharing, but changes aren't saved.";
export const SOCIAL_ROLE_READ_ONLY = 'Viewers can look at the social links and sharing; editors, admins and owners can change them.';

const EDIT_ROLES = new Set(['EDITOR', 'ADMIN', 'OWNER', 'SUPER_ADMIN']);

export function socialAccess({ role, isSuperAdmin, isDemoVisitor }: SocialAccessInput): SocialAccess {
  if (isDemoVisitor) return { canEdit: false, reason: SOCIAL_VISITOR_READ_ONLY };
  if (isSuperAdmin || (role && EDIT_ROLES.has(role))) return { canEdit: true, reason: null };
  return { canEdit: false, reason: SOCIAL_ROLE_READ_ONLY };
}
