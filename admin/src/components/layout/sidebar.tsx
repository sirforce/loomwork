'use client';

import { LoomworkLogo, LoomworkMark } from '@/components/brand/loomwork-logo';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import {
  CalendarClock,
  LayoutDashboard,
  FileText,
  BookOpen,
  Database,
  Settings,
  Users,
  Key,
  Building2,
  Server,
  Webhook,
  ScrollText,
  Archive,
  Image,
  Search,
  Signpost,
  ClipboardCheck,
  ClipboardList,
  BookMarked,
  ShoppingBag,
  Package,
  CreditCard,
  PackageOpen,
  Blocks,
  Palette,
  Megaphone,
  Share2,
  ShieldCheck,
  UserLock,
  FileInput,
  GitCompareArrows,
} from 'lucide-react';
import { cn } from '@/lib/utils';
import type { TenantRole } from '@/types';

interface SidebarProps {
  role?: TenantRole | null;
  isSuperAdmin?: boolean;
  /** Icons only (a narrow rail). Each link keeps its name for screen readers and as a tooltip. */
  collapsed?: boolean;
  /** Called when a link is followed (the mobile drawer closes itself) */
  onNavigate?: () => void;
  className?: string;
}

interface NavItem {
  title: string;
  href: string;
  icon: React.ComponentType<{ className?: string }>;
  roles?: TenantRole[];
}

interface NavGroup {
  title: string;
  items: NavItem[];
}

export const navGroups: NavGroup[] = [
  {
    title: 'Overview',
    items: [
      { title: 'Dashboard', href: '/dashboard', icon: LayoutDashboard },
    ],
  },
  {
    title: 'Content',
    items: [
      { title: 'Pages', href: '/content/pages', icon: FileText },
      { title: 'Blog Posts', href: '/content/posts', icon: BookOpen },
      { title: 'Collections', href: '/content/collections', icon: Database },
      { title: 'Media', href: '/content/media', icon: Image },
      { title: 'Docs', href: '/content/docs', icon: BookMarked },
      { title: 'Forms', href: '/content/forms', icon: ClipboardList },
      // Spec 083: what is set to be published or taken down at a time
      { title: 'Scheduled', href: '/content/scheduled', icon: CalendarClock },
    ],
  },
  {
    title: 'Commerce',
    items: [
      { title: 'Orders', href: '/commerce/orders', icon: ShoppingBag },
      { title: 'Products', href: '/content/collections/products', icon: Package },
    ],
  },
  {
    title: 'Settings',
    items: [
      { title: 'Environments', href: '/settings/environments', icon: Server, roles: ['ADMIN', 'OWNER'] },
      { title: 'Team', href: '/settings/team', icon: Users, roles: ['ADMIN', 'OWNER'] },
      { title: 'API Keys', href: '/settings/api-keys', icon: Key, roles: ['ADMIN', 'OWNER'] },
      { title: 'Webhooks', href: '/settings/webhooks', icon: Webhook, roles: ['ADMIN', 'OWNER'] },
      { title: 'Hooks', href: '/settings/hooks', icon: ShieldCheck, roles: ['ADMIN', 'OWNER'] },
      { title: 'Visitor Access', href: '/settings/visitor-access', icon: UserLock, roles: ['ADMIN', 'OWNER'] },
      { title: 'Copy and sync', href: '/settings/sync', icon: GitCompareArrows, roles: ['ADMIN', 'OWNER'] },
      { title: 'Import', href: '/settings/import', icon: FileInput, roles: ['ADMIN', 'OWNER'] },
      { title: 'Commerce', href: '/settings/commerce', icon: CreditCard, roles: ['ADMIN', 'OWNER'] },
      { title: 'Content model', href: '/settings/content-model', icon: Blocks },
      { title: 'Theme', href: '/settings/theme', icon: Palette },
      { title: 'Banners', href: '/settings/banners', icon: Megaphone },
      { title: 'Social', href: '/settings/social', icon: Share2 },
      { title: 'SEO', href: '/settings/seo', icon: Search, roles: ['ADMIN', 'OWNER'] },
      { title: 'SEO Audit', href: '/settings/seo/audit', icon: ClipboardCheck, roles: ['EDITOR', 'ADMIN', 'OWNER'] },
      { title: 'Redirects', href: '/settings/redirects', icon: Signpost, roles: ['EDITOR', 'ADMIN', 'OWNER'] },
      { title: 'Audit Log', href: '/settings/audit-log', icon: ScrollText, roles: ['ADMIN', 'OWNER'] },
      { title: 'Backups', href: '/settings/backups', icon: Archive, roles: ['ADMIN', 'OWNER'] },
      { title: 'Sample content', href: '/settings/samples', icon: PackageOpen, roles: ['ADMIN', 'OWNER'] },
      { title: 'Branding', href: '/settings/branding', icon: Settings, roles: ['ADMIN', 'OWNER'] },
    ],
  },
];

