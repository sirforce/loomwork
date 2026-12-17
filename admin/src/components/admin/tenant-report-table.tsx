'use client';

import { useState } from 'react';
import Link from 'next/link';
import { ChevronDown, ChevronRight } from 'lucide-react';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import { Button } from '@/components/ui/button';
import type { TenantReport, TenantStats } from '@/lib/reports';

interface TenantReportTableProps {
  data: TenantReport;
  expanded?: boolean;
}

function formatNumber(num: number): string {
  if (num >= 1000000) {
    return `${(num / 1000000).toFixed(1)}M`;
  }
  if (num >= 1000) {
    return `${(num / 1000).toFixed(1)}k`;
  }
  return num.toString();
}

function EnvironmentDot({ type }: { type: string }) {
  const colors: Record<string, string> = {
    DEVELOPMENT: 'bg-green-500',
    STAGING: 'bg-yellow-500',
    PRODUCTION: 'bg-red-500',
  };

  return (
    <span
      className={`inline-block w-2 h-2 rounded-full ${colors[type] || 'bg-gray-500'}`}
    />
  );
}

function TenantRow({
  tenant,
  showEnvironments,
}: {
  tenant: TenantStats;
  showEnvironments: boolean;
}) {
  const [isExpanded, setIsExpanded] = useState(false);
  const hasEnvironments = tenant.environments && tenant.environments.length > 0;

  return (
    <>
      <TableRow className="hover:bg-muted/50">
        <TableCell className="font-medium">
          <div className="flex items-center gap-2">
            {showEnvironments && hasEnvironments && (
              <Button
                variant="ghost"
                size="icon"
                className="h-6 w-6"
                onClick={() => setIsExpanded(!isExpanded)}
              >
                {isExpanded ? (
                  <ChevronDown className="h-4 w-4" />
                ) : (
                  <ChevronRight className="h-4 w-4" />
                )}
              </Button>
            )}
            <Link
              href={`/admin/tenants/${tenant.id}`}
              className="hover:underline"
            >
              {tenant.name}
            </Link>
          </div>
        </TableCell>
        <TableCell className="text-right">{tenant.stats.environments}</TableCell>
        <TableCell className="text-right">{tenant.stats.users}</TableCell>
        <TableCell className="text-right">{tenant.stats.pages}</TableCell>
        <TableCell className="text-right">{tenant.stats.posts}</TableCell>
        <TableCell className="text-right">{tenant.stats.collectionItems}</TableCell>
        <TableCell className="text-right">{formatNumber(tenant.stats.media)}</TableCell>
        <TableCell className="text-right">{formatNumber(tenant.stats.auditLogs)}</TableCell>
      </TableRow>
      {isExpanded &&
        tenant.environments?.map((env) => (
          <TableRow key={env.id} className="bg-muted/30">
            <TableCell className="pl-12">
              <span className="flex items-center gap-2">
                <EnvironmentDot type={env.type} />
                {env.name}
              </span>
            </TableCell>
            <TableCell className="text-right text-muted-foreground">-</TableCell>
            <TableCell className="text-right text-muted-foreground">-</TableCell>
            <TableCell className="text-right">{env.stats.pages}</TableCell>
            <TableCell className="text-right">{env.stats.posts}</TableCell>
            <TableCell className="text-right">{env.stats.collectionItems}</TableCell>
            <TableCell className="text-right">{formatNumber(env.stats.media)}</TableCell>
            <TableCell className="text-right">{formatNumber(env.stats.auditLogs)}</TableCell>
          </TableRow>
        ))}
    </>
  );
}

export function TenantReportTable({ data, expanded = false }: TenantReportTableProps) {
  return (
    <div className="rounded-md border">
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
          {data.tenants.length === 0 ? (
            <TableRow>
              <TableCell colSpan={8} className="text-center text-muted-foreground py-8">
                No tenants found
              </TableCell>
            </TableRow>
          ) : (
            <>
              {data.tenants.map((tenant) => (
                <TenantRow
                  key={tenant.id}
                  tenant={tenant}
                  showEnvironments={expanded}
                />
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
            </>
          )}
        </TableBody>
      </Table>
    </div>
  );
}
