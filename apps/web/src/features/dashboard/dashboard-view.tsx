'use client';

import type { DashboardRange } from '@pulsewatch/shared';
import { Activity, CheckCircle2, Gauge, Plus, Siren } from 'lucide-react';
import Link from 'next/link';
import { useEffect, useState } from 'react';
import { ResponseTimeChart } from '@/components/charts/response-time-chart';
import { EmptyState } from '@/components/feedback/empty-state';
import { ErrorState } from '@/components/feedback/error-state';
import { PageHeader } from '@/components/layout/page-header';
import { Button } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/skeleton';
import { parseEnumParam, useUrlState } from '@/hooks/use-url-state';
import { formatMs, formatUptime } from '@/lib/format';
import { cn } from '@/lib/utils';
import { useDashboardOverview, useResponseTimes } from './hooks';
import { LatestChecks } from './latest-checks';
import { MonitorStatusTable } from './monitor-status-table';
import { DASHBOARD_RANGES, RangeSelect } from './range-select';
import { RecentIncidents } from './recent-incidents';
import { StatCard } from './stat-card';
import { WidgetCard } from './widget-card';

const RANGE_VALUES: DashboardRange[] = ['24h', '7d', '30d'];

const newMonitorButton = (
  <Button asChild>
    <Link href="/monitors/new">
      <Plus /> New monitor
    </Link>
  </Button>
);

function ResponseTimeWidget({ range }: { range: DashboardRange }) {
  const series = useResponseTimes(range);
  // While a new range loads, the previous data stays (dimmed) with its own axis labels.
  const [shownRange, setShownRange] = useState(range);
  useEffect(() => {
    if (series.data && !series.isPlaceholderData) setShownRange(range);
  }, [series.data, series.isPlaceholderData, range]);
  return (
    <WidgetCard title="Response time (all monitors)">
      {series.isError && !series.data ? (
        <ErrorState
          compact
          message="Could not load response times."
          onRetry={() => void series.refetch()}
          retrying={series.isFetching}
        />
      ) : !series.data ? (
        <Skeleton className="h-[300px] w-full" />
      ) : series.data.series.every((p) => p.avgMs === null) ? (
        <p className="flex h-[300px] items-center justify-center text-sm text-muted-foreground">
          No response times in this range.
        </p>
      ) : (
        <div className={cn('transition-opacity', series.isPlaceholderData && 'opacity-50')}>
          <ResponseTimeChart data={series.data.series} range={shownRange} />
        </div>
      )}
    </WidgetCard>
  );
}

export function DashboardView() {
  const { searchParams, setParams } = useUrlState();
  const range = parseEnumParam(searchParams.get('range'), RANGE_VALUES, '24h');
  const overview = useDashboardOverview(range);
  const o = overview.data;

  const header = (
    <PageHeader
      title="Dashboard"
      description="Uptime, latency and incidents across all your monitors."
      actions={
        <>
          <RangeSelect
            value={range}
            onChange={(r) => setParams({ range: r === '24h' ? null : r })}
            options={DASHBOARD_RANGES}
          />
          {newMonitorButton}
        </>
      }
    />
  );

  if (o && o.totalMonitors === 0) {
    return (
      <>
        {header}
        <EmptyState
          icon={Activity}
          title="Monitor your first API"
          description="Register an HTTP endpoint and PulseWatch will check it on a schedule, track latency and alert you when it goes down."
          action={newMonitorButton}
          className="py-20"
        />
      </>
    );
  }

  return (
    <>
      {header}
      <div className="space-y-6">
        {overview.isError && !o ? (
          <ErrorState
            message="Could not load the overview."
            onRetry={() => void overview.refetch()}
            retrying={overview.isFetching}
          />
        ) : (
          <section aria-label="Summary" className="grid grid-cols-2 gap-4 lg:grid-cols-4">
            <StatCard
              label="Total monitors"
              value={o?.totalMonitors}
              icon={Activity}
              loading={!o}
            />
            <StatCard
              label="Operational"
              value={o ? `${o.upMonitors}/${o.totalMonitors}` : null}
              hint={o && o.pausedMonitors > 0 ? `${o.pausedMonitors} paused` : undefined}
              icon={CheckCircle2}
              accent="success"
              loading={!o}
            />
            <StatCard
              label={`Uptime (${range})`}
              value={formatUptime(o?.uptimePercentage)}
              hint={o ? `avg ${formatMs(o.avgResponseTimeMs)}` : undefined}
              icon={Gauge}
              loading={!o}
            />
            <StatCard
              label="Open incidents"
              value={o?.openIncidents}
              icon={Siren}
              accent={o && o.openIncidents > 0 ? 'danger' : 'default'}
              loading={!o}
            />
          </section>
        )}

        <ResponseTimeWidget range={range} />

        <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
          <MonitorStatusTable className="lg:col-span-2" />
          <RecentIncidents />
        </div>

        <LatestChecks />
      </div>
    </>
  );
}
