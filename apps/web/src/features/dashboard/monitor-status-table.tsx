'use client';

import { CheckResult, type MonitorDto } from '@pulsewatch/shared';
import type { ColumnDef } from '@tanstack/react-table';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { Sparkline } from '@/components/charts/sparkline';
import { ErrorState } from '@/components/feedback/error-state';
import { StatusBadge } from '@/components/feedback/status-badge';
import { DataTable } from '@/components/tables/data-table';
import { Button } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/skeleton';
import { useMonitorChecks, useMonitors } from '@/features/monitors/hooks';
import { formatMs } from '@/lib/format';
import { WidgetCard } from './widget-card';

/** Last 20 checks, oldest → newest; failures become gaps (red dots). */
function MonitorSparkline({ monitorId }: { monitorId: string }) {
  const checks = useMonitorChecks(monitorId, { limit: 20 });
  if (!checks.data) return <Skeleton className="h-7 w-24" />;
  const values = [...checks.data.data]
    .reverse()
    .map((c) => (c.result === CheckResult.FAILURE ? null : c.responseTimeMs));
  return <Sparkline values={values} />;
}

const columns: ColumnDef<MonitorDto, unknown>[] = [
  {
    id: 'name',
    header: 'Monitor',
    cell: ({ row }) => (
      <span className="block max-w-32 truncate font-medium sm:max-w-48">{row.original.name}</span>
    ),
  },
  {
    id: 'status',
    header: 'Status',
    cell: ({ row }) => <StatusBadge status={row.original.status} />,
  },
  {
    id: 'latency',
    header: 'Latency',
    cell: ({ row }) => (
      <span className="tabular-nums">{formatMs(row.original.responseTimeMs)}</span>
    ),
  },
  {
    id: 'trend',
    header: 'Last 20 checks',
    cell: ({ row }) => <MonitorSparkline monitorId={row.original.id} />,
    meta: { className: 'hidden sm:table-cell' },
  },
];

/** Top 8 monitors, problems first (sorted by status). */
export function MonitorStatusTable({ className }: { className?: string }) {
  const router = useRouter();
  const monitors = useMonitors({ limit: 8, sort: 'status' });

  return (
    <WidgetCard
      title="Monitor status"
      className={className}
      action={
        <Button variant="ghost" size="sm" asChild>
          <Link href="/monitors">View all</Link>
        </Button>
      }
    >
      {monitors.isError && !monitors.data ? (
        <ErrorState
          compact
          message="Could not load monitors."
          onRetry={() => void monitors.refetch()}
          retrying={monitors.isFetching}
        />
      ) : (
        <DataTable
          columns={columns}
          data={monitors.data?.data ?? []}
          getRowId={(m) => m.id}
          isLoading={monitors.isPending}
          skeletonRows={8}
          onRowClick={(m) => router.push(`/monitors/${m.id}`)}
          getRowLabel={(m) => `Open ${m.name}`}
          caption="Monitor status"
        />
      )}
    </WidgetCard>
  );
}
