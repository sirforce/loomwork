# 031 - Super Admin Reporting Dashboard

## Dependencies
- 020-admin-ui-architecture
- 021-multi-tenant-schema
- 027-audit-logging

## Overview

Comprehensive reporting dashboard for super admins to monitor and manage the entire platform. Provides visibility into tenants, environments, content, users, and system activity.

## Dashboard Layout

```
/admin/dashboard

┌─────────────────────────────────────────────────────────────────┐
│ Platform Overview                           Last updated: now   │
├─────────────────────────────────────────────────────────────────┤
│                                                                 │
│ ┌──────────────┐ ┌──────────────┐ ┌──────────────┐ ┌──────────┐│
│ │   Tenants    │ │ Environments │ │    Users     │ │  Active  ││
│ │     12       │ │      36      │ │     148      │ │   42     ││
│ │   +2 this    │ │   3 per      │ │  +15 this    │ │  today   ││
│ │    month     │ │   tenant     │ │   month      │ │          ││
│ └──────────────┘ └──────────────┘ └──────────────┘ └──────────┘│
│                                                                 │
│ ┌──────────────────────────────────────────────────────────────┐│
│ │ Content Summary (All Tenants)                                ││
│ │ ────────────────────────────────────────────────────────────  │
│ │ Pages: 1,234  │ Posts: 3,456  │ Collections: 567  │ Media: 8k││
│ └──────────────────────────────────────────────────────────────┘│
│                                                                 │
│ ┌──────────────────────────────────────────────────────────────┐│
│ │ Activity (Last 30 Days)                           [View All] ││
│ │ ▓▓▓▓▓▓▓░░░▓▓▓▓▓▓▓▓▓▓▓▓▓▓▓▓▓▓▓▓░░░░░░▓▓▓▓▓▓▓▓▓▓▓▓▓▓▓▓▓▓▓▓▓▓ ││
│ │ 12.4k API calls │ 1.2k content edits │ 234 logins           ││
│ └──────────────────────────────────────────────────────────────┘│
│                                                                 │
└─────────────────────────────────────────────────────────────────┘
```

## Tenant Overview

```
/admin/reports/tenants

┌─────────────────────────────────────────────────────────────────┐
│ Tenant Report                    [Export CSV] [Export JSON]     │
├─────────────────────────────────────────────────────────────────┤
│ Filter: [All Tenants ▾]  Period: [Last 30 days ▾]  [Refresh]   │
├─────────────────────────────────────────────────────────────────┤
│                                                                 │
│ Tenant          Envs  Users  Pages  Posts  Colls  Media  Audit │
│ ─────────────────────────────────────────────────────────────── │
│ Acme Corp       3     12     156    234    45     1.2k   5.4k  │
│ ├─ Development  -     -      52     78     15     400    1.8k  │
│ ├─ Staging      -     -      52     78     15     400    1.8k  │
│ └─ Production   -     -      52     78     15     400    1.8k  │
│                                                                 │
│ Beta Inc        3     8      89     123    23     560    3.2k  │
│ ├─ Development  -     -      30     41     8      187    1.1k  │
│ ├─ Staging      -     -      30     41     8      187    1.1k  │
│ └─ Production   -     -      29     41     7      186    1.0k  │
│                                                                 │
│ Gamma LLC       2     5      45     67     12     234    1.5k  │
│ ├─ Development  -     -      23     34     6      117    750   │
│ └─ Production   -     -      22     33     6      117    750   │
│                                                                 │
│ ─────────────────────────────────────────────────────────────── │
│ TOTALS          8     25     290    424    80     1.99k  10.1k │
└─────────────────────────────────────────────────────────────────┘
```

## API Endpoints

### Platform Stats

```typescript
// GET /api/admin/reports/platform-stats

interface PlatformStats {
  tenants: {
    total: number;
    newThisMonth: number;
    active: number; // Had activity in last 30 days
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
  content: {
    pages: number;
    posts: number;
    collectionItems: number;
    media: number;
  };
  activity: {
    apiCallsLast30Days: number;
    contentEditsLast30Days: number;
    loginsLast30Days: number;
  };
}
```

