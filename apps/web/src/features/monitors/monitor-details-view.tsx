'use client';

import { METRICS_BUCKET_SECONDS, type MetricsRange } from '@pulsewatch/shared';
import { useQuery } from '@tanstack/react-query';
import { ArrowLeft, Siren } from 'lucide-react';
import Link from 'next/link';
import { useState } from 'react';
import { ResponseTimeChart } from '@/components/charts/response-time-chart';
import { UptimeBar } from '@/components/charts/uptime-bar';
import { EmptyState } from '@/components/feedback/empty-state';
import { ErrorState } from '@/components/feedback/error-state';
import { PageSkeleton } from '@/components/feedback/page-skeleton';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Skeleton } from '@/components/ui/skeleton';
import { METRICS_RANGES, RangeSelect } from '@/features/dashboard/range-select';
import { parseEnumParam, useUrlState } from '@/hooks/use-url-state';
import { ApiError } from '@/lib/api-client';
import { formatUptime } from '@/lib/format';
import { cn } from '@/lib/utils';
import { qk } from '@/lib/query-keys';
import { useLiveConnected } from '@/features/realtime/use-event-stream';
import { monitorsApi } from './api';
import { ChecksTable } from './checks-table';
import { useMonitorMetrics, useMonitorUptime } from './hooks';
import { MetricsGrid } from './metrics-grid';
import { MonitorHeader } from './monitor-header';

const RANGE_VALUES: MetricsRange[] = ['1h', '24h', '7d', '30d'];

export function MonitorDetailsView({ id }: { id: string }) {
  const { searchParams, setParams } = useUrlState();
  const range = parseEnumParam(searchParams.get('range'), RANGE_VALUES, '24h');
  const [waitingForCheck, setWaitingForCheck] = useState(false);
  const live = useLiveConnected();

  // A check-now result normally arrives as a `monitor.checked` event, which patches this
  // query; poll only while the live stream is down.
  const monitor = useQuery({
    queryKey: qk.monitors.detail(id),
    queryFn: () => monitorsApi.get(id),
    refetchInterval: waitingForCheck && !live ? 2000 : false,
  });
  const metrics = useMonitorMetrics(id, range);
  const uptime = useMonitorUptime(id);

  if (monitor.isPending) return <PageSkeleton stats={6} />;

  if (monitor.isError) {
    if (monitor.error instanceof ApiError && monitor.error.status === 404) {
      return (
        <EmptyState
          title="Monitor not found"
          description="It may have been deleted, or the link is wrong."
          action={
            <Button variant="outline" asChild>
              <Link href="/monitors">
                <ArrowLeft /> Back to monitors
              </Link>
            </Button>
          }
        />
      );
    }
    return <ErrorState onRetry={() => void monitor.refetch()} retrying={monitor.isFetching} />;
  }

  const m = monitor.data;

  return (
    <div className="space-y-6">
      <MonitorHeader monitor={m} onCheckWait={setWaitingForCheck} />

      {m.openIncidentId && (
        <Alert variant="destructive" className="border-status-down/40 bg-status-down/5">
          <Siren />
          <AlertTitle>{m.name} is down</AlertTitle>
          <AlertDescription>
            <Link
              href={`/incidents/${m.openIncidentId}`}
              className="font-medium underline underline-offset-4"
            >
              View the open incident
            </Link>
          </AlertDescription>
        </Alert>
      )}

      <div className="flex items-center justify-between gap-4">
        <h2 className="text-lg font-semibold">Performance</h2>
        <RangeSelect
          value={range}
          onChange={(r) => setParams({ range: r === '24h' ? null : r })}
          options={METRICS_RANGES}
        />
      </div>

      {metrics.isError && !metrics.data ? (
        <ErrorState compact onRetry={() => void metrics.refetch()} retrying={metrics.isFetching} />
      ) : (
        <MetricsGrid metrics={metrics.data} />
      )}

      <Card>
        <CardHeader>
          <CardTitle className="text-base">Response time</CardTitle>
          <CardDescription>Average with max (dashed); red dots mark failed checks.</CardDescription>
        </CardHeader>
        <CardContent>
          {metrics.isError && !metrics.data ? (
            <ErrorState compact onRetry={() => void metrics.refetch()} />
          ) : !metrics.data ? (
            <Skeleton className="h-[300px] w-full" />
          ) : metrics.data.totalChecks === 0 ? (
            <EmptyState title="No checks in this range" className="h-[300px] border-0" />
          ) : (
            // While another range loads, the previous one stays visible (dimmed) and keeps
            // its own axis labels.
            <div className={cn('transition-opacity', metrics.isPlaceholderData && 'opacity-50')}>
              <ResponseTimeChart
                data={metrics.data.series}
                range={metrics.data.range}
                secondary="maxMs"
                connectNulls={m.intervalSeconds > METRICS_BUCKET_SECONDS[metrics.data.range]}
              />
            </div>
          )}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle className="text-base">Uptime (90 days)</CardTitle>
          {uptime.data && (
            <CardDescription>
              24h {formatUptime(uptime.data.last24h)} · 7d {formatUptime(uptime.data.last7d)} · 30d{' '}
              {formatUptime(uptime.data.last30d)}
            </CardDescription>
          )}
        </CardHeader>
        <CardContent>
          {uptime.isError ? (
            <ErrorState compact onRetry={() => void uptime.refetch()} />
          ) : uptime.data ? (
            <UptimeBar days={uptime.data.daily} />
          ) : (
            <Skeleton className="h-8 w-full" />
          )}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle className="text-base">Checks</CardTitle>
          <CardDescription>Click a failed check to see diagnostics.</CardDescription>
        </CardHeader>
        <CardContent>
          <ChecksTable monitorId={id} />
        </CardContent>
      </Card>
    </div>
  );
}
