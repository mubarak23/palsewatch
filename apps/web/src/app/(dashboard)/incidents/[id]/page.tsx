import type { Metadata } from 'next';
import { PageHeader } from '@/components/layout/page-header';
import { PagePlaceholder } from '@/components/layout/page-placeholder';

export const metadata: Metadata = { title: 'Incident details' };

export default async function IncidentDetailsPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return (
    <>
      <PageHeader
        title="Incident details"
        description={<span className="font-mono text-xs">{id}</span>}
      />
      <PagePlaceholder>Incident summary and timeline arrive in Phase 5.</PagePlaceholder>
    </>
  );
}
