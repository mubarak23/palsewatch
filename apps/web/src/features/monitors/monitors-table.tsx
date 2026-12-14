'use client';

import {
  type MonitorDto,
  type MonitorListQuery,
  type MonitorSort,
  MonitorStatus,
} from '@pulsewatch/shared';
import type { ColumnDef, SortingState } from '@tanstack/react-table';
import { Activity, Plus, SearchX } from 'lucide-react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { EmptyState } from '@/components/feedback/empty-state';
import { ErrorState } from '@/components/feedback/error-state';
import { StatusBadge } from '@/components/feedback/status-badge';
import { DataTable } from '@/components/tables/data-table';
import { DataTableColumnHeader } from '@/components/tables/data-table-column-header';
import { DataTablePagination } from '@/components/tables/data-table-pagination';
import { DataTableToolbar } from '@/components/tables/data-table-toolbar';
import { sortingToSortParam, sortParamToSorting } from '@/components/tables/sorting';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip';
import { parseEnumParam, parsePageParam, useUrlState } from '@/hooks/use-url-state';
import { formatDateTime } from '@/lib/date';
import { formatMs, formatRelative, formatUptime } from '@/lib/format';
import { useMonitors } from './hooks';
import { MonitorActionsMenu } from './monitor-actions';

const SORTS = ['name', 'status', 'lastCheckedAt', 'responseTimeMs', 'uptime24h'] as const;
const SORT_VALUES = SORTS.flatMap((s) => [s, `-${s}`]) as MonitorSort[];

const STATUS_FILTERS: { value: '' | MonitorStatus; label: string }[] = [
  { value: '', label: 'All' },
  { value: MonitorStatus.UP, label: 'Up' },
  { value: MonitorStatus.DOWN, label: 'Down' },
  { value: MonitorStatus.PAUSED, label: 'Paused' },
  { value: MonitorStatus.PENDING, label: 'Pending' },
];

export const PAGE_SIZE = 20;

const columns: ColumnDef<MonitorDto, unknown>[] = [
  {
    id: 'name',
    accessorKey: 'name',
    header: ({ column }) => <DataTableColumnHeader column={column} title="Name" />,
    cell: ({ row }) => (
      <div className="min-w-0 max-w-[16rem] sm:max-w-xs">
        <p className="truncate font-medium">{row.original.name}</p>
        <p className="truncate font-mono text-xs text-muted-foreground" title={row.original.url}>
          {row.original.url}
        </p>
      </div>
    ),
  },
  {
    id: 'method',
    enableSorting: false,
    header: 'Method',
    cell: ({ row }) => (
      <Badge variant="outline" className="font-mono">
        {row.original.method}
      </Badge>
    ),
    meta: { className: 'hidden md:table-cell' },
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
    meta: { className: 'hidden sm:table-cell' },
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
    cell: ({ row }) => {
      const at = row.original.lastCheckedAt;
      if (!at) return <span className="text-muted-foreground">Never</span>;
      return (
        <Tooltip>
          <TooltipTrigger asChild>
            <time dateTime={at} className="text-muted-foreground">
              {formatRelative(at)}
            </time>
          </TooltipTrigger>
          <TooltipContent>{formatDateTime(at)}</TooltipContent>
        </Tooltip>
      );
    },
    meta: { className: 'hidden lg:table-cell' },
  },
  {
    id: 'actions',
    enableSorting: false,
    header: () => <span className="sr-only">Actions</span>,
    cell: ({ row }) => <MonitorActionsMenu monitor={row.original} />,
    meta: { className: 'w-12 text-right' },
  },
];

/** Monitors list. All state (search, status, sort, page) lives in the URL. */
export function MonitorsTable() {
  const router = useRouter();
  const { searchParams, setParams } = useUrlState();

  const search = searchParams.get('search') ?? '';
  const statusParam = searchParams.get('status');
  const status = (Object.values(MonitorStatus) as string[]).includes(statusParam ?? '')
    ? (statusParam as MonitorStatus)
    : undefined;
  const sort = parseEnumParam<MonitorSort>(searchParams.get('sort'), SORT_VALUES, 'name');
  const page = parsePageParam(searchParams.get('page'));

  const query: MonitorListQuery = {
    search: search || undefined,
    status,
    sort,
    page,
    limit: PAGE_SIZE,
  };
  const monitors = useMonitors(query);
  const sorting: SortingState = sortParamToSorting(sort);
  const filtered = !!search || !!status;

  const emptyState = filtered ? (
    <EmptyState
      icon={SearchX}
      title="No monitors match"
      description="Try a different search or status filter."
      className="m-4"
      action={
        <Button
          variant="outline"
          size="sm"
          onClick={() => setParams({ search: null, status: null, page: null })}
        >
          Clear filters
        </Button>
      }
    />
  ) : (
    <EmptyState
      icon={Activity}
      title="Monitor your first API"
      description="Add an endpoint and PulseWatch will check it on a schedule."
      className="m-4"
      action={
        <Button asChild>
          <Link href="/monitors/new">
            <Plus /> New monitor
          </Link>
        </Button>
      }
    />
  );

  return (
    <div className="space-y-4">
      <DataTableToolbar
        search={search}
        onSearchChange={(value) => setParams({ search: value, page: null }, { replace: true })}
        searchPlaceholder="Search by name or URL"
        filters={
          <div className="flex flex-wrap gap-1" role="group" aria-label="Filter by status">
            {STATUS_FILTERS.map((f) => {
              const active = (status ?? '') === f.value;
              return (
                <Button
                  key={f.label}
                  size="sm"
                  variant={active ? 'secondary' : 'ghost'}
                  aria-pressed={active}
                  onClick={() => setParams({ status: f.value, page: null })}
                >
                  {f.label}
                </Button>
              );
            })}
          </div>
        }
      />

      {monitors.isError && !monitors.data ? (
        <ErrorState
          message="We could not load your monitors."
          onRetry={() => void monitors.refetch()}
          retrying={monitors.isFetching}
        />
      ) : (
        <>
          <DataTable
            columns={columns}
            data={monitors.data?.data ?? []}
            getRowId={(m) => m.id}
            isLoading={monitors.isPending}
            sorting={sorting}
            onSortingChange={(updater) => {
              const next = typeof updater === 'function' ? updater(sorting) : updater;
              setParams({
                sort: sortingToSortParam(next) === 'name' ? null : sortingToSortParam(next),
                page: null,
              });
            }}
            onRowClick={(m) => router.push(`/monitors/${m.id}`)}
            getRowLabel={(m) => `Open ${m.name}`}
            emptyState={emptyState}
            caption="Monitors"
          />
          {monitors.data && monitors.data.meta.total > 0 && (
            <DataTablePagination
              meta={monitors.data.meta}
              onPageChange={(p) => setParams({ page: p === 1 ? null : p })}
            />
          )}
        </>
      )}
    </div>
  );
}
