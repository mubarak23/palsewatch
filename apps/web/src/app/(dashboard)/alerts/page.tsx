import type { Metadata } from 'next';
import { PageHeader } from '@/components/layout/page-header';
import { PagePlaceholder } from '@/components/layout/page-placeholder';

export const metadata: Metadata = { title: 'Alerts' };

export default function AlertsPage() {
  return (
    <>
      <PageHeader
        title="Alerts"
        description="Email and webhook channels notified when monitors go down or recover."
      />
      <PagePlaceholder>Alert channels arrive in Phase 5.</PagePlaceholder>
    </>
  );
}
