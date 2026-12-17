'use client';

import { useState, useEffect } from 'react';
import { RefreshCw } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { Label } from '@/components/ui/label';
import { ActivityChart } from '@/components/admin';
import type { ActivityReport } from '@/lib/reports';

export default function ActivityReportPage() {
  const [report, setReport] = useState<ActivityReport | null>(null);
  const [loading, setLoading] = useState(true);
  const [period, setPeriod] = useState<string>('30d');
  const [lastUpdated, setLastUpdated] = useState<Date | null>(null);

  async function fetchReport() {
    setLoading(true);
    try {
      const params = new URLSearchParams({ period });
      const res = await fetch(`/api/admin/reports/activity?${params}`);
      if (res.ok) {
        const data = await res.json();
        setReport(data);
        setLastUpdated(new Date());
      }
    } catch (error) {
      console.error('Failed to fetch activity report:', error);
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    fetchReport();
  }, [period]);

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-2xl font-bold">Activity Report</h1>
          <p className="text-muted-foreground">
            Platform-wide activity trends and insights
          </p>
        </div>
      </div>

      {/* Filters */}
      <Card>
        <CardHeader>
          <CardTitle>Filters</CardTitle>
        </CardHeader>
        <CardContent>
          <div className="flex flex-wrap items-center gap-6">
            <div className="flex items-center gap-2">
              <Label htmlFor="period">Period:</Label>
              <Select value={period} onValueChange={setPeriod}>
                <SelectTrigger id="period" className="w-40">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="7d">Last 7 days</SelectItem>
                  <SelectItem value="30d">Last 30 days</SelectItem>
                  <SelectItem value="90d">Last 90 days</SelectItem>
                </SelectContent>
              </Select>
            </div>

            <div className="flex-1" />

            <div className="flex items-center gap-2">
              {lastUpdated && (
                <span className="text-sm text-muted-foreground">
                  Updated: {lastUpdated.toLocaleTimeString()}
                </span>
              )}
              <Button variant="outline" size="sm" onClick={fetchReport} disabled={loading}>
                <RefreshCw className={`h-4 w-4 mr-2 ${loading ? 'animate-spin' : ''}`} />
                Refresh
              </Button>
            </div>
          </div>
        </CardContent>
      </Card>

      {/* Activity Totals */}
      <div className="grid gap-4 md:grid-cols-3 lg:grid-cols-6">
        <Card>
          <CardContent className="pt-6">
            <p className="text-sm text-muted-foreground">API Calls</p>
            <p className="text-2xl font-bold">
              {report?.totals.apiCalls.toLocaleString() ?? '-'}
            </p>
          </CardContent>
        </Card>
        <Card>
          <CardContent className="pt-6">
            <p className="text-sm text-muted-foreground">Content Created</p>
            <p className="text-2xl font-bold">
              {report?.totals.contentCreated.toLocaleString() ?? '-'}
            </p>
          </CardContent>
        </Card>
        <Card>
          <CardContent className="pt-6">
            <p className="text-sm text-muted-foreground">Content Updated</p>
            <p className="text-2xl font-bold">
              {report?.totals.contentUpdated.toLocaleString() ?? '-'}
            </p>
          </CardContent>
        </Card>
        <Card>
          <CardContent className="pt-6">
            <p className="text-sm text-muted-foreground">Content Deleted</p>
            <p className="text-2xl font-bold">
              {report?.totals.contentDeleted.toLocaleString() ?? '-'}
            </p>
          </CardContent>
        </Card>
        <Card>
          <CardContent className="pt-6">
            <p className="text-sm text-muted-foreground">Logins</p>
            <p className="text-2xl font-bold">
              {report?.totals.logins.toLocaleString() ?? '-'}
            </p>
          </CardContent>
        </Card>
        <Card>
          <CardContent className="pt-6">
            <p className="text-sm text-muted-foreground">Failed Logins</p>
            <p className="text-2xl font-bold text-red-500">
              {report?.totals.failedLogins.toLocaleString() ?? '-'}
            </p>
          </CardContent>
        </Card>
      </div>

      {/* Activity Chart */}
      {report && report.byDay.length > 0 && (
        <ActivityChart
          data={report.byDay}
          title={`Activity Trend (Last ${period.replace('d', ' days')})`}
        />
      )}

      {/* Activity by Tenant */}
      <Card>
        <CardHeader>
          <CardTitle>Activity by Tenant</CardTitle>
          <CardDescription>
            Top tenants by activity volume
          </CardDescription>
        </CardHeader>
        <CardContent>
          <div className="space-y-4">
            {report?.byTenant.slice(0, 10).map((tenant, index) => {
              const maxActivity = report.byTenant[0]?.apiCalls || 1;
              const percentage = (tenant.apiCalls / maxActivity) * 100;

              return (
                <div key={tenant.tenantId} className="space-y-1">
                  <div className="flex items-center justify-between text-sm">
                    <span>
                      {index + 1}. {tenant.tenantName}
                    </span>
                    <span className="text-muted-foreground">
                      {tenant.apiCalls.toLocaleString()} actions
                    </span>
                  </div>
                  <div className="h-2 bg-muted rounded-full overflow-hidden">
                    <div
                      className="h-full bg-blue-500 rounded-full transition-all"
                      style={{ width: `${percentage}%` }}
                    />
                  </div>
                </div>
              );
            }) ?? (
              <p className="text-center text-muted-foreground py-4">
                No activity data available
              </p>
            )}
          </div>
        </CardContent>
      </Card>

      {/* Top Actions */}
      <Card>
        <CardHeader>
          <CardTitle>Top Actions</CardTitle>
          <CardDescription>
            Most frequent actions performed
          </CardDescription>
        </CardHeader>
        <CardContent>
          <div className="space-y-2">
            {report?.topActions.map((action, index) => (
              <div
                key={action.action}
                className="flex items-center justify-between py-2 border-b last:border-0"
              >
                <div className="flex items-center gap-3">
                  <span className="text-sm text-muted-foreground w-5">
                    {index + 1}.
                  </span>
                  <code className="text-sm bg-muted px-2 py-1 rounded">
                    {action.action}
                  </code>
                </div>
                <span className="text-sm text-muted-foreground">
                  {action.count.toLocaleString()}
                </span>
              </div>
            )) ?? (
              <p className="text-center text-muted-foreground py-4">
                No action data available
              </p>
            )}
          </div>
        </CardContent>
      </Card>
    </div>
  );
}
