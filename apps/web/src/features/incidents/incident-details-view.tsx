'use client';

import { IncidentStatus, type MonitorCheckDto } from '@pulsewatch/shared';
import type { ColumnDef } from '@tanstack/react-table';
import { ArrowLeft } from 'lucide-react';
import Link from 'next/link';
import { type ReactNode, useState } from 'react';
import { EmptyState } from '@/components/feedback/empty-state';
import { ErrorState } from '@/components/feedback/error-state';
import { PageSkeleton } from '@/components/feedback/page-skeleton';
import { StatusBadge } from '@/components/feedback/status-badge';
import { PageHeader } from '@/components/layout/page-header';
import { DataTable } from '@/components/tables/data-table';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Skeleton } from '@/components/ui/skeleton';
import { CheckDetailSheet } from '@/features/monitors/check-detail-sheet';
import { ApiError } from '@/lib/api-client';
import { formatDateTime } from '@/lib/date';
import { formatDuration, formatMs, formatRelative } from '@/lib/format';
import { incidentDurationSeconds, useIncident, useIncidentEvents, useNow } from './hooks';
import { IncidentTimeline } from './incident-timeline';

const checkColumns: ColumnDef<MonitorCheckDto, unknown>[] = [
  {
    id: 'checkedAt',
    header: 'Time',
    cell: ({ row }) => (
      <time dateTime={row.original.checkedAt} title={formatDateTime(row.original.checkedAt)}>
        {formatDateTime(row.original.checkedAt)}
      </time>
    ),
  },
  {
    id: 'httpStatus',
    header: 'HTTP',
    cell: ({ row }) => <span className="tabular-nums">{row.original.httpStatus ?? '—'}</span>,
    // The error text names the status ("got 503"); phones need the room.
    meta: { className: 'hidden sm:table-cell' },
  },
  {
    id: 'responseTimeMs',
    header: 'Latency',
    cell: ({ row }) => (
      <span className="tabular-nums">{formatMs(row.original.responseTimeMs)}</span>
    ),
    meta: { className: 'hidden sm:table-cell' },
  },
  {
    id: 'error',
    header: 'Error',
    cell: ({ row }) => (
      <span
        className="block max-w-28 truncate text-muted-foreground sm:max-w-xs"
        title={row.original.errorMessage ?? ''}
      >
        {row.original.errorMessage ?? '—'}
      </span>
    ),
  },
];

function Field({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="space-y-1">
      <dt className="text-xs text-muted-foreground">{label}</dt>
      <dd className="text-sm">{children}</dd>
    </div>
  );
}

const absolute = (iso: string) => (
  <time dateTime={iso}>
    {formatDateTime(iso)} <span className="text-muted-foreground">({formatRelative(iso)})</span>
  </time>
);

export function IncidentDetailsView({ id }: { id: string }) {
  const incident = useIncident(id);
  const events = useIncidentEvents(id);
  const [openCheckId, setOpenCheckId] = useState<string | null>(null);
  const isOpen = incident.data?.status === IncidentStatus.OPEN;
  const now = useNow(isOpen);

  if (incident.isPending) return <PageSkeleton stats={4} />;

  if (incident.isError) {
    if (incident.error instanceof ApiError && incident.error.status === 404) {
      return (
        <EmptyState
          title="Incident not found"
          description="It may belong to a deleted monitor, or the link is wrong."
          action={
            <Button variant="outline" asChild>
              <Link href="/incidents">
                <ArrowLeft /> Back to incidents
              </Link>
            </Button>
          }
        />
      );
    }
    return <ErrorState onRetry={() => void incident.refetch()} retrying={incident.isFetching} />;
  }

  const i = incident.data;

  return (
    <div className="space-y-6">
      <PageHeader
        title={i.title}
        description={
          <span className="flex flex-wrap items-center gap-2">
            <StatusBadge status={i.status} />
            <StatusBadge status={i.severity} />
          </span>
        }
        actions={
          <Button variant="outline" asChild>
            <Link href="/incidents">
              <ArrowLeft /> All incidents
            </Link>
          </Button>
        }
      />

      <Card>
        <CardHeader>
          <CardTitle className="text-base">Summary</CardTitle>
        </CardHeader>
        <CardContent>
          <dl className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
            <Field label="Monitor">
              <Link
                href={`/monitors/${i.monitor.id}`}
                className="font-medium underline-offset-4 hover:underline"
              >
                {i.monitor.name}
              </Link>
              <span className="block truncate font-mono text-xs text-muted-foreground">
                {i.monitor.url}
              </span>
            </Field>
            <Field label="Cause">{i.cause}</Field>
            <Field label="Duration">
              <span className="tabular-nums">
                {formatDuration(incidentDurationSeconds(i, now))}
              </span>
              {isOpen && <span className="text-muted-foreground"> and counting</span>}
            </Field>
            <Field label="Started">{absolute(i.startedAt)}</Field>
            <Field label="Resolved">
              {i.resolvedAt ? (
                absolute(i.resolvedAt)
              ) : (
                <span className="text-muted-foreground">Not yet</span>
              )}
            </Field>
          </dl>
        </CardContent>
      </Card>

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-5">
        <Card className="lg:col-span-2">
          <CardHeader>
            <CardTitle className="text-base">Timeline</CardTitle>
          </CardHeader>
          <CardContent>
            {events.isError ? (
              <ErrorState
                compact
                message="Could not load the timeline."
                onRetry={() => void events.refetch()}
                retrying={events.isFetching}
              />
            ) : events.data ? (
              <IncidentTimeline events={events.data} />
            ) : (
              <div className="space-y-4">
                {Array.from({ length: 4 }, (_, n) => (
                  <Skeleton key={n} className="h-10 w-full" />
                ))}
              </div>
            )}
          </CardContent>
        </Card>

        <Card className="lg:col-span-3">
          <CardHeader>
            <CardTitle className="text-base">Failed checks</CardTitle>
            <CardDescription>
              During the incident, newest first
              {i.checksDuring.length === 50 ? ' (latest 50)' : ''}. Click one for diagnostics.
            </CardDescription>
          </CardHeader>
          <CardContent>
            <DataTable
              columns={checkColumns}
              data={i.checksDuring}
              getRowId={(c) => c.id}
              onRowClick={(c) => setOpenCheckId(c.id)}
              getRowLabel={(c) =>
                `Show diagnostics for the check at ${formatDateTime(c.checkedAt)}`
              }
              caption="Failed checks during the incident"
              emptyState={
                <p className="p-6 text-center text-sm text-muted-foreground">
                  No failed checks recorded (they may be older than the retention period).
                </p>
              }
            />
          </CardContent>
        </Card>
      </div>

      <CheckDetailSheet
        monitorId={i.monitor.id}
        checkId={openCheckId}
        onClose={() => setOpenCheckId(null)}
      />
    </div>
  );
}
