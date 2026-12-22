import type { Metadata } from 'next';
import { Suspense } from 'react';
import { PageSkeleton } from '@/components/feedback/page-skeleton';
import { IncidentDetailsView } from '@/features/incidents/incident-details-view';

export const metadata: Metadata = { title: 'Incident details' };

export default async function IncidentDetailsPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return (
    <Suspense fallback={<PageSkeleton stats={4} />}>
      <IncidentDetailsView id={id} />
    </Suspense>
  );
}
