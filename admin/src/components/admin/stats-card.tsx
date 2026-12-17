'use client';

import { TrendingUp, TrendingDown } from 'lucide-react';
import { Card, CardContent } from '@/components/ui/card';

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
  className?: string;
}

export function StatsCard({
  title,
  value,
  subtitle,
  icon,
  trend,
  className,
}: StatsCardProps) {
  return (
    <Card className={className}>
      <CardContent className="p-6">
        <div className="flex items-center justify-between">
          <div className="space-y-1">
            <p className="text-sm font-medium text-muted-foreground">{title}</p>
            <p className="text-3xl font-bold">{value}</p>
            {subtitle && (
              <p className="text-sm text-muted-foreground">{subtitle}</p>
            )}
            {trend && (
              <p
                className={`text-sm flex items-center gap-1 ${
                  trend.direction === 'up'
                    ? 'text-green-600 dark:text-green-400'
                    : trend.direction === 'down'
                    ? 'text-red-600 dark:text-red-400'
                    : 'text-muted-foreground'
                }`}
              >
                {trend.direction === 'up' ? (
                  <TrendingUp className="h-4 w-4" />
                ) : trend.direction === 'down' ? (
                  <TrendingDown className="h-4 w-4" />
                ) : null}
                {trend.value > 0 && '+'}
                {trend.value} {trend.label}
              </p>
            )}
          </div>
          {icon && (
            <div className="p-3 bg-muted rounded-lg">{icon}</div>
          )}
        </div>
      </CardContent>
    </Card>
  );
}
