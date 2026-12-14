'use client';

import { IncidentStatus } from '@pulsewatch/shared';
import { CircleCheck } from 'lucide-react';
import Link from 'next/link';
import { EmptyState } from '@/components/feedback/empty-state';
import { ErrorState } from '@/components/feedback/error-state';
import { StatusBadge } from '@/components/feedback/status-badge';
import { Button } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/skeleton';
import { formatDateTime } from '@/lib/date';
import { formatDuration, formatRelative } from '@/lib/format';
import { useRecentIncidents } from './hooks';
import { WidgetCard } from './widget-card';

export function RecentIncidents({ className }: { className?: string }) {
  const incidents = useRecentIncidents();

  return (
    <WidgetCard
      title="Recent incidents"
      className={className}
      action={
        <Button variant="ghost" size="sm" asChild>
          <Link href="/incidents">View all</Link>
        </Button>
      }
    >
      {incidents.isError ? (
        <ErrorState
          compact
          message="Could not load incidents."
          onRetry={() => void incidents.refetch()}
          retrying={incidents.isFetching}
        />
      ) : !incidents.data ? (
        <div className="space-y-3">
          {Array.from({ length: 5 }, (_, i) => (
            <Skeleton key={i} className="h-12 w-full" />
          ))}
        </div>
      ) : incidents.data.length === 0 ? (
        <EmptyState
          icon={CircleCheck}
          title="No incidents"
          description="All quiet."
          className="border-0 py-8"
        />
      ) : (
        <ul className="-mx-2 divide-y">
          {incidents.data.map((i) => (
            <li key={i.id}>
              <Link
                href={`/incidents/${i.id}`}
                className="flex items-start justify-between gap-3 rounded-md px-2 py-3 outline-none hover:bg-muted/50 focus-visible:ring-[3px] focus-visible:ring-ring/50"
              >
                <div className="min-w-0">
                  <p className="truncate text-sm font-medium">{i.title}</p>
                  <p className="text-xs text-muted-foreground">
                    <time dateTime={i.startedAt} title={formatDateTime(i.startedAt)}>
                      {formatRelative(i.startedAt)}
                    </time>
                    {i.status === IncidentStatus.RESOLVED &&
                      ` · lasted ${formatDuration(i.durationSeconds)}`}
                  </p>
                </div>
                <StatusBadge status={i.status} />
              </Link>
            </li>
          ))}
        </ul>
      )}
    </WidgetCard>
  );
}
