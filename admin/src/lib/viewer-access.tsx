'use client';

/**
 * Who is looking, for client components that hide actions the server would
 * refuse: the read-only demo visitor (spec 058) and the user's role in the
 * active environment. The dashboard layout provides it; the proxies still
 * enforce every rule, this only keeps buttons that can't work out of sight.
 */
import { createContext, useContext, type ReactNode } from 'react';

export interface ViewerAccess {
  /** Role in the active tenant (OWNER, ADMIN, EDITOR, VIEWER, SUPER_ADMIN); unknown while loading */
  role?: string | null;
  isSuperAdmin?: boolean;
  isDemoVisitor?: boolean;
}

const Ctx = createContext<ViewerAccess>({});

export function ViewerAccessProvider({ value, children }: { value: ViewerAccess; children: ReactNode }) {
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useViewerAccess(): ViewerAccess {
  return useContext(Ctx);
}

const ADMIN_ROLES = new Set(['ADMIN', 'OWNER', 'SUPER_ADMIN']);

/** Form entry exports (CSV, JSON): any member (the forms proxy reads with Viewer), never the visitor. */
export function canExportFormEntries(access: ViewerAccess): boolean {
  return !access.isDemoVisitor;
}

/**
 * Content exports (packages): the content proxy needs Admin for /admin/export, and refuses the
 * visitor. While the role is unknown the button shows; the server still decides.
 */
export function canExportContent(access: ViewerAccess): boolean {
  if (access.isDemoVisitor) return false;
  if (access.isSuperAdmin) return true;
  if (!access.role) return true;
  return ADMIN_ROLES.has(access.role);
}

/** Admin-or-better while the role is known; shown while it loads (the server still decides). */
function adminOrUnknown(access: ViewerAccess): boolean {
  if (access.isDemoVisitor) return false;
  if (access.isSuperAdmin) return true;
  if (!access.role) return true;
  return ADMIN_ROLES.has(access.role);
}

/**
 * Site SEO settings and the theme (`PUT admin/seo/site`): the content proxy needs Admin, except that Editors may
 * save banners and social links. Settings → SEO and Settings → Theme are read-only for everyone else.
 */
export function canChangeSiteSettings(access: ViewerAccess): boolean {
  return adminOrUnknown(access);
}

/** Deleting a form (and its responses): the forms proxy needs Admin. */
export function canDeleteForms(access: ViewerAccess): boolean {
  return adminOrUnknown(access);
}

/** Redrawing every share card (spec 070): the API needs Admin. */
export function canRedrawAllShareCards(access: ViewerAccess): boolean {
  return adminOrUnknown(access);
}

/** Regenerating one item's share card (spec 070): Editor or better; shown while the role loads. */
export function canRegenerateShareCard(access: ViewerAccess): boolean {
  if (access.isDemoVisitor) return false;
  if (access.isSuperAdmin) return true;
  return access.role !== 'VIEWER';
}

/**
 * Restoring a version of a page, post or collection item (spec 083): Editor or better, never the visitor; shown
 * while the role loads. The content proxy and the API decide.
 */
export function canRestoreVersions(access: ViewerAccess): boolean {
  if (access.isDemoVisitor) return false;
  if (access.isSuperAdmin) return true;
  return access.role !== 'VIEWER';
}

/**
 * Scheduling a page, post or collection item, and cancelling its schedule (spec 083, step 2): Editor or better,
 * never the visitor; shown while the role loads. The content proxy and the API decide.
 */
export function canScheduleContent(access: ViewerAccess): boolean {
  if (access.isDemoVisitor) return false;
  if (access.isSuperAdmin) return true;
  return access.role !== 'VIEWER';
}

/**
 * Making and deleting preview links, and seeing a link's address (spec 083, step 3): Editor or better, never the
 * visitor; shown while the role loads. The content proxy and the API decide (the API withholds the address).
 */
export function canMakePreviewLinks(access: ViewerAccess): boolean {
  if (access.isDemoVisitor) return false;
  if (access.isSuperAdmin) return true;
  return access.role !== 'VIEWER';
}
