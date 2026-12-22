'use client';

import { type AlertChannelDto, type AlertDeliveryDto, DeliveryStatus } from '@pulsewatch/shared';
import type { ColumnDef } from '@tanstack/react-table';
import { useEffect, useState } from 'react';
import { ErrorState } from '@/components/feedback/error-state';
import { StatusBadge } from '@/components/feedback/status-badge';
import { DataTable } from '@/components/tables/data-table';
import { DataTablePagination } from '@/components/tables/data-table-pagination';
import { Badge } from '@/components/ui/badge';
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from '@/components/ui/sheet';
import { formatDateTime } from '@/lib/date';
import { formatRelative } from '@/lib/format';
import { EVENT_LABELS } from './format';
import { useDeliveries } from './hooks';

const PAGE_SIZE = 10;

function DeliveryStatusBadge({ status }: { status: DeliveryStatus }) {
  // DeliveryStatus.PENDING shares its key with MonitorStatus.PENDING (amber, pulsing).
  return status === DeliveryStatus.PENDING ? (
    <Badge variant="outline">Retrying…</Badge>
  ) : (
    <StatusBadge status={status} />
  );
}

const columns: ColumnDef<AlertDeliveryDto, unknown>[] = [
  {
    id: 'createdAt',
    header: 'Time',
    cell: ({ row }) => (
      <time dateTime={row.original.createdAt} title={formatDateTime(row.original.createdAt)}>
        {formatRelative(row.original.createdAt)}
      </time>
    ),
  },
  {
    id: 'event',
    header: 'Event',
    cell: ({ row }) => (
      <span className="whitespace-nowrap">
        {EVENT_LABELS[row.original.event]}
        {row.original.isTest && (
          <Badge variant="secondary" className="ml-2">
            Test
          </Badge>
        )}
      </span>
    ),
  },
  {
    id: 'status',
    header: 'Status',
    cell: ({ row }) => <DeliveryStatusBadge status={row.original.status} />,
  },
  {
    id: 'detail',
    header: 'Details',
    cell: ({ row }) => {
      const d = row.original;
      const attempts = `${d.attempts} attempt${d.attempts === 1 ? '' : 's'}`;
      const code = d.responseCode ? ` · HTTP ${d.responseCode}` : '';
      return (
        <div className="max-w-xs text-xs text-muted-foreground">
          <p>
            {attempts}
            {code}
          </p>
          {d.error && (
            <p className="line-clamp-2 text-status-down" title={d.error}>
              {d.error}
            </p>
          )}
        </div>
      );
    },
  },
];

/** Paginated delivery history of one channel. */
export function DeliveryHistorySheet({
  channel,
  onClose,
}: {
  channel: AlertChannelDto | null;
  onClose: () => void;
}) {
  const [page, setPage] = useState(1);
  useEffect(() => setPage(1), [channel?.id]);
  const deliveries = useDeliveries(channel?.id ?? null, page, PAGE_SIZE);

  return (
    <Sheet open={!!channel} onOpenChange={(open) => !open && onClose()}>
      <SheetContent className="w-full sm:max-w-xl">
        <SheetHeader>
          <SheetTitle>Delivery history</SheetTitle>
          <SheetDescription>{channel?.name}</SheetDescription>
        </SheetHeader>
        <div className="space-y-2 overflow-y-auto px-4 pb-4">
          {deliveries.isError && !deliveries.data ? (
            <ErrorState
              compact
              message="Could not load the history."
              onRetry={() => void deliveries.refetch()}
              retrying={deliveries.isFetching}
            />
          ) : (
            <>
              <DataTable
                columns={columns}
                data={deliveries.data?.data ?? []}
                getRowId={(d) => d.id}
                isLoading={!deliveries.data}
                caption="Alert deliveries"
                emptyState={
                  <p className="p-6 text-center text-sm text-muted-foreground">
                    No deliveries yet. Use “Test” to send one.
                  </p>
                }
              />
              {deliveries.data && deliveries.data.meta.total > PAGE_SIZE && (
                <DataTablePagination meta={deliveries.data.meta} onPageChange={setPage} />
              )}
            </>
          )}
        </div>
      </SheetContent>
    </Sheet>
  );
}
