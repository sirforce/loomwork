'use client';

import { useMemo } from 'react';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';

interface ActivityByDay {
  date: string;
  apiCalls: number;
  contentEdits: number;
  logins: number;
}

interface ActivityChartProps {
  data: ActivityByDay[];
  title?: string;
}

export function ActivityChart({ data, title = 'Activity (Last 30 Days)' }: ActivityChartProps) {
  const normalizedData = useMemo(() => {
    const max = Math.max(
      ...data.map((d) => Math.max(d.apiCalls, d.contentEdits, d.logins)),
      1
    );

    return data.map((d) => ({
      ...d,
      apiCallsNorm: (d.apiCalls / max) * 100,
      contentEditsNorm: (d.contentEdits / max) * 100,
      loginsNorm: (d.logins / max) * 100,
    }));
  }, [data]);

  // Format date for display (e.g., "Jan 15")
  const formatDate = (dateStr: string) => {
    const date = new Date(dateStr);
    return date.toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
  };

  // Show a subset of x-axis labels
  const getXAxisLabels = () => {
    if (data.length <= 7) return data.map((d) => d.date);
    const step = Math.ceil(data.length / 7);
    return data.filter((_, i) => i % step === 0).map((d) => d.date);
  };

  const xAxisLabels = getXAxisLabels();

  return (
    <Card>
      <CardHeader>
        <CardTitle>{title}</CardTitle>
      </CardHeader>
      <CardContent>
        <div className="space-y-4">
          {/* Chart */}
          <div className="h-48 flex items-end gap-1">
            {normalizedData.map((d) => (
              <div
                key={d.date}
                className="flex-1 flex flex-col items-center gap-1 group"
                title={`${formatDate(d.date)}\nAPI: ${d.apiCalls}\nEdits: ${d.contentEdits}\nLogins: ${d.logins}`}
              >
                <div className="w-full flex items-end justify-center gap-px h-40">
                  {/* API Calls bar */}
                  <div
                    className="w-1/3 bg-blue-500 rounded-t transition-all hover:bg-blue-600"
                    style={{ height: `${d.apiCallsNorm}%`, minHeight: d.apiCalls > 0 ? '2px' : '0' }}
                  />
                  {/* Content Edits bar */}
                  <div
                    className="w-1/3 bg-purple-500 rounded-t transition-all hover:bg-purple-600"
                    style={{ height: `${d.contentEditsNorm}%`, minHeight: d.contentEdits > 0 ? '2px' : '0' }}
                  />
                  {/* Logins bar */}
                  <div
                    className="w-1/3 bg-green-500 rounded-t transition-all hover:bg-green-600"
                    style={{ height: `${d.loginsNorm}%`, minHeight: d.logins > 0 ? '2px' : '0' }}
                  />
                </div>
              </div>
            ))}
          </div>

          {/* X-axis labels */}
          <div className="flex justify-between text-xs text-muted-foreground">
            {xAxisLabels.map((date) => (
              <span key={date}>{formatDate(date)}</span>
            ))}
          </div>

          {/* Legend */}
          <div className="flex items-center justify-center gap-6 text-sm">
            <div className="flex items-center gap-2">
              <div className="w-3 h-3 bg-blue-500 rounded" />
              <span>API Calls</span>
            </div>
            <div className="flex items-center gap-2">
              <div className="w-3 h-3 bg-purple-500 rounded" />
              <span>Content Edits</span>
            </div>
            <div className="flex items-center gap-2">
              <div className="w-3 h-3 bg-green-500 rounded" />
              <span>Logins</span>
            </div>
          </div>
        </div>
      </CardContent>
    </Card>
  );
}
