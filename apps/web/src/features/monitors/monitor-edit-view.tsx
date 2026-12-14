'use client';

import { ArrowLeft } from 'lucide-react';
import Link from 'next/link';
import { EmptyState } from '@/components/feedback/empty-state';
import { ErrorState } from '@/components/feedback/error-state';
import { PageSkeleton } from '@/components/feedback/page-skeleton';
import { PageHeader } from '@/components/layout/page-header';
import { Button } from '@/components/ui/button';
import { ApiError } from '@/lib/api-client';
import { useMonitor } from './hooks';
import { MonitorForm } from './monitor-form';

export function MonitorEditView({ id }: { id: string }) {
  const monitor = useMonitor(id);

  if (monitor.isPending) return <PageSkeleton stats={0} rows={8} />;
  if (monitor.isError) {
    return monitor.error instanceof ApiError && monitor.error.status === 404 ? (
      <EmptyState
        title="Monitor not found"
        action={
          <Button variant="outline" asChild>
            <Link href="/monitors">
              <ArrowLeft /> Back to monitors
            </Link>
          </Button>
        }
      />
    ) : (
      <ErrorState onRetry={() => void monitor.refetch()} retrying={monitor.isFetching} />
    );
  }

  return (
    <>
      <PageHeader title={`Edit ${monitor.data.name}`} description={monitor.data.url} />
      {/* key: reset the form if a different monitor loads into the same view */}
      <MonitorForm key={monitor.data.id} monitor={monitor.data} />
    </>
  );
}
