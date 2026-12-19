'use client';

import { LoomworkLogo } from '@/components/brand/loomwork-logo';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import {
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
  Palette,
  Megaphone,
  Share2,
  ShieldCheck,
  UserLock,
  FileInput,
} from 'lucide-react';
import { cn } from '@/lib/utils';
import { sourceUrl } from '@/lib/source';
import type { TenantRole } from '@/types';

interface SidebarProps {
  role?: TenantRole | null;
  isSuperAdmin?: boolean;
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
      { title: 'Import', href: '/settings/import', icon: FileInput, roles: ['ADMIN', 'OWNER'] },
      { title: 'Commerce', href: '/settings/commerce', icon: CreditCard, roles: ['ADMIN', 'OWNER'] },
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

export function Sidebar({ role, isSuperAdmin }: SidebarProps) {
  const pathname = usePathname();

  const roleHierarchy: TenantRole[] = ['VIEWER', 'EDITOR', 'ADMIN', 'OWNER'];
  const userRoleIndex = role ? roleHierarchy.indexOf(role) : -1;

  const canAccess = (requiredRoles?: TenantRole[]): boolean => {
    if (!requiredRoles || requiredRoles.length === 0) return true;
    if (isSuperAdmin) return true;
    if (!role) return false;

    return requiredRoles.some(
      (r) => roleHierarchy.indexOf(r) <= userRoleIndex
    );
  };

  const filteredGroups = navGroups
    .map((group) => ({
      ...group,
      items: group.items.filter((item) => canAccess(item.roles)),
    }))
    .filter((group) => group.items.length > 0);

  return (
    <aside className="flex h-full w-64 flex-col border-r bg-sidebar">
      <div className="flex h-14 items-center border-b px-4">
        <Link href="/" className="flex items-center gap-2 font-semibold">
          <LoomworkLogo />
        </Link>
      </div>

      <nav className="flex-1 overflow-y-auto p-4">
        <div className="space-y-6">
          {filteredGroups.map((group) => (
            <div key={group.title}>
              <h3 className="mb-2 px-2 text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                {group.title}
              </h3>
              <ul className="space-y-1">
                {group.items.map((item) => {
                  const Icon = item.icon;
                  // The most specific matching item is active (SEO vs SEO Audit)
                  const matches = (href: string) => pathname === href || pathname.startsWith(href + '/');
                  const isActive =
                    matches(item.href) &&
                    !group.items.some((other) => other.href.length > item.href.length && other.href.startsWith(item.href + '/') && matches(other.href));

                  return (
                    <li key={item.href}>
                      <Link
                        href={item.href}
                        className={cn(
                          'flex items-center gap-3 rounded-md px-3 py-2 text-sm font-medium transition-colors',
                          isActive
                            ? 'bg-accent text-accent-foreground'
                            : 'text-muted-foreground hover:bg-accent hover:text-accent-foreground'
                        )}
                      >
                        <Icon className="h-4 w-4" />
                        {item.title}
                      </Link>
                    </li>
                  );
                })}
              </ul>
            </div>
          ))}

          {isSuperAdmin && (
            <div>
              <h3 className="mb-2 px-2 text-xs font-semibold uppercase tracking-wider text-red-500">
                {superAdminNav.title}
              </h3>
              <ul className="space-y-1">
                {superAdminNav.items.map((item) => {
                  const Icon = item.icon;
                  const isActive = pathname === item.href || pathname.startsWith(item.href + '/');

                  return (
                    <li key={item.href}>
                      <Link
                        href={item.href}
                        className={cn(
                          'flex items-center gap-3 rounded-md px-3 py-2 text-sm font-medium transition-colors',
                          isActive
                            ? 'bg-red-50 text-red-700 dark:bg-red-950 dark:text-red-300'
                            : 'text-muted-foreground hover:bg-red-50 hover:text-red-700 dark:hover:bg-red-950 dark:hover:text-red-300'
                        )}
                      >
                        <Icon className="h-4 w-4" />
                        {item.title}
                      </Link>
                    </li>
                  );
                })}
              </ul>
            </div>
          )}
        </div>
      </nav>
      <div className="border-t px-4 py-3 text-xs text-muted-foreground">
        <a
          href={sourceUrl()}
          target="_blank"
          rel="noopener noreferrer"
          className="inline-flex min-h-[44px] items-center font-medium hover:text-foreground hover:underline"
        >
          Source code
        </a>
        <span className="block">Loomwork · AGPL-3.0</span>
      </div>
    </aside>
  );
}
