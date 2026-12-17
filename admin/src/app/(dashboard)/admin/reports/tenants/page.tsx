'use client';

import { useState, useEffect } from 'react';
import {
  Download,
  FileJson,
  FileSpreadsheet,
  RefreshCw,
  ChevronDown,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { Checkbox } from '@/components/ui/checkbox';
import { Label } from '@/components/ui/label';
import { TenantReportTable } from '@/components/admin';
import type { TenantReport } from '@/lib/reports';

export default function TenantReportPage() {
  const [report, setReport] = useState<TenantReport | null>(null);
  const [loading, setLoading] = useState(true);
  const [period, setPeriod] = useState<string>('all');
  const [showEnvironments, setShowEnvironments] = useState(false);
  const [lastUpdated, setLastUpdated] = useState<Date | null>(null);

  async function fetchReport() {
    setLoading(true);
    try {
      const params = new URLSearchParams();
      if (period !== 'all') {
        params.set('period', period);
      }
      if (showEnvironments) {
        params.set('expand', 'true');
      }

      const res = await fetch(`/api/admin/reports/tenants?${params}`);
      if (res.ok) {
        const data = await res.json();
        setReport(data);
        setLastUpdated(new Date());
      }
    } catch (error) {
      console.error('Failed to fetch tenant report:', error);
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    fetchReport();
  }, [period, showEnvironments]);

  async function handleExport(format: 'csv' | 'json') {
    const params = new URLSearchParams();
    if (period !== 'all') {
      params.set('period', period);
    }
    if (showEnvironments) {
      params.set('expand', 'true');
    }
    params.set('format', format);

    window.open(`/api/admin/reports/tenants?${params}`, '_blank');
  }

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-2xl font-bold">Tenant Report</h1>
          <p className="text-muted-foreground">
            Detailed breakdown of all tenants and their usage
          </p>
        </div>
        <div className="flex items-center gap-2">
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button variant="outline">
                <Download className="h-4 w-4 mr-2" />
                Export
                <ChevronDown className="h-4 w-4 ml-2" />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end">
              <DropdownMenuItem onClick={() => handleExport('csv')}>
                <FileSpreadsheet className="h-4 w-4 mr-2" />
                Export CSV
              </DropdownMenuItem>
              <DropdownMenuItem onClick={() => handleExport('json')}>
                <FileJson className="h-4 w-4 mr-2" />
                Export JSON
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        </div>
      </div>

      {/* Filters */}
      <Card>
        <CardHeader>
          <CardTitle>Filters</CardTitle>
          <CardDescription>
            Customize the report view
          </CardDescription>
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
                  <SelectItem value="all">All Time</SelectItem>
                  <SelectItem value="7d">Last 7 days</SelectItem>
                  <SelectItem value="30d">Last 30 days</SelectItem>
                  <SelectItem value="90d">Last 90 days</SelectItem>
                </SelectContent>
              </Select>
            </div>

            <div className="flex items-center gap-2">
              <Checkbox
                id="showEnvs"
                checked={showEnvironments}
                onCheckedChange={(checked) => setShowEnvironments(checked === true)}
              />
              <Label htmlFor="showEnvs">Show environment breakdown</Label>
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

      {/* Report Table */}
      <Card>
        <CardHeader>
          <CardTitle>All Tenants</CardTitle>
          <CardDescription>
            {report
              ? `${report.totals.tenants} tenants, ${report.totals.environments} environments, ${report.totals.users} users`
              : 'Loading...'}
          </CardDescription>
        </CardHeader>
        <CardContent>
          {report ? (
            <TenantReportTable data={report} expanded={showEnvironments} />
          ) : (
            <div className="flex items-center justify-center py-12">
              <RefreshCw className="h-6 w-6 animate-spin text-muted-foreground" />
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