export const superAdminNav: NavGroup = {
  title: 'Super Admin',
  items: [
    { title: 'Dashboard', href: '/admin/dashboard', icon: LayoutDashboard },
    { title: 'All Tenants', href: '/admin/tenants', icon: Building2 },
    { title: 'All Users', href: '/admin/users', icon: Users },
  ],
};

const ROLE_ORDER: TenantRole[] = ['VIEWER', 'EDITOR', 'ADMIN', 'OWNER'];

/** The groups and links this person may see */
export function visibleNav(role: TenantRole | null | undefined, isSuperAdmin: boolean | undefined): NavGroup[] {
  const at = role ? ROLE_ORDER.indexOf(role) : -1;
  const canAccess = (required?: TenantRole[]): boolean => {
    if (!required || required.length === 0) return true;
    if (isSuperAdmin) return true;
    if (!role) return false;
    return required.some((r) => ROLE_ORDER.indexOf(r) <= at);
  };
  const groups = navGroups.map((group) => ({ ...group, items: group.items.filter((item) => canAccess(item.roles)) })).filter((group) => group.items.length > 0);
  return isSuperAdmin ? [...groups, superAdminNav] : groups;
}

const matches = (pathname: string, href: string) => pathname === href || pathname.startsWith(href + '/');

/** The link the current address belongs to: the most specific one that matches (SEO Audit, not SEO) */
export function activeNav(pathname: string | null | undefined, groups: NavGroup[] = [...navGroups, superAdminNav]): { group: string; item: NavItem } | null {
  if (!pathname) return null;
  // A link into one tenant and environment (/t/<tenant>/e/<environment>/content/pages) is the same place
  const path = pathname.replace(/^\/t\/[^/]+\/e\/[^/]+/, '') || '/';
  let best: { group: string; item: NavItem } | null = null;
  for (const group of groups) {
    for (const item of group.items) {
      if (matches(path, item.href) && (!best || item.href.length > best.item.href.length)) best = { group: group.title, item };
    }
  }
  return best;
}

export function Sidebar({ role, isSuperAdmin, collapsed = false, onNavigate, className }: SidebarProps) {
  const pathname = usePathname();
  const groups = visibleNav(role, isSuperAdmin);
  const active = activeNav(pathname, groups);

  return (
    <aside className={cn('flex h-full flex-col border-r bg-sidebar transition-[width] duration-200', collapsed ? 'w-16' : 'w-64', className)} data-collapsed={collapsed ? 'true' : 'false'}>
      <div className={cn('flex h-14 shrink-0 items-center border-b', collapsed ? 'justify-center px-2' : 'px-4')}>
        <Link href="/" className="flex items-center gap-2 font-semibold" aria-label="Loomwork: home" onClick={onNavigate}>
          {collapsed ? <LoomworkMark /> : <LoomworkLogo />}
        </Link>
      </div>

      <nav aria-label="Main" className={cn('flex-1 overflow-y-auto', collapsed ? 'p-2' : 'p-4')}>
        <div className={collapsed ? 'space-y-2' : 'space-y-6'}>
          {groups.map((group, index) => {
            const danger = group.title === superAdminNav.title;
            return (
              <div key={group.title}>
                {collapsed ? (
                  // A rule in place of the group's name; the name stays for screen readers
                  <h3 className={cn(index > 0 && 'mt-2 border-t pt-2')}>
                    <span className="sr-only">{group.title}</span>
                  </h3>
                ) : (
                  <h3 className={cn('mb-2 px-2 text-xs font-semibold uppercase tracking-wider', danger ? 'text-red-500' : 'text-muted-foreground')}>{group.title}</h3>
                )}
                <ul className="space-y-1">
                  {group.items.map((item) => {
                    const Icon = item.icon;
                    const isActive = active?.item.href === item.href && active.group === group.title;
                    return (
                      <li key={item.href}>
                        <Link
                          href={item.href}
                          onClick={onNavigate}
                          aria-current={isActive ? 'page' : undefined}
                          title={collapsed ? item.title : undefined}
                          className={cn(
                            'flex min-h-11 items-center rounded-md text-sm font-medium transition-colors lg:min-h-9',
                            collapsed ? 'justify-center px-0' : 'gap-3 px-3 py-2',
                            danger
                              ? isActive
                                ? 'bg-red-50 text-red-700 dark:bg-red-950 dark:text-red-300'
                                : 'text-muted-foreground hover:bg-red-50 hover:text-red-700 dark:hover:bg-red-950 dark:hover:text-red-300'
                              : isActive
                                ? 'bg-accent text-accent-foreground'
                                : 'text-muted-foreground hover:bg-accent hover:text-accent-foreground'
                          )}
                        >
                          <Icon className="h-4 w-4 shrink-0" />
                          <span className={collapsed ? 'sr-only' : undefined}>{item.title}</span>
                        </Link>
                      </li>
                    );
                  })}
                </ul>
              </div>
            );
          })}
        </div>
      </nav>
    </aside>
  );
}