### Tenant Report

```typescript
// GET /api/admin/reports/tenants?period=30d&expand=environments

interface TenantReport {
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

interface TenantStats {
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

  // If expand=environments
  environments?: EnvironmentStats[];
}

interface EnvironmentStats {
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
```

### Activity Report

```typescript
// GET /api/admin/reports/activity?period=30d&groupBy=day

interface ActivityReport {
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
```

## Service Implementation

```typescript
// src/services/reports.service.ts

export class ReportsService {
  async getPlatformStats(): Promise<PlatformStats> {
    const now = new Date();
    const startOfMonth = startOfMonth(now);
    const thirtyDaysAgo = subDays(now, 30);
    const today = startOfDay(now);
    const weekAgo = subDays(now, 7);

    const [
      tenantCount,
      newTenants,
      activeTenants,
      envCounts,
      userCount,
      newUsers,
      activeToday,
      activeThisWeek,
      superAdminCount,
      contentCounts,
      activityCounts,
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
        _count: true,
      }),

      // Users
      prisma.user.count(),
      prisma.user.count({
        where: { createdAt: { gte: startOfMonth } },
      }),
      prisma.session.count({
        where: { createdAt: { gte: today } },
      }),
      prisma.session.count({
        where: { createdAt: { gte: weekAgo } },
      }),
      prisma.user.count({
        where: { isSuperAdmin: true },
      }),

      // Content (from CMS database)
      this.getContentCounts(),

      // Activity
      this.getActivityCounts(thirtyDaysAgo),
    ]);

    return {
      tenants: {
        total: tenantCount,
        newThisMonth: newTenants,
        active: activeTenants,
      },
      environments: {
        total: envCounts.reduce((sum, e) => sum + e._count, 0),
        byType: {
          development: envCounts.find(e => e.type === 'DEVELOPMENT')?._count || 0,
          staging: envCounts.find(e => e.type === 'STAGING')?._count || 0,
          production: envCounts.find(e => e.type === 'PRODUCTION')?._count || 0,
        },
      },
      users: {
        total: userCount,
        newThisMonth: newUsers,
        activeToday,
        activeThisWeek,
        superAdmins: superAdminCount,
      },
      content: contentCounts,
      activity: activityCounts,
    };
  }

  async getTenantReport(options: TenantReportOptions): Promise<TenantReport> {
    const tenants = await prisma.tenant.findMany({
      include: {
        _count: {
          select: {
            environments: true,
            members: true,
          },
        },
        environments: options.expand === 'environments' ? true : false,
      },
    });

    const tenantStats = await Promise.all(
      tenants.map(async (tenant) => {
        const stats = await this.getTenantStats(tenant.id);

        let environments: EnvironmentStats[] | undefined;
        if (options.expand === 'environments') {
          environments = await Promise.all(
            tenant.environments.map(env => this.getEnvironmentStats(env.id))
          );
        }

        return {
          id: tenant.id,
          name: tenant.name,
          slug: tenant.slug,
          createdAt: tenant.createdAt,
          stats,
          environments,
        };
      })
    );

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
      { tenants: 0, environments: 0, users: 0, pages: 0, posts: 0, collectionItems: 0, media: 0, auditLogs: 0 }
    );

    return { tenants: tenantStats, totals };
  }

  private async getTenantStats(tenantId: string) {
    // Query CMS database for content counts
    const [pages, posts, collectionItems, media, auditLogs, environments, users] =
      await Promise.all([
        cmsDb.page.count({ where: { tenantId } }),
        cmsDb.post.count({ where: { tenantId } }),
        cmsDb.collectionItem.count({ where: { tenantId } }),
        cmsDb.media.count({ where: { tenantId } }),
        prisma.auditLog.count({ where: { tenantId } }),
        prisma.environment.count({ where: { tenantId } }),
        prisma.tenantMember.count({ where: { tenantId } }),
      ]);

    return { pages, posts, collectionItems, media, auditLogs, environments, users };
  }

  private async getEnvironmentStats(environmentId: string) {
    const [pages, posts, collectionItems, media, auditLogs] = await Promise.all([
      cmsDb.page.count({ where: { environmentId } }),
      cmsDb.post.count({ where: { environmentId } }),
      cmsDb.collectionItem.count({ where: { environmentId } }),
      cmsDb.media.count({ where: { environmentId } }),
      prisma.auditLog.count({ where: { environmentId } }),
    ]);

    return { pages, posts, collectionItems, media, auditLogs };
  }
}
```

