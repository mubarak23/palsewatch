'use client';

import {
  CheckResult,
  type DashboardOverviewDto,
  type DashboardRange,
  type DashboardResponseTimesDto,
  DeliveryStatus,
  type IncidentEventDto,
  type IncidentListItemDto,
  IncidentSeverity,
  IncidentStatus,
  type MonitorCheckDto,
  type MonitorDto,
  MonitorStatus,
  type MonitorUptimeDto,
  type Paginated,
} from '@pulsewatch/shared';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import type { ColumnDef, SortingState } from '@tanstack/react-table';
import { Activity, CheckCircle2, Gauge, Siren, Trash2 } from 'lucide-react';
import { type ReactNode, useState } from 'react';
import { ResponseTimeChart } from '@/components/charts/response-time-chart';
import { Sparkline } from '@/components/charts/sparkline';
import { UptimeBar } from '@/components/charts/uptime-bar';
import { ConfirmDialog } from '@/components/feedback/confirm-dialog';
import { EmptyState } from '@/components/feedback/empty-state';
import { ErrorState } from '@/components/feedback/error-state';
import { PageSkeleton } from '@/components/feedback/page-skeleton';
import { StatusBadge } from '@/components/feedback/status-badge';
import { DataTable } from '@/components/tables/data-table';
import { DataTableColumnHeader } from '@/components/tables/data-table-column-header';
import { DataTablePagination } from '@/components/tables/data-table-pagination';
import { DataTableToolbar } from '@/components/tables/data-table-toolbar';
import { sortingToSortParam, sortParamToSorting } from '@/components/tables/sorting';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Skeleton } from '@/components/ui/skeleton';
import { DASHBOARD_RANGES, RangeSelect } from '@/features/dashboard/range-select';
import { StatCard } from '@/features/dashboard/stat-card';
import { IncidentTimeline } from '@/features/incidents/incident-timeline';
import { apiFetch } from '@/lib/api-client';
import { formatMs, formatRelative, formatUptime } from '@/lib/format';

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-base">{title}</CardTitle>
      </CardHeader>
      <CardContent>{children}</CardContent>
    </Card>
  );
}

const monitorColumns: ColumnDef<MonitorDto, unknown>[] = [
  {
    id: 'name',
    accessorKey: 'name',
    header: ({ column }) => <DataTableColumnHeader column={column} title="Name" />,
    cell: ({ row }) => (
      <div className="min-w-0">
        <p className="font-medium">{row.original.name}</p>
        <p className="max-w-56 truncate font-mono text-xs text-muted-foreground">
          {row.original.url}
        </p>
      </div>
    ),
  },
  {
    id: 'status',
    accessorKey: 'status',
    header: ({ column }) => <DataTableColumnHeader column={column} title="Status" />,
    cell: ({ row }) => <StatusBadge status={row.original.status} />,
  },
  {
    id: 'responseTimeMs',
    accessorKey: 'responseTimeMs',
    header: ({ column }) => <DataTableColumnHeader column={column} title="Response" />,
    cell: ({ row }) => (
      <span className="tabular-nums">{formatMs(row.original.responseTimeMs)}</span>
    ),
  },
  {
    id: 'uptime24h',
    accessorKey: 'uptimePercentage',
    header: ({ column }) => <DataTableColumnHeader column={column} title="Uptime 24h" />,
    cell: ({ row }) => (
      <span className="tabular-nums">{formatUptime(row.original.uptimePercentage)}</span>
    ),
    meta: { className: 'hidden md:table-cell' },
  },
  {
    id: 'lastCheckedAt',
    accessorKey: 'lastCheckedAt',
    header: ({ column }) => <DataTableColumnHeader column={column} title="Last checked" />,
    cell: ({ row }) => (
      <span className="text-muted-foreground">{formatRelative(row.original.lastCheckedAt)}</span>
    ),
    meta: { className: 'hidden lg:table-cell' },
  },
];

const STATUS_FILTERS = ['', ...Object.values(MonitorStatus)] as const;

