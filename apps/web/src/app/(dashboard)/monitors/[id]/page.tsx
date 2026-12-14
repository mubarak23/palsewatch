import type { Metadata } from 'next';
import { Suspense } from 'react';
import { PageSkeleton } from '@/components/feedback/page-skeleton';
import { MonitorDetailsView } from '@/features/monitors/monitor-details-view';

export const metadata: Metadata = { title: 'Monitor details' };

export default async function MonitorDetailsPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return (
    <Suspense fallback={<PageSkeleton stats={6} />}>
      <MonitorDetailsView id={id} />
    </Suspense>
  );
}
