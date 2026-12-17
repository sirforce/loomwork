/**
 * Who may change the site theme. Everyone with access to the tenant can look at it;
 * admins, owners and super admins change it (the API's site settings endpoint takes
 * the same roles). The read-only showcase visitor never can (spec 058), whatever
 * its role says; the CMS proxy refuses the write anyway.
 */
export interface ThemeAccessInput {
  role?: string | null;
  isSuperAdmin?: boolean;
  isDemoVisitor?: boolean;
}

export interface ThemeAccess {
  canEdit: boolean;
  /** Shown above a read-only form */
  reason: string | null;
}

export const VISITOR_READ_ONLY = "This is the read-only demo: you can explore the theme, but changes aren't saved.";
export const ROLE_READ_ONLY = 'Only tenant admins and owners can change the theme.';

export function themeAccess({ role, isSuperAdmin, isDemoVisitor }: ThemeAccessInput): ThemeAccess {
  if (isDemoVisitor) return { canEdit: false, reason: VISITOR_READ_ONLY };
  if (isSuperAdmin || role === 'SUPER_ADMIN' || role === 'ADMIN' || role === 'OWNER') return { canEdit: true, reason: null };
  return { canEdit: false, reason: ROLE_READ_ONLY };
}