## Dashboard Components

### Stats Card

```typescript
// src/components/admin/stats-card.tsx

interface StatsCardProps {
  title: string;
  value: number | string;
  subtitle?: string;
  icon?: React.ReactNode;
  trend?: {
    value: number;
    label: string;
    direction: 'up' | 'down' | 'neutral';
  };
}

export function StatsCard({ title, value, subtitle, icon, trend }: StatsCardProps) {
  return (
    <Card>
      <CardContent className="p-6">
        <div className="flex items-center justify-between">
          <div>
            <p className="text-sm font-medium text-muted-foreground">{title}</p>
            <p className="text-3xl font-bold">{value}</p>
            {subtitle && (
              <p className="text-sm text-muted-foreground">{subtitle}</p>
            )}
            {trend && (
              <p className={cn(
                "text-sm flex items-center gap-1",
                trend.direction === 'up' && "text-green-600",
                trend.direction === 'down' && "text-red-600"
              )}>
                {trend.direction === 'up' ? <TrendingUp className="h-4 w-4" /> : <TrendingDown className="h-4 w-4" />}
                {trend.value > 0 && '+'}{trend.value} {trend.label}
              </p>
            )}
          </div>
          {icon && (
            <div className="p-3 bg-muted rounded-lg">
              {icon}
            </div>
          )}
        </div>
      </CardContent>
    </Card>
  );
}
```

### Activity Chart

```typescript
// src/components/admin/activity-chart.tsx

import { AreaChart, Area, XAxis, YAxis, Tooltip, ResponsiveContainer } from 'recharts';

export function ActivityChart({ data }: { data: ActivityByDay[] }) {
  return (
    <Card>
      <CardHeader>
        <CardTitle>Activity (Last 30 Days)</CardTitle>
      </CardHeader>
      <CardContent>
        <div className="h-64">
          <ResponsiveContainer width="100%" height="100%">
            <AreaChart data={data}>
              <XAxis dataKey="date" tickFormatter={formatDate} />
              <YAxis />
              <Tooltip />
              <Area
                type="monotone"
                dataKey="apiCalls"
                stroke="#3b82f6"
                fill="#3b82f680"
                name="API Calls"
              />
              <Area
                type="monotone"
                dataKey="contentEdits"
                stroke="#8b5cf6"
                fill="#8b5cf680"
                name="Content Edits"
              />
            </AreaChart>
          </ResponsiveContainer>
        </div>
      </CardContent>
    </Card>
  );
}
```

### Tenant Table

