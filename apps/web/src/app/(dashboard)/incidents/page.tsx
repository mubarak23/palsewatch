import type { Metadata } from 'next';
import { PageHeader } from '@/components/layout/page-header';
import { PagePlaceholder } from '@/components/layout/page-placeholder';

export const metadata: Metadata = { title: 'Incidents' };

export default function IncidentsPage() {
  return (
    <>
      <PageHeader title="Incidents" description="Outages detected across your monitors." />
      <PagePlaceholder>Incidents table arrives in Phase 5.</PagePlaceholder>
    </>
  );
}
