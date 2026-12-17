import { prisma } from '@/lib/db';
import type { AuditCategory, AuditOutcome, ActorType, Prisma } from '@prisma/client';

export interface AuditQueryParams {
  tenantId?: string;
  environmentId?: string;
  actorId?: string;
  actorType?: ActorType;
  action?: string;
  category?: AuditCategory;
  outcome?: AuditOutcome;
  resourceType?: string;
  resourceId?: string;
  startDate?: Date;
  endDate?: Date;
  search?: string;
  page?: number;
  pageSize?: number;
}

export interface AuditLogEntry {
  id: string;
  timestamp: Date;
  actorType: ActorType;
  actorId: string | null;
  actorEmail: string | null;
  action: string;
  category: AuditCategory;
  outcome: AuditOutcome;
  resourceType: string | null;
  resourceId: string | null;
  resourceName: string | null;
  tenantId: string | null;
  environmentId: string | null;
  ipAddress: string | null;
  userAgent: string | null;
  requestId: string | null;
  metadata: unknown;
}

export interface PaginatedAuditLogs {
  data: AuditLogEntry[];
  total: number;
  page: number;
  pageSize: number;
  totalPages: number;
}

/**
 * Query audit logs with filtering and pagination
 */
export async function queryAuditLogs(
  params: AuditQueryParams
): Promise<PaginatedAuditLogs> {
  const {
    tenantId,
    environmentId,
    actorId,
    actorType,
    action,
    category,
    outcome,
    resourceType,
    resourceId,
    startDate,
    endDate,
    search,
    page = 1,
    pageSize = 50,
  } = params;

  const where: Prisma.AuditLogWhereInput = {};

  if (tenantId) where.tenantId = tenantId;
  if (environmentId) where.environmentId = environmentId;
  if (actorId) where.actorId = actorId;
  if (actorType) where.actorType = actorType;
  if (action) where.action = { contains: action, mode: 'insensitive' };
  if (category) where.category = category;
  if (outcome) where.outcome = outcome;
  if (resourceType) where.resourceType = resourceType;
  if (resourceId) where.resourceId = resourceId;

  if (startDate || endDate) {
    where.timestamp = {};
    if (startDate) where.timestamp.gte = startDate;
    if (endDate) where.timestamp.lte = endDate;
  }

  if (search) {
    where.OR = [
      { action: { contains: search, mode: 'insensitive' } },
      { actorEmail: { contains: search, mode: 'insensitive' } },
      { resourceName: { contains: search, mode: 'insensitive' } },
      { resourceId: { contains: search, mode: 'insensitive' } },
    ];
  }

  const skip = (page - 1) * pageSize;

  const [logs, total] = await Promise.all([
    prisma.auditLog.findMany({
      where,
      orderBy: { timestamp: 'desc' },
      skip,
      take: pageSize,
    }),
    prisma.auditLog.count({ where }),
  ]);

  return {
    data: logs,
    total,
    page,
    pageSize,
    totalPages: Math.ceil(total / pageSize),
  };
}

/**
 * Get a single audit log entry by ID
 */
export async function getAuditLogById(
  id: string,
  tenantId?: string
): Promise<AuditLogEntry | null> {
  const where: Prisma.AuditLogWhereInput = { id };
  if (tenantId) where.tenantId = tenantId;

  return prisma.auditLog.findFirst({ where });
}

/**
 * Get audit statistics for a tenant
 */
export async function getAuditStats(
  tenantId: string,
  startDate?: Date,
  endDate?: Date
): Promise<{
  totalEvents: number;
  byCategory: Record<string, number>;
  byOutcome: Record<string, number>;
  recentActivity: AuditLogEntry[];
}> {
  const where: Prisma.AuditLogWhereInput = { tenantId };
  if (startDate || endDate) {
    where.timestamp = {};
    if (startDate) where.timestamp.gte = startDate;
    if (endDate) where.timestamp.lte = endDate;
  }

  const [totalEvents, categoryGroups, outcomeGroups, recentActivity] =
    await Promise.all([
      prisma.auditLog.count({ where }),
      prisma.auditLog.groupBy({
        by: ['category'],
        where,
        _count: { id: true },
      }),
      prisma.auditLog.groupBy({
        by: ['outcome'],
        where,
        _count: { id: true },
      }),
      prisma.auditLog.findMany({
        where,
        orderBy: { timestamp: 'desc' },
        take: 10,
      }),
    ]);

  const byCategory: Record<string, number> = {};
  for (const group of categoryGroups) {
    byCategory[group.category] = group._count.id;
  }

  const byOutcome: Record<string, number> = {};
  for (const group of outcomeGroups) {
    byOutcome[group.outcome] = group._count.id;
  }

  return {
    totalEvents,
    byCategory,
    byOutcome,
    recentActivity,
  };
}

/**
 * Export audit logs to CSV format
 */
export async function exportAuditLogsToCSV(
  params: AuditQueryParams
): Promise<string> {
  // Get all logs without pagination
  const result = await queryAuditLogs({
    ...params,
    page: 1,
    pageSize: 10000, // Max export size
  });

  const headers = [
    'Timestamp',
    'Actor Type',
    'Actor ID',
    'Actor Email',
    'Action',
    'Category',
    'Outcome',
    'Resource Type',
    'Resource ID',
    'Resource Name',
    'IP Address',
    'Request ID',
  ];

  const rows = result.data.map((log) => [
    log.timestamp.toISOString(),
    log.actorType,
    log.actorId || '',
    log.actorEmail || '',
    log.action,
    log.category,
    log.outcome,
    log.resourceType || '',
    log.resourceId || '',
    log.resourceName || '',
    log.ipAddress || '',
    log.requestId || '',
  ]);

  const csvContent = [
    headers.join(','),
    ...rows.map((row) =>
      row.map((cell) => `"${String(cell).replace(/"/g, '""')}"`).join(',')
    ),
  ].join('\n');

  return csvContent;
}

/**
 * Export audit logs to JSON format
 */
export async function exportAuditLogsToJSON(
  params: AuditQueryParams
): Promise<string> {
  const result = await queryAuditLogs({
    ...params,
    page: 1,
    pageSize: 10000,
  });

  return JSON.stringify(result.data, null, 2);
}
