import { prisma } from '@/lib/db';
import type { EnvironmentType } from '@prisma/client';

// ============================================================================
// Types
// ============================================================================

export interface PlatformStats {
  tenants: {
    total: number;
    newThisMonth: number;
    active: number;
  };
  environments: {
    total: number;
    byType: {
      development: number;
      staging: number;
      production: number;
    };
  };
  users: {
    total: number;
    newThisMonth: number;
    activeToday: number;
    activeThisWeek: number;
    superAdmins: number;
  };
  activity: {
    apiCallsLast30Days: number;
    contentEditsLast30Days: number;
    loginsLast30Days: number;
  };
}

export interface TenantStats {
  id: string;
  name: string;
  slug: string;
  createdAt: Date;
  stats: {
    environments: number;
    users: number;
    pages: number;
    posts: number;
    collectionItems: number;
    media: number;
    auditLogs: number;
  };
  environments?: EnvironmentStats[];
}

export interface EnvironmentStats {
  id: string;
  name: string;
  slug: string;
  type: EnvironmentType;
  stats: {
    pages: number;
    posts: number;
    collectionItems: number;
    media: number;
    auditLogs: number;
  };
}

export interface TenantReport {
  tenants: TenantStats[];
  totals: {
    tenants: number;
    environments: number;
    users: number;
    pages: number;
    posts: number;
    collectionItems: number;
    media: number;
    auditLogs: number;
  };
}

export interface TenantReportOptions {
  expand: boolean;
  period?: string;
}

export interface ActivityReport {
  period: {
    start: Date;
    end: Date;
  };
  totals: {
    apiCalls: number;
    contentCreated: number;
    contentUpdated: number;
    contentDeleted: number;
    logins: number;
    failedLogins: number;
  };
  byDay: {
    date: string;
    apiCalls: number;
    contentEdits: number;
    logins: number;
  }[];
  byTenant: {
    tenantId: string;
    tenantName: string;
    apiCalls: number;
    contentEdits: number;
  }[];
  topActions: {
    action: string;
    count: number;
  }[];
}

export interface ActivityReportOptions {
  period: string;
  groupBy: 'day' | 'week' | 'month';
}

// ============================================================================
// Helper Functions
// ============================================================================

function getStartOfMonth(date: Date): Date {
  return new Date(date.getFullYear(), date.getMonth(), 1);
}

function getStartOfDay(date: Date): Date {
  return new Date(date.getFullYear(), date.getMonth(), date.getDate());
}

function subDays(date: Date, days: number): Date {
  const result = new Date(date);
  result.setDate(result.getDate() - days);
  return result;
}

function getPeriodDays(period: string): number {
  const match = period.match(/^(\d+)d$/);
  if (match) {
    return parseInt(match[1], 10);
  }
  return 30; // default
}

// ============================================================================
// Platform Stats
// ============================================================================

export async function getPlatformStats(): Promise<PlatformStats> {
  const now = new Date();
  const startOfMonth = getStartOfMonth(now);
  const thirtyDaysAgo = subDays(now, 30);
  const today = getStartOfDay(now);
  const weekAgo = subDays(now, 7);

  // Run all queries in parallel
  const [
    tenantCount,
    newTenants,
    activeTenants,
    envCounts,
    userCount,
    newUsers,
    superAdminCount,
    activeToday,
    activeThisWeek,
    apiCallsCount,
    contentEditsCount,
    loginsCount,
  ] = await Promise.all([
    // Tenants
    prisma.tenant.count(),
    prisma.tenant.count({
      where: { createdAt: { gte: startOfMonth } },
    }),
    prisma.tenant.count({
      where: {
        auditLogs: {
          some: { timestamp: { gte: thirtyDaysAgo } },
        },
      },
    }),

    // Environments by type
    prisma.environment.groupBy({
      by: ['type'],
      _count: { _all: true },
    }),

    // Users
    prisma.user.count(),
    prisma.user.count({
      where: { createdAt: { gte: startOfMonth } },
    }),
    prisma.user.count({
      where: { isSuperAdmin: true },
    }),

    // Active sessions
    prisma.session.count({
      where: { createdAt: { gte: today } },
    }),
    prisma.session.count({
      where: { createdAt: { gte: weekAgo } },
    }),

    // Activity counts (from audit logs)
    prisma.auditLog.count({
      where: {
        timestamp: { gte: thirtyDaysAgo },
        action: { startsWith: 'api.' },
      },
    }),
    prisma.auditLog.count({
      where: {
        timestamp: { gte: thirtyDaysAgo },
        action: { startsWith: 'content.' },
      },
    }),
    prisma.auditLog.count({
      where: {
        timestamp: { gte: thirtyDaysAgo },
        action: 'auth.login',
      },
    }),
  ]);

  // Calculate environment totals
  const envTotal = envCounts.reduce((sum, e) => sum + e._count._all, 0);
  const devCount = envCounts.find(e => e.type === 'DEVELOPMENT')?._count._all || 0;
  const stagingCount = envCounts.find(e => e.type === 'STAGING')?._count._all || 0;
  const prodCount = envCounts.find(e => e.type === 'PRODUCTION')?._count._all || 0;

  return {
    tenants: {
      total: tenantCount,
      newThisMonth: newTenants,
      active: activeTenants,
    },
    environments: {
      total: envTotal,
      byType: {
        development: devCount,
        staging: stagingCount,
        production: prodCount,
      },
    },
    users: {
      total: userCount,
      newThisMonth: newUsers,
      activeToday,
      activeThisWeek,
      superAdmins: superAdminCount,
    },
    activity: {
      apiCallsLast30Days: apiCallsCount,
      contentEditsLast30Days: contentEditsCount,
      loginsLast30Days: loginsCount,
    },
  };
}

