'use client';

import { useState, useEffect } from 'react';
import Link from 'next/link';
import {
  Building2,
  Server,
  Users,
  Activity,
  RefreshCw,
  ChevronRight,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { StatsCard, ActivityChart } from '@/components/admin';
import type { PlatformStats, ActivityReport } from '@/lib/reports';

export default function AdminDashboardPage() {
  const [stats, setStats] = useState<PlatformStats | null>(null);
  const [activity, setActivity] = useState<ActivityReport | null>(null);
  const [loading, setLoading] = useState(true);
  const [lastUpdated, setLastUpdated] = useState<Date | null>(null);

  async function fetchData() {
    setLoading(true);
    try {
      const [statsRes, activityRes] = await Promise.all([
        fetch('/api/admin/reports/platform-stats'),
        fetch('/api/admin/reports/activity?period=30d'),
      ]);

      if (statsRes.ok) {
        const data = await statsRes.json();
        setStats(data.stats);
      }

      if (activityRes.ok) {
        const data = await activityRes.json();
        setActivity(data);
      }

      setLastUpdated(new Date());
    } catch (error) {
      console.error('Failed to fetch dashboard data:', error);
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    fetchData();
  }, []);

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-2xl font-bold">Platform Overview</h1>
          <p className="text-muted-foreground">
            Monitor and manage the entire platform
          </p>
        </div>
        <div className="flex items-center gap-4">
          {lastUpdated && (
            <span className="text-sm text-muted-foreground">
              Last updated: {lastUpdated.toLocaleTimeString()}
            </span>
          )}
          <Button variant="outline" onClick={fetchData} disabled={loading}>
            <RefreshCw className={`h-4 w-4 mr-2 ${loading ? 'animate-spin' : ''}`} />
            Refresh
          </Button>
        </div>
      </div>

      {/* Stats Cards */}
      <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-4">
        <StatsCard
          title="Tenants"
          value={stats?.tenants.total ?? '-'}
          icon={<Building2 className="h-6 w-6 text-muted-foreground" />}
          trend={
            stats?.tenants.newThisMonth
              ? {
                  value: stats.tenants.newThisMonth,
                  label: 'this month',
                  direction: 'up',
                }
              : undefined
          }
        />
        <StatsCard
          title="Environments"
          value={stats?.environments.total ?? '-'}
          subtitle={
            stats
              ? `${stats.environments.byType.development} dev / ${stats.environments.byType.staging} staging / ${stats.environments.byType.production} prod`
              : undefined
          }
          icon={<Server className="h-6 w-6 text-muted-foreground" />}
        />
        <StatsCard
          title="Users"
          value={stats?.users.total ?? '-'}
          icon={<Users className="h-6 w-6 text-muted-foreground" />}
          trend={
            stats?.users.newThisMonth
              ? {
                  value: stats.users.newThisMonth,
                  label: 'this month',
                  direction: 'up',
                }
              : undefined
          }
        />
        <StatsCard
          title="Active Today"
          value={stats?.users.activeToday ?? '-'}
          subtitle={stats ? `${stats.users.activeThisWeek} this week` : undefined}
          icon={<Activity className="h-6 w-6 text-muted-foreground" />}
        />
      </div>

      {/* Activity Summary */}
      <Card>
        <CardHeader>
          <CardTitle>Activity Summary (Last 30 Days)</CardTitle>
          <CardDescription>
            Platform-wide activity metrics
          </CardDescription>
        </CardHeader>
        <CardContent>
          <div className="grid gap-4 md:grid-cols-3">
            <div className="p-4 rounded-lg bg-muted/50">
              <p className="text-sm text-muted-foreground">API Calls</p>
              <p className="text-2xl font-bold">
                {stats?.activity.apiCallsLast30Days.toLocaleString() ?? '-'}
              </p>
            </div>
            <div className="p-4 rounded-lg bg-muted/50">
              <p className="text-sm text-muted-foreground">Content Edits</p>
              <p className="text-2xl font-bold">
                {stats?.activity.contentEditsLast30Days.toLocaleString() ?? '-'}
              </p>
            </div>
            <div className="p-4 rounded-lg bg-muted/50">
              <p className="text-sm text-muted-foreground">User Logins</p>
              <p className="text-2xl font-bold">
                {stats?.activity.loginsLast30Days.toLocaleString() ?? '-'}
              </p>
            </div>
          </div>
        </CardContent>
      </Card>

      {/* Activity Chart */}
      {activity && activity.byDay.length > 0 && (
        <ActivityChart data={activity.byDay} />
      )}

      {/* Quick Links */}
      <div className="grid gap-4 md:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle>Reports</CardTitle>
            <CardDescription>
              Detailed platform reports and analytics
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-2">
            <Link
              href="/admin/reports/tenants"
              className="flex items-center justify-between p-3 rounded-lg hover:bg-muted transition-colors"
            >
              <div className="flex items-center gap-3">
                <Building2 className="h-5 w-5 text-muted-foreground" />
                <span>Tenant Report</span>
              </div>
              <ChevronRight className="h-4 w-4 text-muted-foreground" />
            </Link>
            <Link
              href="/admin/reports/activity"
              className="flex items-center justify-between p-3 rounded-lg hover:bg-muted transition-colors"
            >
              <div className="flex items-center gap-3">
                <Activity className="h-5 w-5 text-muted-foreground" />
                <span>Activity Report</span>
              </div>
              <ChevronRight className="h-4 w-4 text-muted-foreground" />
            </Link>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>Top Active Tenants</CardTitle>
            <CardDescription>
              Most active tenants this month
            </CardDescription>
          </CardHeader>
          <CardContent>
            {activity?.byTenant.slice(0, 5).map((tenant, index) => (
              <div
                key={tenant.tenantId}
                className="flex items-center justify-between py-2 border-b last:border-0"
              >
                <div className="flex items-center gap-3">
                  <span className="text-sm text-muted-foreground w-5">
                    {index + 1}.
                  </span>
                  <span>{tenant.tenantName}</span>
                </div>
                <span className="text-sm text-muted-foreground">
                  {tenant.apiCalls.toLocaleString()} actions
                </span>
              </div>
            )) ?? (
              <p className="text-center text-muted-foreground py-4">
                No activity data available
              </p>
            )}
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
