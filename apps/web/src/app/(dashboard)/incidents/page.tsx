import type { Metadata } from 'next';
import { Suspense } from 'react';
import { PageSkeleton } from '@/components/feedback/page-skeleton';
import { PageHeader } from '@/components/layout/page-header';
import { IncidentsTable } from '@/features/incidents/incidents-table';

export const metadata: Metadata = { title: 'Incidents' };

export default function IncidentsPage() {
  return (
    <>
      <PageHeader title="Incidents" description="Outages detected across your monitors." />
      <Suspense fallback={<PageSkeleton stats={0} />}>
        <IncidentsTable />
      </Suspense>
    </>
  );
}