// ============================================================================
// Tenant Report
// ============================================================================

export async function getTenantReport(options: TenantReportOptions): Promise<TenantReport> {
  const periodDays = options.period ? getPeriodDays(options.period) : undefined;
  const periodStart = periodDays ? subDays(new Date(), periodDays) : undefined;

  // Fetch tenants with counts
  const tenants = await prisma.tenant.findMany({
    where: periodStart ? { createdAt: { gte: periodStart } } : undefined,
    include: {
      _count: {
        select: {
          environments: true,
          members: true,
        },
      },
      environments: options.expand ? {
        select: {
          id: true,
          name: true,
          slug: true,
          type: true,
        },
      } : false,
    },
    orderBy: { name: 'asc' },
  });

  // Get detailed stats for each tenant
  const tenantStats: TenantStats[] = await Promise.all(
    tenants.map(async (tenant) => {
      const [users, environments, auditLogs] = await Promise.all([
        prisma.tenantMember.count({ where: { tenantId: tenant.id } }),
        prisma.environment.count({ where: { tenantId: tenant.id } }),
        prisma.auditLog.count({ where: { tenantId: tenant.id } }),
      ]);

      // Get environment stats if expanded
      let environmentStats: EnvironmentStats[] | undefined;
      if (options.expand && tenant.environments) {
        environmentStats = await Promise.all(
          tenant.environments.map(async (env) => {
            const envAuditLogs = await prisma.auditLog.count({
              where: { environmentId: env.id },
            });

            return {
              id: env.id,
              name: env.name,
              slug: env.slug,
              type: env.type,
              stats: {
                pages: 0,    // Would come from CMS database
                posts: 0,    // Would come from CMS database
                collectionItems: 0, // Would come from CMS database
                media: 0,    // Would come from CMS database
                auditLogs: envAuditLogs,
              },
            };
          })
        );
      }

      return {
        id: tenant.id,
        name: tenant.name,
        slug: tenant.slug,
        createdAt: tenant.createdAt,
        stats: {
          environments,
          users,
          pages: 0,    // Would come from CMS database
          posts: 0,    // Would come from CMS database
          collectionItems: 0, // Would come from CMS database
          media: 0,    // Would come from CMS database
          auditLogs,
        },
        environments: environmentStats,
      };
    })
  );

  // Calculate totals
  const totals = tenantStats.reduce(
    (acc, t) => ({
      tenants: acc.tenants + 1,
      environments: acc.environments + t.stats.environments,
      users: acc.users + t.stats.users,
      pages: acc.pages + t.stats.pages,
      posts: acc.posts + t.stats.posts,
      collectionItems: acc.collectionItems + t.stats.collectionItems,
      media: acc.media + t.stats.media,
      auditLogs: acc.auditLogs + t.stats.auditLogs,
    }),
    {
      tenants: 0,
      environments: 0,
      users: 0,
      pages: 0,
      posts: 0,
      collectionItems: 0,
      media: 0,
      auditLogs: 0,
    }
  );

  return { tenants: tenantStats, totals };
}

// ============================================================================
// Activity Report
// ============================================================================