export function ComponentGallery() {
  const [range, setRange] = useState<DashboardRange>('24h');
  const [search, setSearch] = useState('');
  const [status, setStatus] = useState<string>('');
  const [sort, setSort] = useState('name');
  const [page, setPage] = useState(1);
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [confirmPending, setConfirmPending] = useState(false);

  const overview = useQuery({
    queryKey: ['dev', 'overview', range],
    queryFn: () => apiFetch<DashboardOverviewDto>('/dashboard/overview', { query: { range } }),
  });
  const responseTimes = useQuery({
    queryKey: ['dev', 'response-times', range],
    queryFn: () =>
      apiFetch<DashboardResponseTimesDto>('/dashboard/response-times', { query: { range } }),
    placeholderData: keepPreviousData,
  });
  const monitors = useQuery({
    queryKey: ['dev', 'monitors', { search, status, sort, page }],
    queryFn: () =>
      apiFetch<Paginated<MonitorDto>>('/monitors', {
        query: { search, status, sort, page, limit: 5 },
      }),
    placeholderData: keepPreviousData,
  });
  const firstMonitorId = monitors.data?.data[0]?.id;
  const uptime = useQuery({
    queryKey: ['dev', 'uptime', firstMonitorId],
    queryFn: () => apiFetch<MonitorUptimeDto>(`/monitors/${firstMonitorId}/uptime`),
    enabled: !!firstMonitorId,
  });
  const checks = useQuery({
    queryKey: ['dev', 'checks', firstMonitorId],
    queryFn: () =>
      apiFetch<Paginated<MonitorCheckDto>>(`/monitors/${firstMonitorId}/checks`, {
        query: { limit: 20 },
      }),
    enabled: !!firstMonitorId,
  });
  const incidents = useQuery({
    queryKey: ['dev', 'incidents'],
    queryFn: () => apiFetch<IncidentListItemDto[]>('/dashboard/recent-incidents'),
  });
  const firstIncident = incidents.data?.[0];
  const events = useQuery({
    queryKey: ['dev', 'events', firstIncident?.id],
    queryFn: () => apiFetch<IncidentEventDto[]>(`/incidents/${firstIncident?.id}/events`),
    enabled: !!firstIncident,
  });

  const sorting: SortingState = sortParamToSorting(sort);
  const o = overview.data;

  return (
    <div className="space-y-6">
      <Section title="StatCard + RangeSelect">
        <div className="mb-4 flex justify-end">
          <RangeSelect value={range} onChange={setRange} options={DASHBOARD_RANGES} />
        </div>
        {overview.isError ? (
          <ErrorState
            compact
            onRetry={() => void overview.refetch()}
            retrying={overview.isFetching}
          />
        ) : (
          <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
            <StatCard
              label="Total monitors"
              value={o?.totalMonitors}
              icon={Activity}
              loading={!o}
            />
            <StatCard
              label="Operational"
              value={o ? `${o.upMonitors}/${o.totalMonitors}` : null}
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
          </div>
        )}
      </Section>

      <Section title="ResponseTimeChart (avg area + p95 dashed)">
        {responseTimes.isError ? (
          <ErrorState compact onRetry={() => void responseTimes.refetch()} />
        ) : !responseTimes.data ? (
          <Skeleton className="h-[300px] w-full" />
        ) : responseTimes.data.series.length === 0 ? (
          <EmptyState title="No checks in this range" className="h-[300px]" />
        ) : (
          <ResponseTimeChart data={responseTimes.data.series} range={range} />
        )}
      </Section>

      <Section title="DataTable + toolbar + pagination (server-side via MSW)">
        <div className="space-y-4">
          <DataTableToolbar
            search={search}
            onSearchChange={(v) => {
              setSearch(v);
              setPage(1);
            }}
            searchPlaceholder="Search monitors"
            filters={
              <div className="flex flex-wrap gap-1" role="group" aria-label="Status filter">
                {STATUS_FILTERS.map((s) => (
                  <Button
                    key={s || 'all'}
                    size="sm"
                    variant={status === s ? 'secondary' : 'ghost'}
                    aria-pressed={status === s}
                    onClick={() => {
                      setStatus(s);
                      setPage(1);
                    }}
                  >
                    {s ? s.charAt(0) + s.slice(1).toLowerCase() : 'All'}
                  </Button>
                ))}
              </div>
            }
          />
          {monitors.isError ? (
            <ErrorState onRetry={() => void monitors.refetch()} retrying={monitors.isFetching} />
          ) : (
            <>
              <DataTable
                columns={monitorColumns}
                data={monitors.data?.data ?? []}
                getRowId={(m) => m.id}
                isLoading={monitors.isPending}
                sorting={sorting}
                onSortingChange={(updater) => {
                  const next = typeof updater === 'function' ? updater(sorting) : updater;
                  setSort(sortingToSortParam(next) ?? 'name');
                }}
                emptyState={
                  <EmptyState
                    title="No monitors match"
                    description="Try a different search or filter."
                    className="border-0"
                  />
                }
                caption="Monitors"
              />
              {monitors.data && (
                <DataTablePagination meta={monitors.data.meta} onPageChange={setPage} />
              )}
            </>
          )}
        </div>
      </Section>

      <div className="grid gap-6 lg:grid-cols-2">
        <Section title={`UptimeBar (90 days) · ${monitors.data?.data[0]?.name ?? '…'}`}>
          {uptime.data ? (
            <UptimeBar days={uptime.data.daily} />
          ) : (
            <Skeleton className="h-8 w-full" />
          )}
        </Section>
        <Section title="Sparkline (last 20 checks)">
          {checks.data ? (
            <Sparkline
              width={240}
              height={48}
              values={[...checks.data.data]
                .reverse()
                .map((c) => (c.result === CheckResult.FAILURE ? null : c.responseTimeMs))}
            />
          ) : (
            <Skeleton className="h-12 w-60" />
          )}
        </Section>
      </div>

      <div className="grid gap-6 lg:grid-cols-2">
        <Section title={`IncidentTimeline · ${firstIncident?.title ?? '…'}`}>
          {events.data ? (
            <IncidentTimeline events={events.data} />
          ) : incidents.data?.length === 0 ? (
            <EmptyState title="No incidents" />
          ) : (
            <Skeleton className="h-64 w-full" />
          )}
        </Section>

        <Section title="StatusBadge">
          <div className="flex flex-wrap gap-2">
            {[
              ...Object.values(MonitorStatus),
              ...Object.values(CheckResult),
              ...Object.values(IncidentStatus),
              ...Object.values(IncidentSeverity),
              DeliveryStatus.SENT,
              DeliveryStatus.FAILED,
            ].map((s) => (
              <StatusBadge key={s} status={s} />
            ))}
          </div>
        </Section>
      </div>

      <div className="grid gap-6 lg:grid-cols-3">
        <Section title="EmptyState">
          <EmptyState
            icon={Activity}
            title="Monitor your first API"
            description="Add an endpoint and PulseWatch will start checking it."
            action={<Button size="sm">New monitor</Button>}
          />
        </Section>
        <Section title="ErrorState">
          <ErrorState onRetry={() => undefined} />
        </Section>
        <Section title="ConfirmDialog">
          <div className="flex h-full items-center justify-center py-12">
            <Button variant="destructive" onClick={() => setConfirmOpen(true)}>
              <Trash2 /> Delete monitor
            </Button>
          </div>
          <ConfirmDialog
            open={confirmOpen}
            onOpenChange={setConfirmOpen}
            title="Delete Payment API?"
            description="This removes the monitor and all of its check history. This cannot be undone."
            confirmLabel="Delete"
            destructive
            pending={confirmPending}
            onConfirm={() => {
              setConfirmPending(true);
              setTimeout(() => {
                setConfirmPending(false);
                setConfirmOpen(false);
              }, 1200);
            }}
          />
        </Section>
      </div>

      <Section title="PageSkeleton">
        <PageSkeleton rows={3} />
      </Section>
    </div>
  );
}
