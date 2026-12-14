'use client';

import { CheckResult, type MonitorCheckDto } from '@pulsewatch/shared';
import type { ColumnDef } from '@tanstack/react-table';
import { useState } from 'react';
import { ErrorState } from '@/components/feedback/error-state';
import { StatusBadge } from '@/components/feedback/status-badge';
import { DataTable } from '@/components/tables/data-table';
import { DataTablePagination } from '@/components/tables/data-table-pagination';
import { Label } from '@/components/ui/label';
import { Switch } from '@/components/ui/switch';
import { formatDateTime } from '@/lib/date';
import { formatMs, formatRelative } from '@/lib/format';
import { CheckDetailSheet } from './check-detail-sheet';
import { useMonitorChecks } from './hooks';

const columns: ColumnDef<MonitorCheckDto, unknown>[] = [
  {
    id: 'checkedAt',
    header: 'Time',
    cell: ({ row }) => (
      <time dateTime={row.original.checkedAt} title={formatDateTime(row.original.checkedAt)}>
        {formatRelative(row.original.checkedAt)}
      </time>
    ),
  },
  {
    id: 'result',
    header: 'Result',
    cell: ({ row }) => <StatusBadge status={row.original.result} />,
  },
  {
    id: 'httpStatus',
    header: 'HTTP',
    cell: ({ row }) => <span className="tabular-nums">{row.original.httpStatus ?? '—'}</span>,
    meta: { className: 'hidden sm:table-cell' },
  },
  {
    id: 'responseTimeMs',
    header: 'Latency',
    cell: ({ row }) => (
      <span className="tabular-nums">{formatMs(row.original.responseTimeMs)}</span>
    ),
  },
  {
    id: 'error',
    header: 'Error',
    cell: ({ row }) => (
      <span
        className="line-clamp-1 max-w-xs text-muted-foreground"
        title={row.original.errorMessage ?? ''}
      >
        {row.original.errorMessage ?? '—'}
      </span>
    ),
    meta: { className: 'hidden md:table-cell' },
  },
];

const PAGE_SIZE = 10;

/** Paginated check history with a failures-only filter; failed rows open diagnostics. */
export function ChecksTable({ monitorId }: { monitorId: string }) {
  const [page, setPage] = useState(1);
  const [failuresOnly, setFailuresOnly] = useState(false);
  const [openCheckId, setOpenCheckId] = useState<string | null>(null);

  const checks = useMonitorChecks(monitorId, {
    page,
    limit: PAGE_SIZE,
    result: failuresOnly ? CheckResult.FAILURE : undefined,
  });

  return (
    <div className="space-y-3">
      <div className="flex items-center justify-end gap-2">
        <Switch
          id="failures-only"
          checked={failuresOnly}
          onCheckedChange={(v) => {
            setFailuresOnly(v);
            setPage(1);
          }}
        />
        <Label htmlFor="failures-only">Failures only</Label>
      </div>

      {checks.isError && !checks.data ? (
        <ErrorState compact onRetry={() => void checks.refetch()} retrying={checks.isFetching} />
      ) : (
        <>
          <DataTable
            columns={columns}
            data={checks.data?.data ?? []}
            getRowId={(c) => c.id}
            isLoading={checks.isPending}
            onRowClick={(c) => setOpenCheckId(c.id)}
            isRowClickable={(c) => c.result === CheckResult.FAILURE}
            getRowLabel={(c) => `Failed check ${formatRelative(c.checkedAt)}: show details`}
            emptyState={
              <p className="py-10 text-center text-sm text-muted-foreground">
                {failuresOnly ? 'No failed checks. Nice.' : 'No checks yet.'}
              </p>
            }
            caption="Check history"
          />
          {checks.data && checks.data.meta.total > 0 && (
            <DataTablePagination meta={checks.data.meta} onPageChange={setPage} />
          )}
        </>
      )}

      <CheckDetailSheet
        monitorId={monitorId}
        checkId={openCheckId}
        onClose={() => setOpenCheckId(null)}
      />
    </div>
  );
}