export async function getActivityReport(options: ActivityReportOptions): Promise<ActivityReport> {
  const periodDays = getPeriodDays(options.period);
  const startDate = subDays(new Date(), periodDays);
  const endDate = new Date();

  // Get totals
  const [
    apiCalls,
    contentCreated,
    contentUpdated,
    contentDeleted,
    logins,
    failedLogins,
  ] = await Promise.all([
    prisma.auditLog.count({
      where: {
        timestamp: { gte: startDate },
        action: { startsWith: 'api.' },
      },
    }),
    prisma.auditLog.count({
      where: {
        timestamp: { gte: startDate },
        action: { endsWith: '.created' },
      },
    }),
    prisma.auditLog.count({
      where: {
        timestamp: { gte: startDate },
        action: { endsWith: '.updated' },
      },
    }),
    prisma.auditLog.count({
      where: {
        timestamp: { gte: startDate },
        action: { endsWith: '.deleted' },
      },
    }),
    prisma.auditLog.count({
      where: {
        timestamp: { gte: startDate },
        action: 'auth.login',
      },
    }),
    prisma.auditLog.count({
      where: {
        timestamp: { gte: startDate },
        action: 'auth.login.failed',
      },
    }),
  ]);

  // Get activity by day
  const byDayRaw = await prisma.auditLog.groupBy({
    by: ['timestamp'],
    where: { timestamp: { gte: startDate } },
    _count: { _all: true },
  });

  // Aggregate by day
  const byDayMap = new Map<string, { apiCalls: number; contentEdits: number; logins: number }>();
  for (const entry of byDayRaw) {
    const dateStr = entry.timestamp.toISOString().split('T')[0];
    const existing = byDayMap.get(dateStr) || { apiCalls: 0, contentEdits: 0, logins: 0 };
    existing.apiCalls += entry._count._all;
    byDayMap.set(dateStr, existing);
  }

  const byDay = Array.from(byDayMap.entries()).map(([date, counts]) => ({
    date,
    ...counts,
  })).sort((a, b) => a.date.localeCompare(b.date));

  // Get activity by tenant
  const byTenantRaw = await prisma.auditLog.groupBy({
    by: ['tenantId'],
    where: {
      timestamp: { gte: startDate },
      tenantId: { not: null },
    },
    _count: { _all: true },
  });

  // Get tenant names
  const tenantIds = byTenantRaw.map(t => t.tenantId).filter((id): id is string => id !== null);
  const tenants = await prisma.tenant.findMany({
    where: { id: { in: tenantIds } },
    select: { id: true, name: true },
  });
  const tenantNameMap = new Map(tenants.map(t => [t.id, t.name]));

  const byTenant = byTenantRaw
    .filter(t => t.tenantId !== null)
    .map(t => ({
      tenantId: t.tenantId!,
      tenantName: tenantNameMap.get(t.tenantId!) || 'Unknown',
      apiCalls: t._count._all,
      contentEdits: 0, // Would need separate query
    }))
    .sort((a, b) => b.apiCalls - a.apiCalls);

  // Get top actions
  const topActionsRaw = await prisma.auditLog.groupBy({
    by: ['action'],
    where: { timestamp: { gte: startDate } },
    _count: { action: true },
    orderBy: { _count: { action: 'desc' } },
    take: 10,
  });

  const topActions = topActionsRaw.map(a => ({
    action: a.action,
    count: a._count?.action ?? 0,
  }));

  return {
    period: {
      start: startDate,
      end: endDate,
    },
    totals: {
      apiCalls,
      contentCreated,
      contentUpdated,
      contentDeleted,
      logins,
      failedLogins,
    },
    byDay,
    byTenant,
    topActions,
  };
}

// ============================================================================
// Format Utilities
// ============================================================================

export function formatNumber(num: number): string {
  if (num === 0) return '0';
  if (num >= 1000000) {
    const formatted = (num / 1000000).toFixed(1);
    return formatted.endsWith('.0') ? `${Math.floor(num / 1000000)}M` : `${formatted}M`;
  }
  if (num >= 1000) {
    const formatted = (num / 1000).toFixed(1);
    return formatted.endsWith('.0') ? `${Math.floor(num / 1000)}k` : `${formatted}k`;
  }
  return num.toString();
}

// ============================================================================
// Export Functions
// ============================================================================

export function exportToCSV(data: TenantReport): string {
  const headers = ['Tenant', 'Environments', 'Users', 'Pages', 'Posts', 'Collections', 'Media', 'Audit Logs'];

  const rows = data.tenants.map(t => [
    // Escape names with commas
    t.name.includes(',') ? `"${t.name}"` : t.name,
    t.stats.environments,
    t.stats.users,
    t.stats.pages,
    t.stats.posts,
    t.stats.collectionItems,
    t.stats.media,
    t.stats.auditLogs,
  ]);

  const totalsRow = [
    'TOTALS',
    data.totals.environments,
    data.totals.users,
    data.totals.pages,
    data.totals.posts,
    data.totals.collectionItems,
    data.totals.media,
    data.totals.auditLogs,
  ];

  return [
    headers.join(','),
    ...rows.map(row => row.join(',')),
    totalsRow.join(','),
  ].join('\n');
}

export function exportToJSON(data: TenantReport): string {
  return JSON.stringify({
    ...data,
    exportedAt: new Date().toISOString(),
    version: '1.0',
  }, null, 2);
}
