/**
 * Who may change the site's banners (spec 061): editors and above. The CMS proxy lets Editors save
 * `admin/seo/site` only when nothing but banners, social links and sharing changed. Viewers see everything read-only;
 * the read-only showcase visitor (spec 058) never edits, whatever its role says.
 */
export interface BannerAccessInput {
  role?: string | null;
  isSuperAdmin?: boolean;
  isDemoVisitor?: boolean;
}

export interface BannerAccess {
  canEdit: boolean;
  reason: string | null;
}

export const BANNER_VISITOR_READ_ONLY = "This is the read-only demo: you can explore the banners, but changes aren't saved.";
export const BANNER_ROLE_READ_ONLY = 'Viewers can look at the banners; editors, admins and owners can change them.';

const EDIT_ROLES = new Set(['EDITOR', 'ADMIN', 'OWNER', 'SUPER_ADMIN']);

export function bannerAccess({ role, isSuperAdmin, isDemoVisitor }: BannerAccessInput): BannerAccess {
  if (isDemoVisitor) return { canEdit: false, reason: BANNER_VISITOR_READ_ONLY };
  if (isSuperAdmin || (role && EDIT_ROLES.has(role))) return { canEdit: true, reason: null };
  return { canEdit: false, reason: BANNER_ROLE_READ_ONLY };
}
