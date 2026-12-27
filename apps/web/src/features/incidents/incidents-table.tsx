'use client';

import { type IncidentListItemDto, IncidentStatus } from '@pulsewatch/shared';
import type { ColumnDef } from '@tanstack/react-table';
import { CircleCheck } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { useMemo } from 'react';
import { EmptyState } from '@/components/feedback/empty-state';
import { ErrorState } from '@/components/feedback/error-state';
import { StatusBadge } from '@/components/feedback/status-badge';
import { DataTable } from '@/components/tables/data-table';
import { DataTablePagination } from '@/components/tables/data-table-pagination';
import { SegmentedControl } from '@/components/ui/segmented-control';
import { parseEnumParam, parsePageParam, useUrlState } from '@/hooks/use-url-state';
import { formatDateTime } from '@/lib/date';
import { formatDuration, formatRelative } from '@/lib/format';
import { incidentDurationSeconds, useIncidents, useNow } from './hooks';

const PAGE_SIZE = 20;
type Tab = 'all' | 'open' | 'resolved';
const TABS: { value: Tab; label: string; status?: IncidentStatus }[] = [
  { value: 'all', label: 'All' },
  { value: 'open', label: 'Open', status: IncidentStatus.OPEN },
  { value: 'resolved', label: 'Resolved', status: IncidentStatus.RESOLVED },
];

const time = (iso: string | null) =>
  iso ? (
    <time dateTime={iso} title={formatDateTime(iso)}>
      {formatRelative(iso)}
    </time>
  ) : (
    <span className="text-muted-foreground">—</span>
  );

function columns(now: number): ColumnDef<IncidentListItemDto, unknown>[] {
  return [
    {
      id: 'title',
      header: 'Incident',
      cell: ({ row }) => (
        <div className="max-w-32 min-w-0 sm:max-w-xs">
          <p className="truncate font-medium">{row.original.title}</p>
          <p className="line-clamp-1 text-xs text-muted-foreground" title={row.original.cause}>
            {row.original.cause}
          </p>
        </div>
      ),
    },
    {
      id: 'monitor',
      header: 'Monitor',
      cell: ({ row }) => row.original.monitor.name,
      meta: { className: 'hidden md:table-cell' },
    },
    {
      id: 'startedAt',
      header: 'Started',
      cell: ({ row }) => time(row.original.startedAt),
      // "59 minutes ago" may wrap on phones rather than push the status off screen.
      meta: { className: 'whitespace-normal sm:whitespace-nowrap' },
    },
    {
      id: 'resolvedAt',
      header: 'Resolved',
      cell: ({ row }) => time(row.original.resolvedAt),
      meta: { className: 'hidden lg:table-cell' },
    },
    {
      id: 'duration',
      header: 'Duration',
      cell: ({ row }) => (
        <span className="tabular-nums">
          {formatDuration(incidentDurationSeconds(row.original, now))}
        </span>
      ),
      meta: { className: 'hidden sm:table-cell' },
    },
    {
      id: 'severity',
      header: 'Severity',
      cell: ({ row }) => <StatusBadge status={row.original.severity} />,
      meta: { className: 'hidden sm:table-cell' },
    },
    {
      id: 'status',
      header: 'Status',
      cell: ({ row }) => <StatusBadge status={row.original.status} />,
    },
  ];
}

/** Incidents list. Tab (`?status=open|resolved`) and page live in the URL. */
export function IncidentsTable() {
  const router = useRouter();
  const { searchParams, setParams } = useUrlState();
  const tab = parseEnumParam<Tab>(searchParams.get('status'), ['all', 'open', 'resolved'], 'all');
  const page = parsePageParam(searchParams.get('page'));

  const incidents = useIncidents({
    page,
    limit: PAGE_SIZE,
    status: TABS.find((t) => t.value === tab)?.status,
  });
  const rows = incidents.data?.data ?? [];
  // Open incidents show a duration that keeps counting.
  const now = useNow(rows.some((i) => i.status === IncidentStatus.OPEN));
  const cols = useMemo(() => columns(now), [now]);

  return (
    <div className="space-y-4">
      <SegmentedControl
        label="Filter incidents"
        value={tab}
        options={TABS}
        onChange={(v) => setParams({ status: v === 'all' ? null : v, page: null })}
      />

      {incidents.isError && !incidents.data ? (
        <ErrorState
          message="Could not load incidents."
          onRetry={() => void incidents.refetch()}
          retrying={incidents.isFetching}
        />
      ) : (
        <div className="rounded-lg border">
          <DataTable
            columns={cols}
            data={rows}
            getRowId={(i) => i.id}
            isLoading={!incidents.data}
            onRowClick={(i) => router.push(`/incidents/${i.id}`)}
            getRowLabel={(i) => `Open incident: ${i.title}`}
            caption="Incidents"
            emptyState={
              <EmptyState
                icon={CircleCheck}
                title={tab === 'open' ? 'No open incidents' : 'No incidents'}
                description={
                  tab === 'open'
                    ? 'Every monitor is healthy.'
                    : 'Incidents appear here when a monitor fails its checks.'
                }
                className="m-4"
              />
            }
          />
          {incidents.data && incidents.data.meta.total > 0 && (
            <DataTablePagination
              className="border-t px-4"
              meta={incidents.data.meta}
              onPageChange={(p) => setParams({ page: p === 1 ? null : p })}
            />
          )}
        </div>
      )}
    </div>
  );
}
