'use client';

import { ErrorState } from '@/components/feedback/error-state';
import { StatusBadge } from '@/components/feedback/status-badge';
import { Skeleton } from '@/components/ui/skeleton';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import { formatDateTime } from '@/lib/date';
import { formatMs, formatRelative } from '@/lib/format';
import Link from 'next/link';
import { useLatestChecks } from './hooks';
import { WidgetCard } from './widget-card';

export function LatestChecks({ className }: { className?: string }) {
  const checks = useLatestChecks();

  return (
    <WidgetCard title="Latest checks" className={className}>
      {checks.isError ? (
        <ErrorState
          compact
          message="Could not load checks."
          onRetry={() => void checks.refetch()}
          retrying={checks.isFetching}
        />
      ) : !checks.data ? (
        <div className="space-y-2">
          {Array.from({ length: 6 }, (_, i) => (
            <Skeleton key={i} className="h-8 w-full" />
          ))}
        </div>
      ) : checks.data.length === 0 ? (
        <p className="py-8 text-center text-sm text-muted-foreground">No checks yet.</p>
      ) : (
        <Table>
          <TableHeader>
            <TableRow className="hover:bg-transparent">
              <TableHead>Monitor</TableHead>
              <TableHead>Result</TableHead>
              <TableHead className="hidden sm:table-cell">HTTP</TableHead>
              <TableHead>Latency</TableHead>
              <TableHead className="hidden md:table-cell">When</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {checks.data.map((c) => (
              <TableRow key={c.id}>
                <TableCell>
                  <Link
                    href={`/monitors/${c.monitorId}`}
                    className="block max-w-28 truncate font-medium underline-offset-4 sm:max-w-40 hover:underline"
                  >
                    {c.monitorName}
                  </Link>
                </TableCell>
                <TableCell>
                  <StatusBadge status={c.result} />
                </TableCell>
                <TableCell className="hidden tabular-nums sm:table-cell">
                  {c.httpStatus ?? '—'}
                </TableCell>
                <TableCell className="tabular-nums">{formatMs(c.responseTimeMs)}</TableCell>
                <TableCell className="hidden text-muted-foreground md:table-cell">
                  <time dateTime={c.checkedAt} title={formatDateTime(c.checkedAt)}>
                    {formatRelative(c.checkedAt)}
                  </time>
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      )}
    </WidgetCard>
  );
}