```typescript
// src/components/admin/tenant-report-table.tsx

export function TenantReportTable({ data, expanded }: Props) {
  return (
    <Table>
      <TableHeader>
        <TableRow>
          <TableHead>Tenant</TableHead>
          <TableHead className="text-right">Envs</TableHead>
          <TableHead className="text-right">Users</TableHead>
          <TableHead className="text-right">Pages</TableHead>
          <TableHead className="text-right">Posts</TableHead>
          <TableHead className="text-right">Collections</TableHead>
          <TableHead className="text-right">Media</TableHead>
          <TableHead className="text-right">Audit Logs</TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        {data.tenants.map((tenant) => (
          <>
            <TableRow key={tenant.id}>
              <TableCell className="font-medium">
                <Link href={`/admin/tenants/${tenant.id}`}>
                  {tenant.name}
                </Link>
              </TableCell>
              <TableCell className="text-right">{tenant.stats.environments}</TableCell>
              <TableCell className="text-right">{tenant.stats.users}</TableCell>
              <TableCell className="text-right">{tenant.stats.pages}</TableCell>
              <TableCell className="text-right">{tenant.stats.posts}</TableCell>
              <TableCell className="text-right">{tenant.stats.collectionItems}</TableCell>
              <TableCell className="text-right">{formatNumber(tenant.stats.media)}</TableCell>
              <TableCell className="text-right">{formatNumber(tenant.stats.auditLogs)}</TableCell>
            </TableRow>
            {expanded && tenant.environments?.map((env) => (
              <TableRow key={env.id} className="bg-muted/50">
                <TableCell className="pl-8">
                  <span className="flex items-center gap-2">
                    <EnvironmentDot type={env.type} />
                    {env.name}
                  </span>
                </TableCell>
                <TableCell className="text-right">-</TableCell>
                <TableCell className="text-right">-</TableCell>
                <TableCell className="text-right">{env.stats.pages}</TableCell>
                <TableCell className="text-right">{env.stats.posts}</TableCell>
                <TableCell className="text-right">{env.stats.collectionItems}</TableCell>
                <TableCell className="text-right">{formatNumber(env.stats.media)}</TableCell>
                <TableCell className="text-right">{formatNumber(env.stats.auditLogs)}</TableCell>
              </TableRow>
            ))}
          </>
        ))}
        <TableRow className="font-bold bg-muted">
          <TableCell>TOTALS</TableCell>
          <TableCell className="text-right">{data.totals.environments}</TableCell>
          <TableCell className="text-right">{data.totals.users}</TableCell>
          <TableCell className="text-right">{data.totals.pages}</TableCell>
          <TableCell className="text-right">{data.totals.posts}</TableCell>
          <TableCell className="text-right">{data.totals.collectionItems}</TableCell>
          <TableCell className="text-right">{formatNumber(data.totals.media)}</TableCell>
          <TableCell className="text-right">{formatNumber(data.totals.auditLogs)}</TableCell>
        </TableRow>
      </TableBody>
    </Table>
  );
}
```

## Export Functionality

```typescript
// src/lib/export.ts

export function exportToCSV(data: TenantReport, filename: string) {
  const rows = [
    ['Tenant', 'Environments', 'Users', 'Pages', 'Posts', 'Collections', 'Media', 'Audit Logs'],
    ...data.tenants.map(t => [
      t.name,
      t.stats.environments,
      t.stats.users,
      t.stats.pages,
      t.stats.posts,
      t.stats.collectionItems,
      t.stats.media,
      t.stats.auditLogs,
    ]),
    ['TOTALS', data.totals.environments, data.totals.users, data.totals.pages, data.totals.posts, data.totals.collectionItems, data.totals.media, data.totals.auditLogs],
  ];

  const csv = rows.map(row => row.join(',')).join('\n');
  downloadFile(csv, `${filename}.csv`, 'text/csv');
}

export function exportToJSON(data: TenantReport, filename: string) {
  const json = JSON.stringify(data, null, 2);
  downloadFile(json, `${filename}.json`, 'application/json');
}
```

## Deliverables

1. Platform overview dashboard
2. Tenant report with environment breakdown
3. Activity report with charts
4. Stats card components
5. Report service with aggregations
6. Export functionality (CSV, JSON)
7. API endpoints for all reports
8. Test suite

## Acceptance Criteria

- [ ] Platform stats show total tenants, users, content
- [ ] Tenant report lists all tenants with counts
- [ ] Environment breakdown shows per-env content
- [ ] Activity chart shows 30-day trend
- [ ] Export to CSV works
- [ ] Export to JSON works
- [ ] Data refreshes on demand
- [ ] Large datasets paginate properly
- [ ] Only super admins can access reports
- [ ] Reports load within 3 seconds
